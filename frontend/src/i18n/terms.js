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
  patient: 'auth.roles.patient',
  user: 'common.nav.user',
  self: 'common.relationship.self',
  father: 'common.relationship.father',
  mother: 'common.relationship.mother',
  daughter: 'common.relationship.daughter',
  son: 'common.relationship.son',
  spouse: 'common.relationship.spouse',
  sibling: 'common.relationship.sibling',
  other: 'common.relationship.other'
};

const KNOWN_TERMS_FALLBACK = {
  'follow-up': { ta: 'தொடர் கண்காணிப்பு', hi: 'फ़ॉलो-अप' },
  'follow up': { ta: 'தொடர் கண்காணிப்பு', hi: 'फ़ॉलो-अप' },
  'review report': { ta: 'அறிக்கை மதிப்பாய்வு', hi: 'रिपोर्ट समीक्षा' },
  'follow-up checkup': { ta: 'தொடர் பரிசோதனை', hi: 'फ़ॉलो-अप जांच' },
  'new visit': { ta: 'புதிய வருகை', hi: 'नई विज़िट' },
  'routine': { ta: 'வழக்கமான', hi: 'सामान्य' },
  'urgent': { ta: 'அவசரம்', hi: 'अत्यावश्यक' },
  'critical': { ta: 'மிக அவசரம்', hi: 'गंभीर' },
  'high_priority': { ta: 'உயர் முன்னுரிமை', hi: 'उच्च प्राथमिकता' },
  'upcoming': { ta: 'வரவிருக்கும்', hi: 'आगामी' },
  'completed': { ta: 'முடிந்தது', hi: 'पूर्ण' },
  husband: { ta: 'கணவர்', hi: 'पति' },
  wife: { ta: 'மனைவி', hi: 'पत्नी' },
  brother: { ta: 'சகோதரர்', hi: 'भाई' },
  sister: { ta: 'சகோதரி', hi: 'बहन' }
};

const KNOWN_ENTITIES = {
  'kovai medical center & hospital (kmch)': {
    ta: 'கோவை மருத்துவ மையம் & மருத்துவமனை (கே.எம்.சி.ஹெச்)',
    hi: 'कोवई मेडिकल सेंटर एंड हॉस्पिटल (के.एम.सी.एच)'
  },
  'kovai medical center (kmch)': {
    ta: 'கோவை மருத்துவ மையம் (கே.எம்.சி.ஹெச்)',
    hi: 'कोवई मेडिकल सेंटर (के.एम.सी.एच)'
  },
  'kmch annex rural outreach (pollachi)': {
    ta: 'கே.எம்.சி.ஹெச் கிராமப்புற இணைப்பு மையம் (பொள்ளாச்சி)',
    hi: 'के.एम.सी.एच ग्रामीण आउटरीच केंद्र (पोल्लाची)'
  },
  'psg institute of medical sciences & research': {
    ta: 'பி.எஸ்.ஜி மருத்துவ அறிவியல் & ஆராய்ச்சி நிறுவனம்',
    hi: 'पी.एस.जी चिकित्सा विज्ञान एवं अनुसंधान संस्थान'
  },
  'sri ramakrishna hospital': {
    ta: 'ஸ்ரீ ராமகிருஷ்ணா மருத்துவமனை',
    hi: 'श्री रामकृष्ण अस्पताल'
  },
  'kongu district headquarters government hospital (pollachi)': {
    ta: 'கொங்கு மாவட்ட தலைமை அரசு மருத்துவமனை (பொள்ளாச்சி)',
    hi: 'कोंगु जिला मुख्यालय सरकारी अस्पताल (पोल्लाची)'
  },
  'ganga medical centre & hospital (ram nagar)': {
    ta: 'கங்கா மருத்துவ மையம் & மருத்துவமனை (ராம் நகர்)',
    hi: 'गंगा मेडिकल सेंटर एंड हॉस्पिटल (राम नगर)'
  },
  'chennai metro emergency center': {
    ta: 'சென்னை மெட்ரோ அவசர சிகிச்சை மையம்',
    hi: 'चेन्नई मेट्रो इमरजेंसी सेंटर'
  },
  'roma r': { ta: 'ரோமா ஆர்.', hi: 'रोमा आर.' },
  'ragavi r': { ta: 'ராகவி ஆர்.', hi: 'रागवी आर.' },
  'rithika kp': { ta: 'ரித்திகா கே.பி.', hi: 'ऋतिका के.पी.' },
  'dr. sundar m': { ta: 'டாக்டர் சுந்தர் எம்.', hi: 'डॉ. सुंदर एम.' },
  'dr sundar m': { ta: 'டாக்டர் சுந்தர் எம்.', hi: 'डॉ. सुंदर एम.' },
  'dr. k. sundaram': { ta: 'டாக்டர் கே. சுந்தரம்', hi: 'डॉ. के. सुंदराम' },
  'dr. m. revathi': { ta: 'டாக்டர் எம். ரேவதி', hi: 'डॉ. एम. रेवती' },
  'dr. prakash r': { ta: 'டாக்டர் பிரகாஷ் ஆர்.', hi: 'डॉ. प्रकाश आर.' },
  'dr. arumugam': { ta: 'டாக்டர் ஆறுமுகம்', hi: 'डॉ. अरुमुगम' },
  'dr. a. arumugam': { ta: 'டாக்டர் ஏ. ஆறுமுகம்', hi: 'डॉ. ए. अरुमुगम' },
  'dr. lavanya s': { ta: 'டாக்டர் லாவண்யா எஸ்.', hi: 'डॉ. लावण्या एस.' },
  'dr. priya dharshini': { ta: 'டாக்டர் பிரியா தர்ஷினி', hi: 'डॉ. प्रिया दर्शिनी' },
  'anitha k': { ta: 'அனிதா கே.', hi: 'अनिता के.' },
  'karthik s': { ta: 'கார்த்திக் எஸ்.', hi: 'कार्तिक एस.' },
  'priya r': { ta: 'பிரியா ஆர்.', hi: 'प्रिया आर.' },
  'arun k': { ta: 'அருண் கே.', hi: 'अरुण के.' },
  'deepa n': { ta: 'தீபா என்.', hi: 'दीपा एन.' },
  'rajesh k': { ta: 'ராஜேஷ் கே.', hi: 'राजेश के.' },
  'rajesh v': { ta: 'ராஜேஷ் வி.', hi: 'राजेश वी.' },
  'suresh k': { ta: 'சுரேஷ் கே.', hi: 'सुरेश के.' },
  'meena m': { ta: 'மீனா எம்.', hi: 'मीना एम.' },
  'balasubramanian': { ta: 'பாலசுப்ரமணியன்', hi: 'बालसुब्रमण्यन' }
};

