const request = require('supertest');
const jwt = require('jsonwebtoken');
const config = require('../src/config');
const app = require('../src/app');
const User = require('../src/models/User');
const AuthService = require('../src/services/authService');
const translationService = require('../src/services/translationService');
const { TranslationService, buildCacheKey } = translationService;

describe('Phase 6: i18n Backend Translation Service & User Preferred Language', () => {
  const ORIGINAL_ENV = { ...process.env };

  beforeEach(() => {
    process.env = { ...ORIGINAL_ENV };
    translationService.clearCaches();
    translationService.setFetchImplementation(null);
  });

  afterAll(() => {
    process.env = ORIGINAL_ENV;
    translationService.clearCaches();
    translationService.setFetchImplementation(null);
  });

  describe('User.preferredLanguage Schema & AuthService', () => {
    it('defaults User.preferredLanguage to "en" for backward compatibility', () => {
      const legacyUser = new User({
        email: 'legacy@example.com',
        phone: '+919876543210',
        password: 'HashedPassword123!'
      });
      expect(legacyUser.preferredLanguage).toBe('en');
    });

    it('accepts all six supported languages and rejects unsupported codes on User schema', () => {
      for (const code of ['en', 'ta', 'hi', 'te', 'kn', 'ml']) {
        const user = new User({
          email: `user_${code}@example.com`,
          phone: '+919876543210',
          password: 'Password123!',
          preferredLanguage: code
        });
        expect(user.validateSync()).toBeUndefined();
      }

      const invalidUser = new User({
        email: 'invalid_lang@example.com',
        phone: '+919876543210',
        password: 'Password123!',
        preferredLanguage: 'fr'
      });
      expect(invalidUser.validateSync()).toBeDefined();
    });

    it('rejects unauthenticated PATCH /api/v1/auth/preferred-language with 401', async () => {
      const res = await request(app)
        .patch('/api/v1/auth/preferred-language')
        .send({ preferredLanguage: 'ta' });
      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
    });

    it('validates and updates preferredLanguage via AuthService.updatePreferredLanguage', async () => {
      await expect(AuthService.updatePreferredLanguage('507f1f77bcf86cd799439011', 'de')).rejects.toMatchObject({
        code: 'INVALID_LANGUAGE',
        statusCode: 400
      });

      const fakeId = '507f1f77bcf86cd799439011';
      const spy = jest.spyOn(User, 'findByIdAndUpdate').mockReturnValue({
        select: jest.fn().mockResolvedValue({ _id: fakeId, preferredLanguage: 'ta' })
      });

      const updated = await AuthService.updatePreferredLanguage(fakeId, 'ta-IN');
      expect(updated).toEqual({ preferredLanguage: 'ta' });
      expect(spy).toHaveBeenCalledWith(fakeId, { $set: { preferredLanguage: 'ta' } }, { new: true });

      spy.mockRestore();
    });

    it('allows authenticated PATCH /api/v1/auth/preferred-language and rejects invalid code', async () => {
      const fakeId = '507f1f77bcf86cd799439012';
      const findUserSpy = jest.spyOn(User, 'findById').mockResolvedValue({
        _id: fakeId,
        role: 'patient',
        isActive: true,
        tokenVersion: 0,
        accountStatus: 'ACTIVE',
        preferredLanguage: 'en'
      });
      const updateSpy = jest.spyOn(User, 'findByIdAndUpdate').mockReturnValue({
        select: jest.fn().mockResolvedValue({ _id: fakeId, preferredLanguage: 'hi' })
      });

      const token = jwt.sign(
        { userId: fakeId, role: 'patient', tokenVersion: 0 },
        config.jwt.accessSecret,
        { expiresIn: '5m' }
      );

      const okRes = await request(app)
        .patch('/api/v1/auth/preferred-language')
        .set('Authorization', `Bearer ${token}`)
        .send({ preferredLanguage: 'hi' });

      expect(okRes.status).toBe(200);
      expect(okRes.body.success).toBe(true);
      expect(okRes.body.data.preferredLanguage).toBe('hi');

      const badRes = await request(app)
        .patch('/api/v1/auth/preferred-language')
        .set('Authorization', `Bearer ${token}`)
        .send({ preferredLanguage: 'es' });

      expect(badRes.status).toBe(400);
      expect(badRes.body.error.code).toBe('INVALID_LANGUAGE');

      findUserSpy.mockRestore();
      updateSpy.mockRestore();
    });
  });

  describe('TranslationService (Bhashini 2-step pipeline, cache, dedup, retry, fallback)', () => {
    it('passes through same-language and emergency/numeric text without external API calls', async () => {
      process.env.BHASHINI_USER_ID = 'uid_test';
      process.env.BHASHINI_ULCA_API_KEY = 'ulca_test';
      const mockFetch = jest.fn();
      translationService.setFetchImplementation(mockFetch);

      const sameLang = await translationService.translateText({
        text: 'Multi-specialty trauma facility',
        sourceLanguage: 'en',
        targetLanguage: 'en'
      });
      expect(sameLang.translatedText).toBe('Multi-specialty trauma facility');
      expect(sameLang.provider).toBe('passthrough');

      const emergencyDigits = await translationService.translateText({
        text: '108 / 112',
        sourceLanguage: 'en',
        targetLanguage: 'ta'
      });
      expect(emergencyDigits.translatedText).toBe('108 / 112');
      expect(emergencyDigits.provider).toBe('passthrough');
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('gracefully falls back to original English text when Bhashini credentials are absent or disabled', async () => {
      delete process.env.BHASHINI_USER_ID;
      delete process.env.BHASHINI_ULCA_API_KEY;

      const res = await translationService.translateText({
        text: '24/7 Level-1 Trauma & Cardiac Care Centre',
        sourceLanguage: 'en',
        targetLanguage: 'ta',
        context: 'hospital_description'
      });

      expect(res).toMatchObject({
        translatedText: '24/7 Level-1 Trauma & Cardiac Care Centre',
        sourceLanguage: 'en',
        targetLanguage: 'ta',
        fallback: true,
        fallbackReason: 'BHASHINI_NOT_CONFIGURED',
        provider: 'fallback'
      });
    });

    it('rejects prohibited clinical/PII contexts and unsupported languages', async () => {
      await expect(
        translationService.translateText({
          text: 'Patient John Doe',
          sourceLanguage: 'en',
          targetLanguage: 'hi',
          context: 'patient_data'
        })
      ).rejects.toMatchObject({ code: 'TRANSLATION_RESTRICTED_CONTEXT', statusCode: 400 });

      await expect(
        translationService.translateText({
          text: 'Hello',
          sourceLanguage: 'en',
          targetLanguage: 'fr'
        })
      ).rejects.toMatchObject({ code: 'UNSUPPORTED_LANGUAGE', statusCode: 400 });
    });

    it('executes Bhashini 2-step pipeline, deduplicates in-flight requests, and serves L1 cache hits', async () => {
      process.env.BHASHINI_USER_ID = 'uid_123';
      process.env.BHASHINI_ULCA_API_KEY = 'ulca_secret_abc';

      const svc = new TranslationService();
      const mockFetch = jest.fn(async (url) => {
        if (url.includes('getModelsPipeline')) {
          return {
            ok: true,
            json: async () => ({
              pipelineInferenceAPIEndPoint: {
                callbackUrl: 'https://dhruva-api.bhashini.gov.in/services/inference/pipeline',
                inferenceApiKey: { name: 'Authorization', value: 'inf_key_xyz' }
              },
              pipelineResponseConfig: [
                { taskType: 'translation', config: [{ serviceId: 'ai4bharat/indictrans-v2-all-gpu--t4' }] }
              ]
            })
          };
        }
        return {
          ok: true,
          json: async () => ({
            pipelineResponse: [
              { output: [{ target: '24/7 அதிதீவிர சிகிச்சை மற்றும் இதய பராமரிப்பு மையம்' }] }
            ]
          })
        };
      });
      svc.setFetchImplementation(mockFetch);

      // Fire 4 concurrent identical requests -> in-flight deduplication must call config once & compute once
      const concurrent = await Promise.all([
        svc.translateText({ text: '24/7 Critical & Cardiac Care Centre', targetLanguage: 'ta', context: 'hospital_description' }),
        svc.translateText({ text: '24/7 Critical & Cardiac Care Centre', targetLanguage: 'ta', context: 'hospital_description' }),
        svc.translateText({ text: '24/7 Critical & Cardiac Care Centre', targetLanguage: 'ta', context: 'hospital_description' }),
        svc.translateText({ text: '24/7 Critical & Cardiac Care Centre', targetLanguage: 'ta', context: 'hospital_description' })
      ]);

      expect(mockFetch).toHaveBeenCalledTimes(2); // 1 config call + 1 compute call
      for (const item of concurrent) {
        expect(item.translatedText).toBe('24/7 அதிதீவிர சிகிச்சை மற்றும் இதய பராமரிப்பு மையம்');
        expect(item.provider).toBe('bhashini');
      }

      // Subsequent call hits L1 memory cache with zero additional fetch calls
      const cachedHit = await svc.translateText({
        text: '24/7 Critical & Cardiac Care Centre',
        targetLanguage: 'ta',
        context: 'hospital_description'
      });
      expect(cachedHit.cached).toBe(true);
      expect(mockFetch).toHaveBeenCalledTimes(2);
    });

    it('retries transient 503 failures with backoff and falls back to English if retries exhaust', async () => {
      process.env.BHASHINI_USER_ID = 'uid_123';
      process.env.BHASHINI_ULCA_API_KEY = 'ulca_secret_abc';
      process.env.TRANSLATION_MAX_RETRIES = '1';
      process.env.TRANSLATION_RETRY_BASE_MS = '50';

      const svc = new TranslationService();
      const mockFetch = jest.fn(async () => ({ ok: false, status: 503 }));
      svc.setFetchImplementation(mockFetch);

      const res = await svc.translateText({
        text: 'Chief Minister Comprehensive Health Insurance Scheme',
        targetLanguage: 'te',
        context: 'scheme_description'
      });

      expect(mockFetch).toHaveBeenCalledTimes(2); // initial attempt + 1 retry
      expect(res.fallback).toBe(true);
      expect(res.translatedText).toBe('Chief Minister Comprehensive Health Insurance Scheme');
      expect(res.provider).toBe('fallback');
    });

    it('produces deterministic SHA-256 cache keys by text + source + target', () => {
      const k1 = buildCacheKey('Emergency Unit', 'en', 'ta');
      const k2 = buildCacheKey('Emergency Unit', 'en', 'ta');
      const k3 = buildCacheKey('Emergency Unit', 'en', 'hi');
      expect(k1).toHaveLength(64);
      expect(k1).toBe(k2);
      expect(k1).not.toBe(k3);
    });
  });

  describe('HTTP Routes /api/v1/translate/*', () => {
    it('GET /api/v1/translate/languages lists all 6 supported languages cleanly without secrets', async () => {
      const res = await request(app).get('/api/v1/translate/languages');
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.defaultLanguage).toBe('en');
      expect(res.body.data.languages.map((l) => l.code)).toEqual(['en', 'ta', 'hi', 'te', 'kn', 'ml']);
      expect(JSON.stringify(res.body)).not.toContain('ulcaApiKey');
    });

    it('POST /api/v1/translate returns fallback English cleanly when Bhashini is unconfigured', async () => {
      delete process.env.BHASHINI_USER_ID;
      delete process.env.BHASHINI_ULCA_API_KEY;

      const res = await request(app)
        .post('/api/v1/translate')
        .send({
          text: 'AB-PMJAY & CMCHIS empaneled tertiary hospital',
          sourceLanguage: 'en',
          targetLanguage: 'ml',
          context: 'hospital_description'
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.translatedText).toBe('AB-PMJAY & CMCHIS empaneled tertiary hospital');
      expect(res.body.data.fallback).toBe(true);
    });

    it('POST /api/v1/translate/batch translates multiple items with validation', async () => {
      delete process.env.BHASHINI_USER_ID;
      delete process.env.BHASHINI_ULCA_API_KEY;

      const res = await request(app)
        .post('/api/v1/translate/batch')
        .send({
          sourceLanguage: 'en',
          targetLanguage: 'kn',
          context: 'scheme_description',
          items: [
            { id: 's1', text: 'Cashless emergency trauma coverage' },
            { id: 's2', text: 'Free maternal and neonatal care' }
          ]
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.items).toHaveLength(2);
      expect(res.body.data.items[0].id).toBe('s1');
      expect(res.body.data.items[1].translatedText).toBe('Free maternal and neonatal care');
    });
  });
});
