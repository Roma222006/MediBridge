import i18n from './config';

const TERM_KEY_MAP = {
  cardiology: 'common.terms.cardiology',
  'interventional cardiology': 'common.terms.interventionalCardiology',
  neurology: 'common.terms.neurology',
  orthopedics: 'common.terms.orthopedics',
  'orthopedics & trauma': 'common.terms.orthopedicsTrauma',
  pediatrics: 'common.terms.pediatrics',
  'general medicine': 'common.terms.generalMedicine',
  general: 'common.terms.general',
  dermatology: 'common.terms.dermatology',
  gynecology: 'common.terms.gynecology',
  ophthalmology: 'common.terms.ophthalmology',
  ent: 'common.terms.ent',
  'emergency & trauma': 'common.terms.emergencyTrauma',
  emergency: 'common.terms.emergency',
  'consultant cardiologist': 'common.terms.consultantCardiologist',
  'imaging & diagnostics': 'common.terms.imagingDiagnostics',
  radiology: 'common.terms.radiology',
  pathology: 'common.terms.pathology',
  diagnostic: 'common.terms.diagnostic',
  consultation: 'common.terms.consultation',
  teleconsultation: 'common.terms.teleconsultation',
  'in-person': 'common.terms.inPerson',
  in_person: 'common.terms.inPerson',
  online: 'common.terms.online',
  government: 'common.terms.government',
  private: 'common.terms.private',
  trust: 'common.terms.trust',
  tertiary: 'common.terms.tertiary',
  coimbatore: 'patient.search.districts.Coimbatore',
  pollachi: 'patient.search.districts.Pollachi',
  tiruppur: 'patient.search.districts.Tiruppur',
  salem: 'patient.search.districts.Salem',
  chennai: 'patient.search.districts.Chennai',
  'hospital administrator': 'common.nav.hospitalAdmin',
  'super administrator': 'common.nav.superAdmin',
  doctor: 'common.nav.doctor',
  user: 'common.nav.user'
};

/**
 * Translates common medical specialties, departments, cities, modes, roles, and statuses
 * using locale dictionaries while leaving proper names/unknown free-text intact.
 */
export function translateTerm(raw) {
  if (!raw || typeof raw !== 'string') return raw || '';
  const trimmed = raw.trim();
  if (!trimmed) return raw;

  const lower = trimmed.toLowerCase();
  const mappedKey = TERM_KEY_MAP[lower];
  if (mappedKey) {
    if (mappedKey.startsWith('common.')) {
      const subKey = mappedKey.replace(/^common\./, '');
      if (i18n.exists(`common:${subKey}`)) return i18n.t(`common:${subKey}`);
    }
    if (i18n.exists(mappedKey)) return i18n.t(mappedKey);
  }

  const statusSuffix = trimmed.toUpperCase().replace(/[\s-]+/g, '_');
  if (i18n.exists(`status:${statusSuffix}`)) {
    return i18n.t(`status:${statusSuffix}`);
  }
  if (i18n.exists(`common.status.${statusSuffix}`)) {
    return i18n.t(`common.status.${statusSuffix}`);
  }

  return raw;
}