const ENTITY_WORD_MAP = {
  dr: { ta: 'டாக்டர்', hi: 'डॉ.' },
  mr: { ta: 'திரு.', hi: 'श्री' },
  mrs: { ta: 'திருமதி', hi: 'श्रीमती' },
  ms: { ta: 'செல்வி', hi: 'सुश्री' },
  hospital: { ta: 'மருத்துவமனை', hi: 'अस्पताल' },
  hospitals: { ta: 'மருத்துவமனைகள்', hi: 'अस्पताल' },
  medical: { ta: 'மருத்துவ', hi: 'मेडिकल' },
  center: { ta: 'மையம்', hi: 'सेंटर' },
  centre: { ta: 'மையம்', hi: 'सेंटर' },
  clinic: { ta: 'மருத்துவக் கூடம்', hi: 'क्लिनिक' },
  institute: { ta: 'நிறுவனம்', hi: 'संस्थान' },
  sciences: { ta: 'அறிவியல்', hi: 'विज्ञान' },
  research: { ta: 'ஆராய்ச்சி', hi: 'अनुसंधान' },
  government: { ta: 'அரசு', hi: 'सरकारी' },
  district: { ta: 'மாவட்ட', hi: 'जिला' },
  headquarters: { ta: 'தலைமை', hi: 'मुख्यालय' },
  annex: { ta: 'இணைப்பு', hi: 'एनेक्स' },
  rural: { ta: 'கிராமப்புற', hi: 'ग्रामीण' },
  outreach: { ta: 'சேவை மையம்', hi: 'आउटरीच' },
  college: { ta: 'கல்லூரி', hi: 'कॉलेज' },
  memorial: { ta: 'நினைவு', hi: 'मेमोरियल' },
  foundation: { ta: 'அறக்கட்டளை', hi: 'फाउंडेशन' },
  trust: { ta: 'அறக்கட்டளை', hi: 'ट्रस्ट' },
  care: { ta: 'பராமரிப்பு', hi: 'केयर' },
  specialty: { ta: 'சிறப்பு', hi: 'स्पेशियलिटी' },
  health: { ta: 'சுகாதார', hi: 'स्वास्थ्य' },
  city: { ta: 'நகர', hi: 'सिटी' },
  state: { ta: 'மாநில', hi: 'राज्य' },
  metro: { ta: 'மெட்ரோ', hi: 'मेट्रो' },
  and: { ta: 'மற்றும்', hi: 'एवं' },
  of: { ta: '', hi: '' },
  kmch: { ta: 'கே.எம்.சி.ஹெச்', hi: 'के.एम.सी.एच' },
  psg: { ta: 'பி.எஸ்.ஜி', hi: 'पी.एस.जी' },
  aiims: { ta: 'எய்ம்ஸ்', hi: 'एम्स' },
  kp: { ta: 'கே.பி.', hi: 'के.पी.' },
  ram: { ta: 'ராம்', hi: 'राम' },
  nagar: { ta: 'நகர்', hi: 'नगर' },
  sri: { ta: 'ஸ்ரீ', hi: 'श्री' },
  ramakrishna: { ta: 'ராமகிருஷ்ணா', hi: 'रामकृष्ण' },
  kovai: { ta: 'கோவை', hi: 'कोवई' },
  kongu: { ta: 'கொங்கு', hi: 'कोंगु' },
  ganga: { ta: 'கங்கா', hi: 'गंगा' },
  peelamedu: { ta: 'பீளமேடு', hi: 'पीलामेडु' },
  avinashi: { ta: 'அவிநாசி', hi: 'अविनाशी' },
  road: { ta: 'சாலை', hi: 'रोड' },
  post: { ta: 'அஞ்சல்', hi: 'पोस्ट' },
  town: { ta: 'நகர்', hi: 'टाउन' },
  palakkad: { ta: 'பாலக்காடு', hi: 'पालक्काड' },
  mettupalayam: { ta: 'மேட்டுப்பாளையம்', hi: 'मेट्टुपालयम' },
  self: { ta: 'தானே', hi: 'स्वयं' },
  father: { ta: 'தந்தை', hi: 'पिता' },
  mother: { ta: 'தாய்', hi: 'माता' },
  daughter: { ta: 'மகள்', hi: 'पुत्री' },
  son: { ta: 'மகன்', hi: 'पुत्र' },
  spouse: { ta: 'துணைவர்', hi: 'जीवनसाथी' },
  patient: { ta: 'நோயாளர்', hi: 'रोगी' }
};

