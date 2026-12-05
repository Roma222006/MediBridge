const SystemSetting = require('../models/SystemSetting');
const config = require('../config');
const { isDemoModeEnabled } = require('./demoGuard');

const EDITABLE_SYSTEM_SETTINGS = [
  {
    category: 'general',
    key: 'bed_stale_threshold_minutes',
    value: 120,
    type: 'number',
    min: 15,
    max: 1440,
    description:
      'Bed capacity staleness warning threshold (minutes) applied dynamically across Emergency Search, Hospital Search, and Platform Health.'
  },
  {
    category: 'general',
    key: 'booking_cutoff_minutes',
    value: Number(config.bookingCutoffMinutes) || 30,
    type: 'number',
    min: 5,
    max: 240,
    description:
      'Minimum lead time in minutes before OPD slot start time after which new bookings and reschedules close.'
  },
  {
    category: 'general',
    key: 'support_email',
    value: 'support@medibridge.example',
    type: 'string',
    description: 'Centralized support escalation email displayed for platform operations.'
  },
  {
    category: 'general',
    key: 'support_phone',
    value: '+91 00000 00380',
    type: 'string',
    description: 'Support operations helpline number.'
  }
];

const SETTING_SPEC_MAP = new Map(EDITABLE_SYSTEM_SETTINGS.map((s) => [s.key, s]));

const DEPRECATED_SETTING_KEYS = [
  'platform_name',
  'BED_STALE_THRESHOLD_MINUTES',
  'DEMO_BANNER_ENABLED',
  'SLOT_HOLD_TTL_SECONDS',
  'default_timezone',
  'password_min_length',
  'max_login_attempts',
  'lockout_duration_minutes',
  'session_timeout_minutes',
  'enable_email_alerts',
  'enable_security_broadcasts',
  'maintenance_mode',
  'maintenance_message',
  'backup_retention_days'
];

const TTL_MS = 15000;
let thresholdCache = {
  expiresAt: 0,
  bedStaleMinutes: 120,
  bookingCutoffMinutes: Number(config.bookingCutoffMinutes) || 30
};

function invalidateOperationalSettingsCache() {
  thresholdCache = {
    expiresAt: 0,
    bedStaleMinutes: 120,
    bookingCutoffMinutes: Number(config.bookingCutoffMinutes) || 30
  };
}

async function _loadThresholds() {
  const useCache = process.env.NODE_ENV !== 'test';
  const now = Date.now();
  if (useCache && thresholdCache.expiresAt > now) {
    return thresholdCache;
  }

  const docs = await SystemSetting.find({
    key: { $in: ['bed_stale_threshold_minutes', 'BED_STALE_THRESHOLD_MINUTES', 'booking_cutoff_minutes'] }
  })
    .select('key value')
    .lean();

  const map = new Map(docs.map((d) => [d.key, d.value]));
  const rawStale = map.has('bed_stale_threshold_minutes')
    ? map.get('bed_stale_threshold_minutes')
    : map.get('BED_STALE_THRESHOLD_MINUTES');
  const parsedStale = Number(rawStale);
  const bedStaleMinutes =
    Number.isFinite(parsedStale) && parsedStale >= 15 && parsedStale <= 1440 ? parsedStale : 120;

  const parsedCutoff = Number(map.get('booking_cutoff_minutes'));
  const defaultCutoff = Number(config.bookingCutoffMinutes) || 30;
  const bookingCutoffMinutes =
    Number.isFinite(parsedCutoff) && parsedCutoff >= 5 && parsedCutoff <= 240 ? parsedCutoff : defaultCutoff;

  thresholdCache = {
    expiresAt: now + TTL_MS,
    bedStaleMinutes,
    bookingCutoffMinutes
  };
  return thresholdCache;
}

async function getBedStaleThresholdMinutes() {
  const cached = await _loadThresholds();
  return cached.bedStaleMinutes;
}

async function getBookingCutoffMinutes() {
  const cached = await _loadThresholds();
  return cached.bookingCutoffMinutes;
}

function getSecurityPoliciesSummary() {
  const demoMode = isDemoModeEnabled();
  const requireMfaEnv = process.env.REQUIRE_SUPERADMIN_MFA === 'true' || process.env.NODE_ENV === 'production';
  return [
    {
      key: 'password_min_length',
      value: 8,
      unit: 'characters',
      enforcedBy: 'User model & auth validation schema',
      readOnly: true
    },
    {
      key: 'login_lockout_policy',
      value: '5 attempts / 15 min',
      enforcedBy: 'User.incrementLoginAttempts()',
      readOnly: true
    },
    {
      key: 'jwt_token_lifetime',
      value: `${config.jwt?.accessExpiresIn || '15m'} access / ${config.jwt?.refreshExpiresIn || '7d'} refresh`,
      enforcedBy: 'authService.generateTokens()',
      readOnly: true
    },
    {
      key: 'superadmin_mfa_mode',
      value: demoMode
        ? 'Synthetic demo accounts skip second step in demo DB; real accounts require MFA'
        : requireMfaEnv
          ? 'Required (REQUIRE_SUPERADMIN_MFA=true)'
          : 'Optional (REQUIRE_SUPERADMIN_MFA=false)',
      enforcedBy: 'authService.login() & demo guard',
      readOnly: true
    }
  ];
}

module.exports = {
  EDITABLE_SYSTEM_SETTINGS,
  SETTING_SPEC_MAP,
  DEPRECATED_SETTING_KEYS,
  getBedStaleThresholdMinutes,
  getBookingCutoffMinutes,
  getSecurityPoliciesSummary,
  invalidateOperationalSettingsCache
};
