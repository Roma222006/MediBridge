const crypto = require('crypto');
const mongoose = require('mongoose');
const TranslationCache = require('../models/TranslationCache');

const SUPPORTED_LANGUAGES = Object.freeze([
  { code: 'en', nativeName: 'English', name: 'English' },
  { code: 'ta', nativeName: 'தமிழ்', name: 'Tamil' },
  { code: 'hi', nativeName: 'हिन्दी', name: 'Hindi' },
  { code: 'te', nativeName: 'తెలుగు', name: 'Telugu' },
  { code: 'kn', nativeName: 'ಕನ್ನಡ', name: 'Kannada' },
  { code: 'ml', nativeName: 'മലയാളം', name: 'Malayalam' }
]);

const SUPPORTED_CODES = SUPPORTED_LANGUAGES.map((l) => l.code);

// Context allow-list to ensure PII, addresses, drug names, and names are never forwarded externally
const ALLOWED_CONTEXTS = new Set([
  'general',
  'hospital_description',
  'scheme_description',
  'public_notice'
]);

const DEFAULT_PIPELINE_ID = '64392f96daac500b55c543cd';
const DEFAULT_CONFIG_URL = 'https://meity-auth.ulcacontrib.org/ulca/apis/v0/model/getModelsPipeline';
const DEFAULT_INFERENCE_URL = 'https://dhruva-api.bhashini.gov.in/services/inference/pipeline';

const MAX_TEXT_LENGTH = 2000;
const MAX_BATCH_ITEMS = 20;
const MAX_MEMORY_CACHE_ENTRIES = 1000;
const CONFIG_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

function normalizeLanguageCode(code) {
  if (!code || typeof code !== 'string') return '';
  return code.trim().toLowerCase().split('-')[0];
}

function createServiceError(code, message, statusCode = 400) {
  const err = new Error(message);
  err.code = code;
  err.statusCode = statusCode;
  return err;
}

