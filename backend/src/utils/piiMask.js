/**
 * Utility helpers for masking PII (emails, phones) and neutralizing CSV formulas
 * before returning user or audit records to platform operators.
 */

function maskEmail(email) {
  if (!email || typeof email !== 'string') return '***';
  const trimmed = email.trim();
  const atIdx = trimmed.indexOf('@');
  if (atIdx <= 0) return '***';
  const local = trimmed.slice(0, atIdx);
  const domain = trimmed.slice(atIdx + 1);
  if (!domain) return `${local[0]}***`;
  return `${local[0]}***@${domain}`;
}

function maskPhone(phone) {
  if (!phone || typeof phone !== 'string') return '******';
  const digits = phone.replace(/\s+/g, '').trim();
  if (digits.length <= 4) return '****';
  return `******${digits.slice(-4)}`;
}

function safeDisplayName(user, doctorName = null) {
  if (!user) return 'User';
  const shortId = user._id ? user._id.toString().slice(-4).toUpperCase() : '0000';
  if (user.role === 'doctor' && doctorName) return doctorName;
  if (user.role === 'hospital_admin') return `Hospital Admin #${shortId}`;
  if (user.role === 'super_admin') return `Platform Admin #${shortId}`;
  return `Patient #${shortId}`;
}

function maskAuditMetadata(meta) {
  if (!meta || typeof meta !== 'object') return meta;
  const copy = { ...meta };
  if (typeof copy.targetEmail === 'string') copy.targetEmail = maskEmail(copy.targetEmail);
  if (typeof copy.email === 'string') copy.email = maskEmail(copy.email);
  if (typeof copy.phone === 'string') copy.phone = maskPhone(copy.phone);
  if ('demoBypass' in copy) {
    delete copy.demoBypass;
    copy.syntheticDemoSession = true;
  }
  return copy;
}

function formatPublicAuditEventType(eventType) {
  if (!eventType) return '';
  if (eventType === 'DEMO_LOGIN_SUCCESS') {
    return 'Demo sign-in';
  }
  return eventType;
}

function escapeRegex(str) {
  return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function sanitizeCsvCell(val) {
  const s = String(val ?? '').replace(/\r?\n/g, ' ').replace(/"/g, '""');
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe}"`;
}

module.exports = {
  maskEmail,
  maskPhone,
  safeDisplayName,
  maskAuditMetadata,
  formatPublicAuditEventType,
  escapeRegex,
  sanitizeCsvCell
};