const LETTER_NAMES = {
  ta: {
    a: 'ஏ.', b: 'பி.', c: 'சி.', d: 'டி.', e: 'இ.', f: 'எஃப்.', g: 'ஜி.', h: 'எச்.',
    i: 'ஐ.', j: 'ஜே.', k: 'கே.', l: 'எல்.', m: 'எம்.', n: 'என்.', o: 'ஓ.', p: 'பி.',
    q: 'க்யூ.', r: 'ஆர்.', s: 'எஸ்.', t: 'டி.', u: 'யூ.', v: 'வி.', w: 'டபிள்யூ.',
    x: 'எக்ஸ்.', y: 'ஒய்.', z: 'இசட்.'
  },
  hi: {
    a: 'ए.', b: 'बी.', c: 'सी.', d: 'डी.', e: 'ई.', f: 'एफ.', g: 'जी.', h: 'एच.',
    i: 'आई.', j: 'जे.', k: 'के.', l: 'एल.', m: 'एम.', n: 'एन.', o: 'ओ.', p: 'पी.',
    q: 'क्यू.', r: 'आर.', s: 'एस.', t: 'टी.', u: 'यू.', v: 'वी.', w: 'डब्ल्यू.',
    x: 'एक्स.', y: 'वाई.', z: 'जेड.'
  }
};

