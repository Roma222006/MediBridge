/**
 * Humanize and localize Super-Admin operational enums via i18n keys.
 * Ensures zero raw UPPER_SNAKE_CASE or snake_case enum strings leak into UI badges.
 */
export function formatEnumLabel(t, group, rawValue) {
  if (rawValue === undefined || rawValue === null || rawValue === '') return '';
  const str = String(rawValue).trim();
  const normalized = group === 'outcome' && str === 'EXECUTED' ? 'ALLOWED' : str;
  const fallback = normalized
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
  return t(`superAdmin.enums.${group}.${normalized}`, { defaultValue: fallback });
}
