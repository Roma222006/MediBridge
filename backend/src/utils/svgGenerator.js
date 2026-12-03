/**
 * Code-generated SVG monogram logos for synthetic demo hospitals and doctors.
 * Zero stock images, zero AI images; uses MediBridge rose/plum palette and marks synthetic records.
 */

function escapeXml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function computeInitials(name, stripPrefix = false) {
  let clean = String(name || 'MB').trim();
  if (stripPrefix) {
    clean = clean.replace(/^Dr\.?\s+/i, '');
  }
  const parenMatch = clean.match(/\(([A-Z]{2,5})\)/);
  if (parenMatch) return parenMatch[1].slice(0, 3);
  const words = clean.replace(/[^A-Za-z0-9\s]/g, ' ').trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }
  return (words[0] || 'MB').slice(0, 2).toUpperCase();
}

function generateHospitalLogoSvgDataUri(hospitalName, hospitalType = 'private') {
  const initials = escapeXml(computeInitials(hospitalName, false));
  const palette = {
    tertiary: { bg: '#702B59', fg: '#FFFFFF', badge: '#B83D83', border: '#F2B9CA', tag: 'TERTIARY' },
    district_hq: { bg: '#5A2147', fg: '#FFFFFF', badge: '#702B59', border: '#E8D5DE', tag: 'GOVT CARE' },
    private: { bg: '#FAF6F7', fg: '#702B59', badge: '#B83D83', border: '#F2B9CA', tag: 'SPECIALTY' },
    phc: { bg: '#FDF2F6', fg: '#8B2D63', badge: '#477B67', border: '#F2B9CA', tag: 'HEALTH CTR' }
  };
  const colors = palette[hospitalType] || palette.private;

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="84" viewBox="0 0 96 84" role="img" aria-label="${escapeXml(hospitalName)} monogram">` +
    `<rect x="1" y="1" width="94" height="82" rx="14" fill="${colors.bg}" stroke="${colors.border}" stroke-width="2"/>` +
    `<path d="M48 16v14M41 23h14" stroke="${colors.badge}" stroke-width="3" stroke-linecap="round"/>` +
    `<text x="48" y="54" text-anchor="middle" font-family="Manrope,Inter,sans-serif" font-size="22" font-weight="800" fill="${colors.fg}">${initials}</text>` +
    `<rect x="16" y="63" width="64" height="14" rx="7" fill="${colors.badge}"/>` +
    `<text x="48" y="73" text-anchor="middle" font-family="Inter,sans-serif" font-size="7.5" font-weight="700" fill="#FFFFFF">${colors.tag}</text>` +
    `</svg>`;

  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

function generateDoctorAvatarSvgDataUri(doctorName) {
  const initials = escapeXml(computeInitials(doctorName, true));
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64" role="img" aria-label="${escapeXml(doctorName)} initials avatar">` +
    `<circle cx="32" cy="32" r="30" fill="#F8DDE3" stroke="#B83D83" stroke-width="2"/>` +
    `<text x="32" y="38" text-anchor="middle" font-family="Manrope,Inter,sans-serif" font-size="20" font-weight="800" fill="#702B59">${initials}</text>` +
    `</svg>`;

  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

module.exports = {
  generateHospitalLogoSvgDataUri,
  generateDoctorAvatarSvgDataUri,
  computeInitials
};