const TA_VIRAMA = '்';
const TA_VOWELS_INDEP = {
  aa: 'ஆ', a: 'அ', ee: 'ஈ', ii: 'ஈ', i: 'இ', oo: 'ஊ', uu: 'ஊ', u: 'உ',
  ai: 'ஐ', au: 'ஔ', ou: 'ஔ', e: 'எ', o: 'ஒ'
};
const TA_VOWELS_MATRA = {
  aa: 'ா', a: '', ee: 'ீ', ii: 'ீ', i: 'ி', oo: 'ூ', uu: 'ூ', u: 'ு',
  ai: 'ை', au: 'ௌ', ou: 'ௌ', e: 'ெ', o: 'ொ'
};
const TA_CONSONANTS = [
  ['sh', 'ஷ'], ['ch', 'ச'], ['th', 'த'], ['dh', 'த'], ['bh', 'ப'], ['ph', 'ப'],
  ['kh', 'க'], ['gh', 'க'], ['ng', 'ங'], ['ny', 'ஞ'], ['zh', 'ழ'], ['tr', 'த்ர'],
  ['k', 'க'], ['c', 'க'], ['g', 'க'], ['j', 'ஜ'], ['t', 'ட'], ['d', 'ட'],
  ['n', 'ந'], ['p', 'ப'], ['b', 'ப'], ['f', 'ஃப'], ['m', 'ம'], ['y', 'ய'],
  ['r', 'ர'], ['l', 'ல'], ['v', 'வ'], ['w', 'வ'], ['s', 'ச'], ['h', 'ஹ'],
  ['z', 'ஸ'], ['q', 'க'], ['x', 'க்ஸ']
];

const HI_VIRAMA = '्';
const HI_VOWELS_INDEP = {
  aa: 'आ', a: 'अ', ee: 'ई', ii: 'ई', i: 'इ', oo: 'ऊ', uu: 'ऊ', u: 'उ',
  ai: 'ऐ', au: 'औ', ou: 'औ', e: 'ए', o: 'ओ'
};
const HI_VOWELS_MATRA = {
  aa: 'ा', a: '', ee: 'ी', ii: 'ी', i: 'ि', oo: 'ू', uu: 'ू', u: 'ु',
  ai: 'ै', au: 'ौ', ou: 'ौ', e: 'े', o: 'ो'
};
const HI_CONSONANTS = [
  ['sh', 'श'], ['ch', 'च'], ['th', 'थ'], ['dh', 'ध'], ['bh', 'भ'], ['ph', 'फ'],
  ['kh', 'ख'], ['gh', 'घ'], ['ng', 'ंग'], ['ny', 'न्य'], ['zh', 'झ'], ['tr', 'त्र'],
  ['k', 'क'], ['c', 'क'], ['g', 'ग'], ['j', 'ज'], ['t', 'त'], ['d', 'द'],
  ['n', 'न'], ['p', 'प'], ['b', 'ब'], ['f', 'फ'], ['m', 'म'], ['y', 'य'],
  ['r', 'र'], ['l', 'ल'], ['v', 'व'], ['w', 'व'], ['s', 'स'], ['h', 'ह'],
  ['z', 'ज़'], ['q', 'क'], ['x', 'क्स']
];

function matchTable(str, index, keys) {
  for (const k of keys) {
    if (str.startsWith(k, index)) return k;
  }
  return null;
}

function transliterateWordToIndic(word, targetLang) {
  if (!word || !/[a-zA-Z]/.test(word)) return word;
  // Preserve emails, codes/IDs with hyphens + numbers, or non-Latin text already localized
  if (/@/.test(word) || (/^[A-Z0-9_-]{3,}$/.test(word) && /\d/.test(word))) {
    return word;
  }

  const lower = word.toLowerCase();
  if (lower.length === 1 && LETTER_NAMES[targetLang]?.[lower]) {
    return LETTER_NAMES[targetLang][lower];
  }

  const virama = targetLang === 'ta' ? TA_VIRAMA : HI_VIRAMA;
  const indep = targetLang === 'ta' ? TA_VOWELS_INDEP : HI_VOWELS_INDEP;
  const matra = targetLang === 'ta' ? TA_VOWELS_MATRA : HI_VOWELS_MATRA;
  const consList = targetLang === 'ta' ? TA_CONSONANTS : HI_CONSONANTS;
  const vowelKeys = Object.keys(indep).sort((a, b) => b.length - a.length);

  let out = '';
  let idx = 0;
  let prevCons = false;

  while (idx < lower.length) {
    const ch = lower[idx];
    if (!/[a-z]/.test(ch)) {
      if (prevCons) {
        out += virama;
        prevCons = false;
      }
      out += word[idx];
      idx += 1;
      continue;
    }

    const vKey = matchTable(lower, idx, vowelKeys);
    if (vKey) {
      if (prevCons) {
        out += matra[vKey];
        prevCons = false;
      } else {
        out += indep[vKey];
      }
      idx += vKey.length;
      continue;
    }

    let matchedCons = null;
    for (const [pat, glyph] of consList) {
      if (lower.startsWith(pat, idx)) {
        matchedCons = [pat, glyph];
        break;
      }
    }

    if (matchedCons) {
      if (prevCons) {
        out += virama;
      }
      out += matchedCons[1];
      prevCons = true;
      idx += matchedCons[0].length;
    } else {
      if (prevCons) {
        out += virama;
        prevCons = false;
      }
      out += word[idx];
      idx += 1;
    }
  }

  if (prevCons) {
    // End word cleanly: Tamil adds pulli on trailing consonant; Hindi preserves inherent schwa unless consonant-ending code
    if (targetLang === 'ta') {
      out += virama;
    }
  }

  return out;
}

