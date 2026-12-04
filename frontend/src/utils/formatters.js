import i18n from '../i18n/config';
import { getLocaleTagForLanguage, getEnabledLanguagesForPortal, TIER1_LANGUAGES, normalizeLanguageCode } from '../i18n/languageConfig';

export const DEFAULT_TIMEZONE = 'Asia/Kolkata';

/**
 * Resolve active Intl locale tag forced to Latin digits (-u-nu-latn)
 * for clinical readability of times, dates, bed counts, fees, and reference IDs.
 */
export function getFormattingLocale(lng = i18n.resolvedLanguage || i18n.language || 'en', { latinDigits = true } = {}) {
  const baseTag = getLocaleTagForLanguage(lng);
  return latinDigits ? `${baseTag}-u-nu-latn` : baseTag;
}

function toValidDate(value) {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Format a calendar date cleanly in the specified IANA timezone (default Asia/Kolkata).
 * Never shifts UTC timestamps across day boundaries accidentally when given explicit UTC/ISO strings.
 */
export function formatDate(value, { timeZone = DEFAULT_TIMEZONE, style = 'medium', lng } = {}) {
  const d = toValidDate(value);
  if (!d) return '';

  const options =
    style === 'short'
      ? { day: '2-digit', month: 'short', timeZone }
      : style === 'long'
        ? { weekday: 'short', day: '2-digit', month: 'long', year: 'numeric', timeZone }
        : { day: '2-digit', month: 'short', year: 'numeric', timeZone };

  try {
    return new Intl.DateTimeFormat(getFormattingLocale(lng), options).format(d);
  } catch {
    return new Intl.DateTimeFormat('en-IN-u-nu-latn', options).format(d);
  }
}

export function formatTime(value, { timeZone = DEFAULT_TIMEZONE, includeSeconds = false, lng } = {}) {
  const d = toValidDate(value);
  if (!d) return '';

  const options = {
    hour: '2-digit',
    minute: '2-digit',
    ...(includeSeconds ? { second: '2-digit' } : {}),
    hour12: true,
    timeZone
  };

  try {
    return new Intl.DateTimeFormat(getFormattingLocale(lng), options).format(d);
  } catch {
    return new Intl.DateTimeFormat('en-IN-u-nu-latn', options).format(d);
  }
}

export function formatDateTime(value, { timeZone = DEFAULT_TIMEZONE, lng } = {}) {
  const d = toValidDate(value);
  if (!d) return '';

  const options = {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZone
  };

  try {
    return new Intl.DateTimeFormat(getFormattingLocale(lng), options).format(d);
  } catch {
    return new Intl.DateTimeFormat('en-IN-u-nu-latn', options).format(d);
  }
}

export function formatCurrencyINR(amount, { lng, maximumFractionDigits = 0 } = {}) {
  const num = Number(amount);
  if (Number.isNaN(num)) return '';

  try {
    return new Intl.NumberFormat(getFormattingLocale(lng), {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits
    }).format(num);
  } catch {
    return `₹${num.toLocaleString('en-IN')}`;
  }
}

export function formatNumber(value, { lng, maximumFractionDigits = 2 } = {}) {
  const num = Number(value);
  if (Number.isNaN(num)) return '';

  try {
    return new Intl.NumberFormat(getFormattingLocale(lng), {
      maximumFractionDigits
    }).format(num);
  } catch {
    return num.toLocaleString('en-IN');
  }
}

export function formatPercent(value, { isRatio = false, lng, maximumFractionDigits = 1 } = {}) {
  const num = Number(value);
  if (Number.isNaN(num)) return '';
  const ratio = isRatio ? num : num / 100;

  try {
    return new Intl.NumberFormat(getFormattingLocale(lng), {
      style: 'percent',
      maximumFractionDigits
    }).format(ratio);
  } catch {
    return `${(ratio * 100).toFixed(maximumFractionDigits)}%`;
  }
}

export function formatRelativeTime(value, { now = Date.now(), lng } = {}) {
  const d = toValidDate(value);
  if (!d) return '';
  const diffSec = Math.round((d.getTime() - now) / 1000);
  const absSec = Math.abs(diffSec);

  let unit = 'second';
  let amount = diffSec;
  if (absSec >= 86400) {
    unit = 'day';
    amount = Math.round(diffSec / 86400);
  } else if (absSec >= 3600) {
    unit = 'hour';
    amount = Math.round(diffSec / 3600);
  } else if (absSec >= 60) {
    unit = 'minute';
    amount = Math.round(diffSec / 60);
  }

  try {
    if (typeof Intl !== 'undefined' && typeof Intl.RelativeTimeFormat === 'function') {
      const rtf = new Intl.RelativeTimeFormat(getFormattingLocale(lng), { numeric: 'auto' });
      return rtf.format(amount, unit);
    }
  } catch {
    // Fallback below
  }

  const absVal = Math.abs(amount);
  return amount < 0 ? `${absVal} ${unit}${absVal === 1 ? '' : 's'} ago` : `in ${absVal} ${unit}${absVal === 1 ? '' : 's'}`;
}

export function compareLocalizedStrings(a, b, lng = i18n.resolvedLanguage || i18n.language || 'en') {
  const strA = String(a ?? '');
  const strB = String(b ?? '');
  try {
    return new Intl.Collator(getFormattingLocale(lng, { latinDigits: false }), { sensitivity: 'base' }).compare(strA, strB);
  } catch {
    return strA.localeCompare(strB);
  }
}

function parseSlotTimeParts(timeStr) {
  const raw = String(timeStr || '').trim().toUpperCase();
  const m = /^(\d{1,2}):(\d{2})(?:\s*(AM|PM))?$/.exec(raw);
  if (!m) return null;
  let hh = parseInt(m[1], 10);
  const mm = parseInt(m[2], 10);
  if (m[3] === 'PM' && hh < 12) hh += 12;
  if (m[3] === 'AM' && hh === 12) hh = 0;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function formatSlotTime(timeStr, { dateStr = '2026-01-01', timeZone = DEFAULT_TIMEZONE, lng } = {}) {
  const hhmm = parseSlotTimeParts(timeStr);
  if (!hhmm) return String(timeStr || '');
  const iso = `${String(dateStr).slice(0, 10)}T${hhmm}:00+05:30`;
  return formatTime(iso, { timeZone, lng }) || String(timeStr || '');
}

export function formatSlotDateTime(dateStr, timeStr, { timeZone = DEFAULT_TIMEZONE, lng } = {}) {
  if (!dateStr) return '';
  const dayPart = String(dateStr).slice(0, 10);
  const hhmm = parseSlotTimeParts(timeStr);
  if (hhmm) {
    const iso = `${dayPart}T${hhmm}:00+05:30`;
    return formatDateTime(iso, { timeZone, lng }) || `${formatDate(dayPart, { timeZone, lng })} ${hhmm}`;
  }
  return formatDate(`${dayPart}T10:00:00+05:30`, { timeZone, lng }) || dayPart;
}

export function formatPlatformPatientId(profileId, userId) {
  const rawId = String(profileId || userId || '').trim();
  if (!rawId) return 'MB-PAT-DEMO';
  return `MB-PAT-${rawId.slice(-8).toUpperCase()}`;
}

export function formatSchemeLabel(code, t) {
  const key = String(code || '').trim().toLowerCase();
  const labels = {
    pmjay: () => (t ? t('patient.booking.schemePmjay', { defaultValue: 'Ayushman Bharat (PM-JAY)' }) : 'Ayushman Bharat (PM-JAY)'),
    cmchis: () => (t ? t('patient.booking.schemeCmchis', { defaultValue: 'Chief Minister Comprehensive Scheme (CMCHIS)' }) : 'Chief Minister Comprehensive Scheme (CMCHIS)'),
    private_star: () => (t ? t('patient.hospitalDetails.schemePrivateStar', { defaultValue: 'Star Health Partner Network' }) : 'Star Health Partner Network'),
    private_hdfc: () => (t ? t('patient.hospitalDetails.schemePrivateHdfc', { defaultValue: 'HDFC ERGO Partner Network' }) : 'HDFC ERGO Partner Network'),
    private_icici: () => (t ? t('patient.hospitalDetails.schemePrivateIcici', { defaultValue: 'ICICI Lombard Partner Network' }) : 'ICICI Lombard Partner Network'),
    none: () => (t ? t('patient.hospitalDetails.schemeNone', { defaultValue: 'Standard Self-Pay' }) : 'Standard Self-Pay')
  };
  if (labels[key]) return labels[key]();
  return key.replace(/_/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function formatSchemeList(codes, t) {
  const list = Array.isArray(codes) && codes.length > 0 ? codes : ['none'];
  return list.map((c) => formatSchemeLabel(c, t)).join(', ');
}

export function formatLanguageName(code, portal = 'patient') {
  const normalized = normalizeLanguageCode(code);
  const portalLang = getEnabledLanguagesForPortal(portal).find((l) => l.code === normalized);
  if (portalLang?.nativeLabel) return portalLang.nativeLabel;
  const fallback = TIER1_LANGUAGES.find((l) => l.code === normalized);
  return fallback?.nativeLabel || normalized;
}
