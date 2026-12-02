import i18n from '../i18n/config';
import { getLocaleTagForLanguage } from '../i18n/languageConfig';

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