function buildCacheKey(text, sourceLanguage, targetLanguage) {
  return crypto
    .createHash('sha256')
    .update(`${sourceLanguage}|${targetLanguage}|${text}`)
    .digest('hex');
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

class TranslationService {
  constructor() {
    this.memoryCache = new Map();
    this.inFlight = new Map();
    this.pipelineConfigCache = new Map();
    this.fetchImpl = null;
  }

  getEnvConfig() {
    return {
      enabled: process.env.TRANSLATION_ENABLED !== 'false',
      userId: (process.env.BHASHINI_USER_ID || '').trim(),
      ulcaApiKey: (process.env.BHASHINI_ULCA_API_KEY || '').trim(),
      pipelineId: (process.env.BHASHINI_PIPELINE_ID || DEFAULT_PIPELINE_ID).trim(),
      configUrl: (process.env.BHASHINI_CONFIG_URL || DEFAULT_CONFIG_URL).trim(),
      inferenceUrlOverride: (process.env.BHASHINI_INFERENCE_URL || '').trim(),
      timeoutMs: Math.max(1000, parseInt(process.env.TRANSLATION_TIMEOUT_MS || '8000', 10) || 8000),
      maxRetries: Math.max(0, Math.min(4, parseInt(process.env.TRANSLATION_MAX_RETRIES || '2', 10) || 2)),
      retryBaseMs: Math.max(50, parseInt(process.env.TRANSLATION_RETRY_BASE_MS || '250', 10) || 250),
      cacheTtlDays: Math.max(1, parseInt(process.env.TRANSLATION_CACHE_TTL_DAYS || '30', 10) || 30)
    };
  }

  isConfigured() {
    const cfg = this.getEnvConfig();
    return Boolean(cfg.enabled && cfg.userId && cfg.ulcaApiKey);
  }

  getSupportedLanguages() {
    return SUPPORTED_LANGUAGES;
  }

  setFetchImplementation(fn) {
    this.fetchImpl = typeof fn === 'function' ? fn : null;
  }

  clearCaches() {
    this.memoryCache.clear();
    this.pipelineConfigCache.clear();
  }

  validateInput({ text, sourceLanguage = 'en', targetLanguage, context = 'general' }) {
    if (typeof text !== 'string') {
      throw createServiceError('INVALID_INPUT', 'Field "text" is required and must be a string.', 400);
    }

    if (text.length > MAX_TEXT_LENGTH) {
      throw createServiceError(
        'TEXT_TOO_LONG',
        `Text exceeds maximum allowed length of ${MAX_TEXT_LENGTH} characters.`,
        400
      );
    }

    const src = normalizeLanguageCode(sourceLanguage);
    const tgt = normalizeLanguageCode(targetLanguage);

    if (!SUPPORTED_CODES.includes(src)) {
      throw createServiceError(
        'UNSUPPORTED_LANGUAGE',
        `Unsupported sourceLanguage "${sourceLanguage}". Supported: ${SUPPORTED_CODES.join(', ')}.`,
        400
      );
    }

    if (!tgt || !SUPPORTED_CODES.includes(tgt)) {
      throw createServiceError(
        'UNSUPPORTED_LANGUAGE',
        `Unsupported targetLanguage "${targetLanguage}". Supported: ${SUPPORTED_CODES.join(', ')}.`,
        400
      );
    }

    const safeContext = typeof context === 'string' && context.trim() ? context.trim() : 'general';
    if (!ALLOWED_CONTEXTS.has(safeContext)) {
      throw createServiceError(
        'TRANSLATION_RESTRICTED_CONTEXT',
        `Translation context "${safeContext}" is prohibited by clinical data safety policy.`,
        400
      );
    }

    return { text, sourceLanguage: src, targetLanguage: tgt, context: safeContext };
  }

  getFromMemoryCache(cacheKey) {
    if (!this.memoryCache.has(cacheKey)) return null;
    const entry = this.memoryCache.get(cacheKey);
    if (entry.expiresAt && entry.expiresAt <= Date.now()) {
      this.memoryCache.delete(cacheKey);
      return null;
    }
    // Refresh insertion order for LRU eviction
    this.memoryCache.delete(cacheKey);
    this.memoryCache.set(cacheKey, entry);
    return entry;
  }

  setMemoryCache(cacheKey, value, ttlDays) {
    if (this.memoryCache.size >= MAX_MEMORY_CACHE_ENTRIES) {
      const oldestKey = this.memoryCache.keys().next().value;
      if (oldestKey) this.memoryCache.delete(oldestKey);
    }
    this.memoryCache.set(cacheKey, {
      ...value,
      expiresAt: Date.now() + ttlDays * 24 * 60 * 60 * 1000
    });
  }

  async getFromPersistentCache(cacheKey) {
    if (mongoose.connection.readyState !== 1) return null;
    try {
      const doc = await TranslationCache.findOne({ cacheKey }).lean();
      if (!doc || !doc.translatedText) return null;
      return {
        translatedText: doc.translatedText,
        provider: doc.provider || 'bhashini'
      };
    } catch {
      return null;
    }
  }

  async saveToPersistentCache({ cacheKey, sourceLanguage, targetLanguage, sourceText, translatedText, provider, ttlDays }) {
    if (mongoose.connection.readyState !== 1) return;
    try {
      const expiresAt = new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000);
      await TranslationCache.findOneAndUpdate(
        { cacheKey },
        {
          $set: {
            sourceLanguage,
            targetLanguage,
            sourceText,
            translatedText,
            provider,
            expiresAt
          }
        },
        { upsert: true, new: true }
      );
    } catch {
      // Cache persistence is best-effort; never fail live translation responses
    }
  }

  async fetchWithTimeout(url, options, timeoutMs) {
    const activeFetch = this.fetchImpl || global.fetch;
    if (typeof activeFetch !== 'function') {
      throw createServiceError('FETCH_UNAVAILABLE', 'HTTP fetch client is not available in this Node runtime.', 500);
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await activeFetch(url, { ...options, signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  }

  async executeWithRetry(fn, { maxRetries, retryBaseMs }) {
    let lastErr = null;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        return await fn();
      } catch (err) {
        lastErr = err;
        const isAbort = err?.name === 'AbortError';
        const status = err?.statusCode || err?.httpStatus;
        const isTransientHttp = status === 408 || status === 429 || (status >= 500 && status <= 599);
        const isNetworkError = !status;

        if (attempt >= maxRetries || (!isAbort && !isTransientHttp && !isNetworkError)) {
          throw err;
        }
        const jitter = Math.floor(Math.random() * 50);
        await sleep(retryBaseMs * Math.pow(2, attempt) + jitter);
      }
    }
    throw lastErr;
  }

  async getPipelineConfig(sourceLanguage, targetLanguage, cfg) {
    const pairKey = `${sourceLanguage}->${targetLanguage}`;
    const existing = this.pipelineConfigCache.get(pairKey);
    if (existing && existing.expiresAt > Date.now()) {
      return existing;
    }

    const payload = {
      pipelineTasks: [
        {
          taskType: 'translation',
          config: {
            language: { sourceLanguage, targetLanguage }
          }
        }
      ],
      pipelineRequestConfig: {
        pipelineId: cfg.pipelineId
      }
    };

    const configData = await this.executeWithRetry(async () => {
      const response = await this.fetchWithTimeout(
        cfg.configUrl,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            userID: cfg.userId,
            ulcaApiKey: cfg.ulcaApiKey
          },
          body: JSON.stringify(payload)
        },
        cfg.timeoutMs
      );

      if (!response.ok) {
        const err = createServiceError(
          'BHASHINI_CONFIG_HTTP_ERROR',
          `Bhashini pipeline config failed with status ${response.status}.`,
          502
        );
        err.httpStatus = response.status;
        throw err;
      }
      return response.json();
    }, cfg);

    const endPoint = configData?.pipelineInferenceAPIEndPoint || {};
    const inferenceKey = endPoint.inferenceApiKey || {};
    const translationTask = (configData?.pipelineResponseConfig || []).find(
      (task) => task?.taskType === 'translation'
    );
    const serviceId = translationTask?.config?.[0]?.serviceId;

    if (!serviceId || !inferenceKey?.value) {
      throw createServiceError(
        'BHASHINI_CONFIG_INVALID',
        `Bhashini pipeline config did not return a valid serviceId/inferenceApiKey for ${pairKey}.`,
        502
      );
    }

    const resolved = {
      callbackUrl: cfg.inferenceUrlOverride || endPoint.callbackUrl || DEFAULT_INFERENCE_URL,
      authHeaderName: inferenceKey.name || 'Authorization',
      authHeaderValue: inferenceKey.value,
      serviceId,
      expiresAt: Date.now() + CONFIG_TTL_MS
    };

    this.pipelineConfigCache.set(pairKey, resolved);
    return resolved;
  }

  async callBhashiniInference(text, sourceLanguage, targetLanguage, cfg, allowConfigRefresh = true) {
    const pipeline = await this.getPipelineConfig(sourceLanguage, targetLanguage, cfg);
    const pairKey = `${sourceLanguage}->${targetLanguage}`;

    const requestBody = {
      pipelineTasks: [
        {
          taskType: 'translation',
          config: {
            language: { sourceLanguage, targetLanguage },
            serviceId: pipeline.serviceId
          }
        }
      ],
      inputData: {
        input: [{ source: text }]
      }
    };

    try {
      const resultData = await this.executeWithRetry(async () => {
        const response = await this.fetchWithTimeout(
          pipeline.callbackUrl,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              [pipeline.authHeaderName]: pipeline.authHeaderValue
            },
            body: JSON.stringify(requestBody)
          },
          cfg.timeoutMs
        );

        if (!response.ok) {
          const err = createServiceError(
            'BHASHINI_INFERENCE_HTTP_ERROR',
            `Bhashini inference failed with status ${response.status}.`,
            502
          );
          err.httpStatus = response.status;
          throw err;
        }
        return response.json();
      }, cfg);

      const translated = resultData?.pipelineResponse?.[0]?.output?.[0]?.target;
      if (typeof translated !== 'string' || !translated.trim()) {
        throw createServiceError('BHASHINI_EMPTY_OUTPUT', 'Bhashini returned empty translation output.', 502);
      }

      return translated.trim();
    } catch (err) {
      if ((err?.httpStatus === 401 || err?.httpStatus === 403) && allowConfigRefresh) {
        this.pipelineConfigCache.delete(pairKey);
        return this.callBhashiniInference(text, sourceLanguage, targetLanguage, cfg, false);
      }
      throw err;
    }
  }

  async translateText(params) {
    const { text, sourceLanguage, targetLanguage } = this.validateInput(params);
    const trimmed = text.trim();

    // Never call external translation for empty strings, same language, or emergency numbers/pure digits
    if (!trimmed || sourceLanguage === targetLanguage || /^[0-9\s/+.-]+$/.test(trimmed)) {
      return {
        translatedText: text,
        sourceLanguage,
        targetLanguage,
        cached: false,
        fallback: false,
        provider: 'passthrough'
      };
    }

    const cfg = this.getEnvConfig();
    const cacheKey = buildCacheKey(trimmed, sourceLanguage, targetLanguage);

    // 1. L1 Memory Cache
    const memHit = this.getFromMemoryCache(cacheKey);
    if (memHit) {
      return {
        translatedText: memHit.translatedText,
        sourceLanguage,
        targetLanguage,
        cached: true,
        fallback: false,
        provider: memHit.provider
      };
    }

    // 2. L2 MongoDB Persistent Cache
    const dbHit = await this.getFromPersistentCache(cacheKey);
    if (dbHit) {
      this.setMemoryCache(cacheKey, dbHit, cfg.cacheTtlDays);
      return {
        translatedText: dbHit.translatedText,
        sourceLanguage,
        targetLanguage,
        cached: true,
        fallback: false,
        provider: dbHit.provider
      };
    }

    // 3. Graceful fallback if disabled or credentials missing
    if (!cfg.enabled || !cfg.userId || !cfg.ulcaApiKey) {
      return {
        translatedText: text,
        sourceLanguage,
        targetLanguage,
        cached: false,
        fallback: true,
        fallbackReason: !cfg.enabled ? 'TRANSLATION_DISABLED' : 'BHASHINI_NOT_CONFIGURED',
        provider: 'fallback'
      };
    }

    // 4. Deduplicate concurrent in-flight translations for identical cacheKey
    if (this.inFlight.has(cacheKey)) {
      return this.inFlight.get(cacheKey);
    }

    const workPromise = (async () => {
      try {
        const translatedText = await this.callBhashiniInference(trimmed, sourceLanguage, targetLanguage, cfg);
        const cacheEntry = { translatedText, provider: 'bhashini' };

        this.setMemoryCache(cacheKey, cacheEntry, cfg.cacheTtlDays);
        await this.saveToPersistentCache({
          cacheKey,
          sourceLanguage,
          targetLanguage,
          sourceText: trimmed,
          translatedText,
          provider: 'bhashini',
          ttlDays: cfg.cacheTtlDays
        });

        return {
          translatedText,
          sourceLanguage,
          targetLanguage,
          cached: false,
          fallback: false,
          provider: 'bhashini'
        };
      } catch (err) {
        console.warn(
          `[TranslationService] Falling back to ${sourceLanguage} after external error (${err.code || 'UNKNOWN'}): ${err.message}`
        );
        return {
          translatedText: text,
          sourceLanguage,
          targetLanguage,
          cached: false,
          fallback: true,
          fallbackReason: err.code || 'TRANSLATION_UPSTREAM_ERROR',
          provider: 'fallback'
        };
      } finally {
        this.inFlight.delete(cacheKey);
      }
    })();

    this.inFlight.set(cacheKey, workPromise);
    return workPromise;
  }

  async translateBatch({ items, sourceLanguage = 'en', targetLanguage, context = 'general' }) {
    if (!Array.isArray(items) || items.length === 0) {
      throw createServiceError('INVALID_INPUT', 'Field "items" must be a non-empty array.', 400);
    }
    if (items.length > MAX_BATCH_ITEMS) {
      throw createServiceError(
        'BATCH_TOO_LARGE',
        `Batch cannot exceed ${MAX_BATCH_ITEMS} items per request.`,
        400
      );
    }

    // Validate top-level language + context up front
    this.validateInput({ text: 'ok', sourceLanguage, targetLanguage, context });

    const results = new Array(items.length);
    const concurrency = 5;
    let cursor = 0;

    async function runWorker(service) {
      while (cursor < items.length) {
        const idx = cursor++;
        const item = items[idx] || {};
        const itemId = item.id !== undefined ? item.id : String(idx);
        const rawText = typeof item.text === 'string' ? item.text : '';
        try {
          const translated = await service.translateText({
            text: rawText,
            sourceLanguage,
            targetLanguage,
            context
          });
          results[idx] = { id: itemId, ...translated };
        } catch (err) {
          results[idx] = {
            id: itemId,
            translatedText: rawText,
            sourceLanguage: normalizeLanguageCode(sourceLanguage) || 'en',
            targetLanguage: normalizeLanguageCode(targetLanguage) || 'en',
            cached: false,
            fallback: true,
            fallbackReason: err.code || 'ITEM_VALIDATION_FAILED',
            provider: 'fallback'
          };
        }
      }
    }

    await Promise.all(
      Array.from({ length: Math.min(concurrency, items.length) }, () => runWorker(this))
    );

    return {
      sourceLanguage: normalizeLanguageCode(sourceLanguage),
      targetLanguage: normalizeLanguageCode(targetLanguage),
      items: results
    };
  }
}

module.exports = new TranslationService();
module.exports.TranslationService = TranslationService;
module.exports.SUPPORTED_LANGUAGES = SUPPORTED_LANGUAGES;
module.exports.SUPPORTED_CODES = SUPPORTED_CODES;
module.exports.buildCacheKey = buildCacheKey;