/**
 * Localizes any hospital name, doctor name, patient name, or facility label
 * into Tamil ('ta') or Hindi ('hi') using deterministic curated maps and
 * an offline phonetic Latin-to-Indic transliterator (zero external API calls).
 */
export function localizeDisplayName(raw, lngOverride) {
  if (!raw || typeof raw !== 'string') return raw || '';
  const trimmed = raw.trim();
  if (!trimmed) return raw;

  const activeLang = (lngOverride || i18n.resolvedLanguage || i18n.language || 'en').split('-')[0].toLowerCase();
  if (activeLang !== 'ta' && activeLang !== 'hi') {
    return raw;
  }

  // Already contains Tamil or Devanagari characters
  if (/[\u0B80-\u0BFF\u0900-\u097F]/.test(trimmed)) {
    return raw;
  }

  const lowerExact = trimmed.toLowerCase().replace(/\s+/g, ' ');
  if (KNOWN_ENTITIES[lowerExact]?.[activeLang]) {
    return KNOWN_ENTITIES[lowerExact][activeLang];
  }

  // Tokenize preserving whitespace and delimiters so punctuation/parentheses stay intact
  const tokens = trimmed.split(/(\s+|[(),&/.-])/);
  const localizedTokens = [];

  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i];
    if (!tok) continue;

    // Combine "Dr" + "." cleanly without leaving stray dot after localized "டாக்டர்"
    if (/^(dr|mr|mrs|ms)$/i.test(tok) && tokens[i + 1] === '.') {
      const mapped = ENTITY_WORD_MAP[tok.toLowerCase()]?.[activeLang];
      if (mapped) {
        localizedTokens.push(mapped);
        i += 1;
        continue;
      }
    }

    if (/^(\s+|[(),&/.-])$/.test(tok)) {
      localizedTokens.push(tok);
      continue;
    }

    const tokLower = tok.toLowerCase();
    if (Object.prototype.hasOwnProperty.call(ENTITY_WORD_MAP, tokLower)) {
      const mapped = ENTITY_WORD_MAP[tokLower][activeLang];
      if (mapped !== undefined) {
        localizedTokens.push(mapped);
        continue;
      }
    }

    localizedTokens.push(transliterateWordToIndic(tok, activeLang));
  }

  return localizedTokens.join('').replace(/\s{2,}/g, ' ').replace(/\(\s+/g, '(').replace(/\s+\)/g, ')').trim();
}

/**
 * Translates common medical specialties, departments, cities, modes, roles, relationships,
 * and statuses using locale dictionaries while leaving proper names/unknown free-text intact.
 */
export function translateTerm(raw) {
  if (!raw || typeof raw !== 'string') return raw || '';
  const trimmed = raw.trim();
  if (!trimmed) return raw;

  const activeLang = (i18n.resolvedLanguage || i18n.language || 'en').split('-')[0].toLowerCase();
  const lower = trimmed.toLowerCase();
  const mappedKey = TERM_KEY_MAP[lower];
  if (mappedKey) {
    if (mappedKey.startsWith('common.')) {
      const subKey = mappedKey.replace(/^common\./, '');
      if (i18n.exists(`common:${subKey}`)) return i18n.t(`common:${subKey}`);
    }
    if (i18n.exists(mappedKey)) return i18n.t(mappedKey);
  }

  if ((activeLang === 'ta' || activeLang === 'hi') && KNOWN_TERMS_FALLBACK[lower]?.[activeLang]) {
    return KNOWN_TERMS_FALLBACK[lower][activeLang];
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
