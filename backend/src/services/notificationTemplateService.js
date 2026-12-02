/**
 * Server-side localized notification & multi-channel template service.
 *
 * Security & privacy guarantee (i18n Spec Section 8):
 * - Stores/accepts event type + sanitized parameters rather than free-text English prose.
 * - Renders in recipient's preferredLanguage ('en', 'ta', 'hi'; default 'en').
 * - NEVER includes medical or clinical details (diagnosis, medication, symptoms,
 *   clinical notes, lab results, etc.) in SMS, push, or unencrypted email.
 * - SMS payloads track UTF-16/UCS-2 vs GSM-7 encoding and segment counts, flagging
 *   Tamil & Hindi SMS delivery as "Needs verification with the SMS provider".
 */

const ALLOWED_LANGUAGES = ['en', 'ta', 'hi'];

const BANNED_CLINICAL_KEYS = new Set([
  'diagnosis',
  'diagnoses',
  'medication',
  'medications',
  'prescription',
  'prescriptions',
  'symptoms',
  'symptom',
  'clinicalNotes',
  'clinicalNote',
  'notes',
  'labResults',
  'labReport',
  'labs',
  'condition',
  'icdCode',
  'icd10',
  'treatment',
  'allergies',
  'vitals',
  'medicalHistory',
  'chiefComplaint',
  'assessment',
  'abhaId',
  'aadhaar',
  'dob'
]);

const SAFE_EXTERNAL_KEYS = new Set([
  'hospitalName',
  'referenceNumber',
  'referralNumber',
  'status',
  'decision',
  'date',
  'startTime',
  'deadlineAt',
  'doctorName',
  'targetSpecialty',
  'priority',
  'targetType',
  'role',
  'link',
  'facilityCode'
]);

function normalizeLanguage(lang) {
  if (typeof lang !== 'string') return 'en';
  const base = lang.trim().toLowerCase().split('-')[0];
  return ALLOWED_LANGUAGES.includes(base) ? base : 'en';
}

function sanitizeTextValue(val, maxLen = 120) {
  if (val === null || val === undefined) return '';
  const cleaned = String(val)
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen - 1)}…` : cleaned;
}

/**
 * Strips any clinical/medical fields or unsafe keys from params.
 * External channels (SMS, push, unencrypted email) only read allow-listed operational fields.
 */
function sanitizeNotificationParams(rawParams = {}) {
  if (!rawParams || typeof rawParams !== 'object') return {};
  const safe = {};
  for (const [key, value] of Object.entries(rawParams)) {
    if (BANNED_CLINICAL_KEYS.has(key)) continue;
    const lower = key.toLowerCase();
    if (
      lower.includes('diagnos') ||
      lower.includes('medic') ||
      lower.includes('symptom') ||
      lower.includes('clinical') ||
      lower.includes('prescrip') ||
      lower.includes('lab') ||
      lower.includes('allerg') ||
      lower.includes('vital')
    ) {
      continue;
    }
    if (SAFE_EXTERNAL_KEYS.has(key) || key === 'reason' || key === 'comments') {
      safe[key] = sanitizeTextValue(value, 160);
    }
  }
  return safe;
}

function inspectSmsPayload(text, lang) {
  const normalizedLang = normalizeLanguage(lang);
  const str = String(text || '');
  // GSM-7 basic character check (ASCII printable subset minus extended/Unicode script code points)
  const isGsm7 = /^[\x20-\x7E\r\n]*$/.test(str);
  const encoding = isGsm7 ? 'GSM-7' : 'UCS-2';
  const charLength = str.length;
  const maxSingleSegmentChars = encoding === 'GSM-7' ? 160 : 70;
  const concatSegmentChars = encoding === 'GSM-7' ? 153 : 67;
  const segmentCount =
    charLength <= maxSingleSegmentChars
      ? 1
      : Math.ceil(charLength / concatSegmentChars);

  return {
    text: str,
    encoding,
    charLength,
    segmentCount,
    maxSingleSegmentChars,
    providerVerificationStatus:
      normalizedLang === 'en'
        ? 'GSM_STANDARD'
        : 'Needs verification with the SMS provider',
    clinicalDetailsIncluded: false
  };
}

function interpolate(template, params) {
  return String(template).replace(/\{\{(\w+)\}\}/g, (_, key) => {
    const value = params[key];
    return value !== undefined && value !== null && value !== '' ? String(value) : '-';
  });
}

const TEMPLATES = {
  HOSPITAL_APPROVAL: {
    en: {
      title: 'Hospital Empanelment {{status}}',
      message: 'Your facility empanelment status has been updated to {{status}}. Check the admin console for details.',
      emailSubject: 'MediBridge: Hospital Empanelment Status Update ({{status}})',
      emailBody: 'Facility status for {{hospitalName}} is now {{status}}. Sign in to MediBridge Admin Console to view official instructions.',
      sms: 'MediBridge: Facility {{hospitalName}} status updated to {{status}}. Sign in for details.',
      pushTitle: 'Hospital Empanelment {{status}}',
      pushBody: 'Status updated for {{hospitalName}}.'
    },
    ta: {
      title: 'மருத்துவமனை இணைப்பு {{status}}',
      message: 'உங்கள் மருத்துவமனை இணைப்பு நிலை {{status}} என புதுப்பிக்கப்பட்டுள்ளது. விவரங்களுக்கு நிர்வாக தளத்தைப் பார்க்கவும்.',
      emailSubject: 'MediBridge: மருத்துவமனை இணைப்பு நிலை ({{status}})',
      emailBody: '{{hospitalName}} மருத்துவமனை நிலை தற்போது {{status}} ஆகும். விவரங்களுக்கு MediBridge தளத்தில் உள்நுழையவும்.',
      sms: 'MediBridge: {{hospitalName}} நிலை {{status}} ஆக உள்ளது. தளத்தில் பார்க்கவும்.',
      pushTitle: 'மருத்துவமனை இணைப்பு {{status}}',
      pushBody: '{{hospitalName}} நிலை புதுப்பிக்கப்பட்டது.'
    },
    hi: {
      title: 'अस्पताल पैनल स्थिति: {{status}}',
      message: 'आपके अस्पताल की पैनल स्थिति {{status}} में अपडेट की गई है। विवरण के लिए एडमिन कंसोल देखें।',
      emailSubject: 'MediBridge: अस्पताल पैनल स्थिति अपडेट ({{status}})',
      emailBody: '{{hospitalName}} की स्थिति अब {{status}} है। आधिकारिक जानकारी के लिए MediBridge पर साइन इन करें।',
      sms: 'MediBridge: {{hospitalName}} की स्थिति {{status}} हुई। विवरण के लिए लॉगिन करें।',
      pushTitle: 'अस्पताल पैनल स्थिति: {{status}}',
      pushBody: '{{hospitalName}} की स्थिति अपडेट की गई।'
    }
  },
  HOSPITAL_REGISTRATION: {
    en: {
      title: 'New Hospital Registration',
      message: 'Facility {{hospitalName}} submitted a registration application for verification.',
      emailSubject: 'MediBridge: New Hospital Registration ({{hospitalName}})',
      emailBody: 'A new registration for {{hospitalName}} is queued for verification review in the Super-Admin console.',
      sms: 'MediBridge: New registration from {{hospitalName}} awaiting review.',
      pushTitle: 'New Hospital Registration',
      pushBody: '{{hospitalName}} awaits verification.'
    },
    ta: {
      title: 'புதிய மருத்துவமனை பதிவு',
      message: '{{hospitalName}} சரிபார்ப்புக்காக புதிய பதிவு விண்ணப்பத்தை சமர்ப்பித்துள்ளது.',
      emailSubject: 'MediBridge: புதிய மருத்துவமனை பதிவு ({{hospitalName}})',
      emailBody: '{{hospitalName}} பதிவு விண்ணப்பம் சரிபார்ப்புக்காக வரிசையில் உள்ளது.',
      sms: 'MediBridge: {{hospitalName}} புதிய பதிவு ஆய்வில் உள்ளது.',
      pushTitle: 'புதிய மருத்துவமனை பதிவு',
      pushBody: '{{hospitalName}} சரிபார்ப்புக்குக் காத்திருக்கிறது.'
    },
    hi: {
      title: 'नया अस्पताल पंजीकरण',
      message: '{{hospitalName}} ने सत्यापन के लिए पंजीकरण आवेदन जमा किया है।',
      emailSubject: 'MediBridge: नया अस्पताल पंजीकरण ({{hospitalName}})',
      emailBody: '{{hospitalName}} का पंजीकरण आवेदन सुपर-एडमिन समीक्षा के लिए कतार में है।',
      sms: 'MediBridge: {{hospitalName}} का नया पंजीकरण समीक्षा के लिए है।',
      pushTitle: 'नया अस्पताल पंजीकरण',
      pushBody: '{{hospitalName}} सत्यापन की प्रतीक्षा में है।'
    }
  },
  SECURITY_ALERT: {
    en: {
      title: 'Account Status {{status}}',
      message: 'Account status has been updated to {{status}}. Sign in to MediBridge for details.',
      emailSubject: 'MediBridge Security Notice: Account Status {{status}}',
      emailBody: 'Your MediBridge account status changed to {{status}}. Review account notices inside the portal.',
      sms: 'MediBridge Security: Account status updated to {{status}}. Check portal.',
      pushTitle: 'Account Security Update',
      pushBody: 'Status updated to {{status}}.'
    },
    ta: {
      title: 'கணக்கு நிலை {{status}}',
      message: 'கணக்கு நிலை {{status}} என புதுப்பிக்கப்பட்டுள்ளது. விவரங்களுக்கு MediBridge-இல் உள்நுழையவும்.',
      emailSubject: 'MediBridge பாதுகாப்பு அறிவிப்பு: கணக்கு நிலை {{status}}',
      emailBody: 'உங்கள் MediBridge கணக்கு நிலை {{status}} ஆக மாற்றப்பட்டுள்ளது. போர்ட்டலில் விவரங்களைப் பார்க்கவும்.',
      sms: 'MediBridge: கணக்கு நிலை {{status}} ஆக மாற்றப்பட்டது. தளத்தில் பார்க்கவும்.',
      pushTitle: 'கணக்கு பாதுகாப்பு அறிவிப்பு',
      pushBody: 'கணக்கு நிலை {{status}} என புதுப்பிக்கப்பட்டது.'
    },
    hi: {
      title: 'खाता स्थिति {{status}}',
      message: 'आपका खाता स्थिति {{status}} में अपडेट किया गया है। विवरण के लिए MediBridge में साइन इन करें।',
      emailSubject: 'MediBridge सुरक्षा सूचना: खाता स्थिति {{status}}',
      emailBody: 'आपके MediBridge खाते की स्थिति {{status}} हो गई है। पोर्टल पर विवरण देखें।',
      sms: 'MediBridge सुरक्षा: खाता स्थिति {{status}} हुई। पोर्टल देखें।',
      pushTitle: 'खाता सुरक्षा अपडेट',
      pushBody: 'स्थिति {{status}} में अपडेट की गई।'
    }
  },
  APPOINTMENT_NEW: {
    en: {
      title: 'Appointment Confirmed ({{referenceNumber}})',
      message: 'Your appointment {{referenceNumber}} on {{date}} at {{startTime}} is confirmed.',
      emailSubject: 'MediBridge: Appointment Confirmed ({{referenceNumber}})',
      emailBody: 'Appointment {{referenceNumber}} is scheduled for {{date}} at {{startTime}}. Open your patient portal for pass and instructions.',
      sms: 'MediBridge: Appt {{referenceNumber}} confirmed for {{date}} {{startTime}}. Check portal.',
      pushTitle: 'Appointment Confirmed',
      pushBody: 'Ref {{referenceNumber}} on {{date}} at {{startTime}}.'
    },
    ta: {
      title: 'சந்திப்பு உறுதி செய்யப்பட்டது ({{referenceNumber}})',
      message: '{{date}} அன்று {{startTime}} மணிக்கு உங்கள் சந்திப்பு ({{referenceNumber}}) உறுதி செய்யப்பட்டது.',
      emailSubject: 'MediBridge: சந்திப்பு உறுதி ({{referenceNumber}})',
      emailBody: 'உங்கள் சந்திப்பு {{referenceNumber}} ({{date}}, {{startTime}}) உறுதி செய்யப்பட்டுள்ளது. விவரங்களுக்கு போர்ட்டலைப் பார்க்கவும்.',
      sms: 'MediBridge: {{referenceNumber}} ({{date}} {{startTime}}) உறுதி. தளத்தில் பார்க்கவும்.',
      pushTitle: 'சந்திப்பு உறுதி',
      pushBody: '{{referenceNumber}} — {{date}} {{startTime}}.'
    },
    hi: {
      title: 'अपॉइंटमेंट की पुष्टि हुई ({{referenceNumber}})',
      message: '{{date}} को {{startTime}} बजे आपका अपॉइंटमेंट ({{referenceNumber}}) कन्फर्म हो गया है।',
      emailSubject: 'MediBridge: अपॉइंटमेंट कन्फर्म ({{referenceNumber}})',
      emailBody: 'अपॉइंटमेंट {{referenceNumber}} ({{date}}, {{startTime}}) कन्फर्म है। विवरण के लिए पोर्टल देखें।',
      sms: 'MediBridge: {{referenceNumber}} ({{date}} {{startTime}}) कन्फर्म। पोर्टल देखें।',
      pushTitle: 'अपॉइंटमेंट कन्फर्म',
      pushBody: '{{referenceNumber}} — {{date}} {{startTime}}।'
    }
  },
  APPOINTMENT_CANCELLED: {
    en: {
      title: 'Appointment Cancelled ({{referenceNumber}})',
      message: 'Appointment {{referenceNumber}} has been cancelled. Open the portal to rebook.',
      emailSubject: 'MediBridge: Appointment Cancelled ({{referenceNumber}})',
      emailBody: 'Appointment {{referenceNumber}} was cancelled. Visit MediBridge to book another slot.',
      sms: 'MediBridge: Appt {{referenceNumber}} cancelled. Open portal to rebook.',
      pushTitle: 'Appointment Cancelled',
      pushBody: 'Ref {{referenceNumber}} has been cancelled.'
    },
    ta: {
      title: 'சந்திப்பு ரத்து செய்யப்பட்டது ({{referenceNumber}})',
      message: 'சந்திப்பு {{referenceNumber}} ரத்து செய்யப்பட்டது. மீண்டும் முன்பதிவு செய்ய போர்ட்டலைத் திறக்கவும்.',
      emailSubject: 'MediBridge: சந்திப்பு ரத்து ({{referenceNumber}})',
      emailBody: 'சந்திப்பு {{referenceNumber}} ரத்து செய்யப்பட்டது. புதிய நேரம் முன்பதிவு செய்ய MediBridge-ஐப் பயன்படுத்தவும்.',
      sms: 'MediBridge: {{referenceNumber}} ரத்து செய்யப்பட்டது. தளத்தில் புதிய நேரம் எடுக்கவும்.',
      pushTitle: 'சந்திப்பு ரத்து',
      pushBody: 'எண் {{referenceNumber}} ரத்து செய்யப்பட்டது.'
    },
    hi: {
      title: 'अपॉइंटमेंट रद्द ({{referenceNumber}})',
      message: 'अपॉइंटमेंट {{referenceNumber}} रद्द कर दिया गया है। नया स्लॉट बुक करने के लिए पोर्टल खोलें।',
      emailSubject: 'MediBridge: अपॉइंटमेंट रद्द ({{referenceNumber}})',
      emailBody: 'अपॉइंटमेंट {{referenceNumber}} रद्द हो गया है। फिर से बुकिंग के लिए MediBridge खोलें।',
      sms: 'MediBridge: {{referenceNumber}} रद्द हुआ। नया स्लॉट पोर्टल पर बुक करें।',
      pushTitle: 'अपॉइंटमेंट रद्द',
      pushBody: 'संदर्भ {{referenceNumber}} रद्द हो गया।'
    }
  },
  APPOINTMENT_RESCHEDULED: {
    en: {
      title: 'Appointment Rescheduled ({{referenceNumber}})',
      message: 'Appointment {{referenceNumber}} has been updated to {{date}} at {{startTime}}.',
      emailSubject: 'MediBridge: Appointment Rescheduled ({{referenceNumber}})',
      emailBody: 'Appointment {{referenceNumber}} is now scheduled for {{date}} at {{startTime}}.',
      sms: 'MediBridge: Appt {{referenceNumber}} moved to {{date}} {{startTime}}.',
      pushTitle: 'Appointment Rescheduled',
      pushBody: 'Ref {{referenceNumber}}: {{date}} at {{startTime}}.'
    },
    ta: {
      title: 'சந்திப்பு நேரம் மாற்றப்பட்டது ({{referenceNumber}})',
      message: 'சந்திப்பு {{referenceNumber}} தற்போது {{date}} அன்று {{startTime}} மணிக்கு மாற்றப்பட்டுள்ளது.',
      emailSubject: 'MediBridge: சந்திப்பு நேரம் மாற்றம் ({{referenceNumber}})',
      emailBody: 'சந்திப்பு {{referenceNumber}} இப்போது {{date}} அன்று {{startTime}} மணிக்கு திட்டமிடப்பட்டுள்ளது.',
      sms: 'MediBridge: {{referenceNumber}} புதிய நேரம் {{date}} {{startTime}}.',
      pushTitle: 'சந்திப்பு நேரம் மாற்றம்',
      pushBody: '{{referenceNumber}}: {{date}} {{startTime}}.'
    },
    hi: {
      title: 'अपॉइंटमेंट का समय बदला ({{referenceNumber}})',
      message: 'अपॉइंटमेंट {{referenceNumber}} अब {{date}} को {{startTime}} बजे के लिए निर्धारित है।',
      emailSubject: 'MediBridge: अपॉइंटमेंट पुनर्निर्धारित ({{referenceNumber}})',
      emailBody: 'अपॉइंटमेंट {{referenceNumber}} अब {{date}} को {{startTime}} बजे है।',
      sms: 'MediBridge: {{referenceNumber}} नया समय {{date}} {{startTime}}।',
      pushTitle: 'अपॉइंटमेंट समय बदला',
      pushBody: '{{referenceNumber}}: {{date}} {{startTime}}।'
    }
  },
  REASSIGNMENT_OUTCOME: {
    en: {
      title: 'Doctor Schedule Update ({{referenceNumber}})',
      message: 'Please review reassignment options for appointment {{referenceNumber}} before {{deadlineAt}}.',
      emailSubject: 'MediBridge: Action Required for Appointment {{referenceNumber}}',
      emailBody: 'A schedule change affects appointment {{referenceNumber}}. Sign in before {{deadlineAt}} to choose a replacement slot or cancel.',
      sms: 'MediBridge: Action needed for {{referenceNumber}} by {{deadlineAt}}. Open portal.',
      pushTitle: 'Schedule Reassignment Notice',
      pushBody: 'Review options for {{referenceNumber}}.'
    },
    ta: {
      title: 'மருத்துவர் நேர மாற்றம் ({{referenceNumber}})',
      message: 'சந்திப்பு {{referenceNumber}} க்கான மாற்று விருப்பங்களை {{deadlineAt}} முன் பார்க்கவும்.',
      emailSubject: 'MediBridge: {{referenceNumber}} க்கான மாற்று நடவடிக்கை தேவை',
      emailBody: 'சந்திப்பு {{referenceNumber}} நேர மாற்றம் குறித்து {{deadlineAt}} முன் போர்ட்டலில் தேர்வு செய்யவும்.',
      sms: 'MediBridge: {{referenceNumber}} மாற்றத்தை {{deadlineAt}} முன் பார்க்கவும்.',
      pushTitle: 'மருத்துவர் நேர மாற்றம்',
      pushBody: '{{referenceNumber}} க்கான விருப்பங்களைப் பார்க்கவும்.'
    },
    hi: {
      title: 'डॉक्टर शेड्यूल अपडेट ({{referenceNumber}})',
      message: 'कृपया {{deadlineAt}} से पहले अपॉइंटमेंट {{referenceNumber}} के लिए विकल्प देखें।',
      emailSubject: 'MediBridge: अपॉइंटमेंट {{referenceNumber}} के लिए कार्रवाई आवश्यक',
      emailBody: 'अपॉइंटमेंट {{referenceNumber}} के शेड्यूल में बदलाव है। {{deadlineAt}} से पहले पोर्टल पर विकल्प चुनें।',
      sms: 'MediBridge: {{referenceNumber}} के लिए {{deadlineAt}} तक पोर्टल देखें।',
      pushTitle: 'शेड्यूल बदलाव सूचना',
      pushBody: '{{referenceNumber}} के विकल्प देखें।'
    }
  },
  REFERRAL_NEW: {
    en: {
      title: 'New Facility Referral ({{referralNumber}})',
      message: 'Referral {{referralNumber}} has been routed. Open the portal for intake details.',
      emailSubject: 'MediBridge: Referral Notice ({{referralNumber}})',
      emailBody: 'Referral {{referralNumber}} was created in MediBridge. Sign in to review transfer status.',
      sms: 'MediBridge: Referral {{referralNumber}} issued. Open portal for details.',
      pushTitle: 'Referral Notice',
      pushBody: 'Referral {{referralNumber}} is active.'
    },
    ta: {
      title: 'புதிய பரிந்துரை ({{referralNumber}})',
      message: 'பரிந்துரை {{referralNumber}} அனுப்பப்பட்டுள்ளது. விவரங்களுக்கு போர்ட்டலைத் திறக்கவும்.',
      emailSubject: 'MediBridge: பரிந்துரை அறிவிப்பு ({{referralNumber}})',
      emailBody: 'பரிந்துரை {{referralNumber}} உருவாக்கப்பட்டது. நிலை அறிய போர்ட்டலில் உள்நுழையவும்.',
      sms: 'MediBridge: பரிந்துரை {{referralNumber}} அனுப்பப்பட்டது. தளத்தில் பார்க்கவும்.',
      pushTitle: 'புதிய பரிந்துரை',
      pushBody: 'பரிந்துரை {{referralNumber}} செயலில் உள்ளது.'
    },
    hi: {
      title: 'नया रेफरल ({{referralNumber}})',
      message: 'रेफरल {{referralNumber}} भेजा गया है। विवरण के लिए पोर्टल खोलें।',
      emailSubject: 'MediBridge: रेफरल सूचना ({{referralNumber}})',
      emailBody: 'रेफरल {{referralNumber}} बनाया गया है। स्थिति देखने के लिए पोर्टल में साइन इन करें।',
      sms: 'MediBridge: रेफरल {{referralNumber}} जारी। विवरण पोर्टल पर देखें।',
      pushTitle: 'रेफरल सूचना',
      pushBody: 'रेफरल {{referralNumber}} सक्रिय है।'
    }
  },
  REFERRAL_STATUS: {
    en: {
      title: 'Referral Status Updated ({{referralNumber}})',
      message: 'Referral {{referralNumber}} status is now {{status}}. Check the portal for next steps.',
      emailSubject: 'MediBridge: Referral Update ({{referralNumber}})',
      emailBody: 'Referral {{referralNumber}} has been updated to {{status}}. Sign in for transfer instructions.',
      sms: 'MediBridge: Referral {{referralNumber}} is now {{status}}. Check portal.',
      pushTitle: 'Referral Update',
      pushBody: '{{referralNumber}}: {{status}}.'
    },
    ta: {
      title: 'பரிந்துரை நிலை புதுப்பிப்பு ({{referralNumber}})',
      message: 'பரிந்துரை {{referralNumber}} நிலை இப்போது {{status}} ஆகும். போர்ட்டலில் பார்க்கவும்.',
      emailSubject: 'MediBridge: பரிந்துரை நிலை ({{referralNumber}})',
      emailBody: 'பரிந்துரை {{referralNumber}} நிலை {{status}} என புதுப்பிக்கப்பட்டுள்ளது.',
      sms: 'MediBridge: பரிந்துரை {{referralNumber}} நிலை {{status}}.',
      pushTitle: 'பரிந்துரை நிலை',
      pushBody: '{{referralNumber}}: {{status}}.'
    },
    hi: {
      title: 'रेफरल स्थिति अपडेट ({{referralNumber}})',
      message: 'रेफरल {{referralNumber}} की स्थिति अब {{status}} है। आगे के चरण पोर्टल पर देखें।',
      emailSubject: 'MediBridge: रेफरल अपडेट ({{referralNumber}})',
      emailBody: 'रेफरल {{referralNumber}} को {{status}} पर अपडेट किया गया है।',
      sms: 'MediBridge: रेफरल {{referralNumber}} की स्थिति {{status}} है।',
      pushTitle: 'रेफरल अपडेट',
      pushBody: '{{referralNumber}}: {{status}}।'
    }
  },
  CONSENT_GRANTED: {
    en: {
      title: 'Record Consent Granted',
      message: 'A health record access consent update has been recorded in your vault.',
      emailSubject: 'MediBridge: Record Access Consent Granted',
      emailBody: 'Record access consent was granted on your account. Manage access anytime from Consent Ledger.',
      sms: 'MediBridge: Record access consent updated. Review in Consent Ledger.',
      pushTitle: 'Consent Granted',
      pushBody: 'Record access consent updated.'
    },
    ta: {
      title: 'பதிவு அணுகல் ஒப்புதல் வழங்கப்பட்டது',
      message: 'உங்கள் கணக்கில் சுகாதாரப் பதிவு அணுகல் ஒப்புதல் பதிவு செய்யப்பட்டது.',
      emailSubject: 'MediBridge: பதிவு அணுகல் ஒப்புதல்',
      emailBody: 'பதிவு அணுகல் ஒப்புதல் வழங்கப்பட்டது. ஒப்புதல் பதிவேட்டில் எப்போது வேண்டுமானாலும் நிர்வகிக்கலாம்.',
      sms: 'MediBridge: பதிவு அணுகல் ஒப்புதல் புதுப்பிக்கப்பட்டது. தளத்தில் பார்க்கவும்.',
      pushTitle: 'ஒப்புதல் வழங்கப்பட்டது',
      pushBody: 'பதிவு அணுகல் ஒப்புதல் புதுப்பிக்கப்பட்டது.'
    },
    hi: {
      title: 'रिकॉर्ड सहमति प्रदान की गई',
      message: 'आपके खाते में स्वास्थ्य रिकॉर्ड एक्सेस सहमति दर्ज की गई है।',
      emailSubject: 'MediBridge: रिकॉर्ड एक्सेस सहमति सूचना',
      emailBody: 'आपके खाते पर रिकॉर्ड एक्सेस की सहमति दी गई है। आप इसे कभी भी प्रबंधित कर सकते हैं।',
      sms: 'MediBridge: रिकॉर्ड सहमति अपडेट हुई। पोर्टल पर देखें।',
      pushTitle: 'सहमति प्रदान की गई',
      pushBody: 'रिकॉर्ड एक्सेस सहमति अपडेट हुई।'
    }
  },
  CONSENT_REVOKED: {
    en: {
      title: 'Record Consent Revoked',
      message: 'A health record access consent has been revoked.',
      emailSubject: 'MediBridge: Record Access Consent Revoked',
      emailBody: 'Record access consent was revoked on your account. Review your Consent Ledger for active permissions.',
      sms: 'MediBridge: Record access consent revoked. Check Consent Ledger.',
      pushTitle: 'Consent Revoked',
      pushBody: 'Record access consent was revoked.'
    },
    ta: {
      title: 'பதிவு அணுகல் ஒப்புதல் ரத்து',
      message: 'சுகாதாரப் பதிவு அணுகல் ஒப்புதல் ரத்து செய்யப்பட்டுள்ளது.',
      emailSubject: 'MediBridge: பதிவு அணுகல் ஒப்புதல் ரத்து',
      emailBody: 'உங்கள் கணக்கில் பதிவு அணுகல் ஒப்புதல் ரத்து செய்யப்பட்டது.',
      sms: 'MediBridge: பதிவு அணுகல் ஒப்புதல் ரத்து செய்யப்பட்டது.',
      pushTitle: 'ஒப்புதல் ரத்து',
      pushBody: 'பதிவு அணுகல் ஒப்புதல் ரத்து செய்யப்பட்டது.'
    },
    hi: {
      title: 'रिकॉर्ड सहमति वापस ली गई',
      message: 'स्वास्थ्य रिकॉर्ड एक्सेस सहमति रद्द कर दी गई है।',
      emailSubject: 'MediBridge: रिकॉर्ड एक्सेस सहमति रद्द',
      emailBody: 'आपके खाते पर रिकॉर्ड एक्सेस सहमति वापस ले ली गई है।',
      sms: 'MediBridge: रिकॉर्ड सहमति वापस ली गई। पोर्टल देखें।',
      pushTitle: 'सहमति वापस ली गई',
      pushBody: 'रिकॉर्ड एक्सेस सहमति रद्द हुई।'
    }
  },
  LEAVE_STATUS: {
    en: {
      title: 'Schedule Leave Update ({{status}})',
      message: 'Your schedule leave request status is now {{status}}.',
      emailSubject: 'MediBridge: Leave Request Update ({{status}})',
      emailBody: 'Your leave request has been updated to {{status}}. Check the doctor schedule desk.',
      sms: 'MediBridge: Leave status updated to {{status}}. Check schedule desk.',
      pushTitle: 'Leave Status {{status}}',
      pushBody: 'Schedule leave request updated.'
    },
    ta: {
      title: 'விடுப்பு நிலை புதுப்பிப்பு ({{status}})',
      message: 'உங்கள் பணி விடுப்பு கோரிக்கை நிலை இப்போது {{status}} ஆகும்.',
      emailSubject: 'MediBridge: விடுப்பு கோரிக்கை ({{status}})',
      emailBody: 'உங்கள் விடுப்பு கோரிக்கை நிலை {{status}} என புதுப்பிக்கப்பட்டுள்ளது.',
      sms: 'MediBridge: விடுப்பு நிலை {{status}}.',
      pushTitle: 'விடுப்பு நிலை {{status}}',
      pushBody: 'விடுப்பு கோரிக்கை புதுப்பிக்கப்பட்டது.'
    },
    hi: {
      title: 'अवकाश स्थिति अपडेट ({{status}})',
      message: 'आपके अवकाश अनुरोध की स्थिति अब {{status}} है।',
      emailSubject: 'MediBridge: अवकाश अनुरोध अपडेट ({{status}})',
      emailBody: 'आपके अवकाश अनुरोध की स्थिति {{status}} कर दी गई है।',
      sms: 'MediBridge: अवकाश स्थिति {{status}} है। पोर्टल देखें।',
      pushTitle: 'अवकाश स्थिति {{status}}',
      pushBody: 'अवकाश अनुरोध अपडेट हुआ।'
    }
  },
  EMERGENCY_ALERT: {
    en: {
      title: 'Emergency Coordination Alert',
      message: 'Active emergency coordination notice from {{hospitalName}}. Check portal dispatch desk immediately.',
      emailSubject: 'MediBridge: Emergency Coordination Alert',
      emailBody: 'An emergency coordination alert is active for {{hospitalName}}. Sign in to the dispatch desk immediately.',
      sms: 'MediBridge ALERT: Dispatch notice for {{hospitalName}}. Open portal now.',
      pushTitle: 'Emergency Dispatch Alert',
      pushBody: 'Urgent notice for {{hospitalName}}.'
    },
    ta: {
      title: 'அவசர ஒருங்கிணைப்பு எச்சரிக்கை',
      message: '{{hospitalName}} தரப்பிலிருந்து அவசர எச்சரிக்கை. உடனடியாக போர்ட்டலைச் சரிபார்க்கவும்.',
      emailSubject: 'MediBridge: அவசர ஒருங்கிணைப்பு எச்சரிக்கை',
      emailBody: '{{hospitalName}} க்கான அவசர ஒருங்கிணைப்பு எச்சரிக்கை செயலில் உள்ளது.',
      sms: 'MediBridge எச்சரிக்கை: {{hospitalName}} அவசர அறிவிப்பு. தளத்தைத் திறக்கவும்.',
      pushTitle: 'அவசர எச்சரிக்கை',
      pushBody: '{{hospitalName}} அவசர அறிவிப்பு.'
    },
    hi: {
      title: 'आपातकालीन समन्वय अलर्ट',
      message: '{{hospitalName}} से सक्रिय आपातकालीन सूचना। तुरंत पोर्टल डिस्पैच डेस्क जांचें।',
      emailSubject: 'MediBridge: आपातकालीन समन्वय अलर्ट',
      emailBody: '{{hospitalName}} के लिए आपातकालीन अलर्ट सक्रिय है। तुरंत पोर्टल में लॉगिन करें।',
      sms: 'MediBridge अलर्ट: {{hospitalName}} के लिए सूचना। पोर्टल खोलें।',
      pushTitle: 'आपातकालीन अलर्ट',
      pushBody: '{{hospitalName}} के लिए जरूरी सूचना।'
    }
  },
  PLATFORM_INCIDENT: {
    en: {
      title: 'Platform Operational Notice ({{status}})',
      message: 'A platform operational notice is active. Check the command center for details.',
      emailSubject: 'MediBridge: Platform Operational Notice',
      emailBody: 'Platform notice status: {{status}}. Sign in to the command center for guidance.',
      sms: 'MediBridge: Operational notice ({{status}}). Check command center.',
      pushTitle: 'Operational Notice',
      pushBody: 'Platform notice status: {{status}}.'
    },
    ta: {
      title: 'தள செயல்பாட்டு அறிவிப்பு ({{status}})',
      message: 'தள செயல்பாட்டு அறிவிப்பு செயலில் உள்ளது. விவரங்களுக்கு கட்டுப்பாட்டு மையத்தைப் பார்க்கவும்.',
      emailSubject: 'MediBridge: தள செயல்பாட்டு அறிவிப்பு',
      emailBody: 'செயல்பாட்டு அறிவிப்பு நிலை: {{status}}.',
      sms: 'MediBridge: செயல்பாட்டு அறிவிப்பு ({{status}}).',
      pushTitle: 'செயல்பாட்டு அறிவிப்பு',
      pushBody: 'நிலை: {{status}}.'
    },
    hi: {
      title: 'प्लेटफ़ॉर्म परिचालन सूचना ({{status}})',
      message: 'प्लेटफ़ॉर्म परिचालन सूचना सक्रिय है। विवरण के लिए कमांड सेंटर देखें।',
      emailSubject: 'MediBridge: प्लेटफ़ॉर्म सूचना',
      emailBody: 'परिचालन सूचना स्थिति: {{status}}।',
      sms: 'MediBridge: परिचालन सूचना ({{status}})।',
      pushTitle: 'परिचालन सूचना',
      pushBody: 'स्थिति: {{status}}।'
    }
  },
  GENERAL: {
    en: {
      title: 'MediBridge Notification',
      message: 'You have an operational update in your MediBridge portal.',
      emailSubject: 'MediBridge Portal Update',
      emailBody: 'There is a new operational update waiting in your MediBridge portal.',
      sms: 'MediBridge: New portal update available. Sign in to view.',
      pushTitle: 'MediBridge Update',
      pushBody: 'New operational update available.'
    },
    ta: {
      title: 'MediBridge அறிவிப்பு',
      message: 'உங்கள் MediBridge போர்ட்டலில் புதிய செயல்பாட்டு புதுப்பிப்பு உள்ளது.',
      emailSubject: 'MediBridge போர்ட்டல் புதுப்பிப்பு',
      emailBody: 'உங்கள் MediBridge போர்ட்டலில் புதிய அறிவிப்பு உள்ளது.',
      sms: 'MediBridge: புதிய அறிவிப்பு உள்ளது. தளத்தில் பார்க்கவும்.',
      pushTitle: 'MediBridge புதுப்பிப்பு',
      pushBody: 'புதிய அறிவிப்பு உள்ளது.'
    },
    hi: {
      title: 'MediBridge सूचना',
      message: 'आपके MediBridge पोर्टल में एक नया परिचालन अपडेट है।',
      emailSubject: 'MediBridge पोर्टल अपडेट',
      emailBody: 'आपके MediBridge पोर्टल में एक नया अपडेट उपलब्ध है।',
      sms: 'MediBridge: पोर्टल पर नया अपडेट है। लॉगिन करें।',
      pushTitle: 'MediBridge अपडेट',
      pushBody: 'नया परिचालन अपडेट उपलब्ध है।'
    }
  }
};

const OUTBOX_EVENT_ALIASES = {
  BOOKING_CONFIRMED: 'APPOINTMENT_NEW',
  BOOKING_CANCELLED: 'APPOINTMENT_CANCELLED',
  DOCTOR_LEAVE_REASSIGNMENT_ALERT: 'REASSIGNMENT_OUTCOME',
  REFERRAL_DISPATCHED: 'REFERRAL_NEW',
  REFERRAL_ACCEPTED: 'REFERRAL_STATUS'
};

function resolveTemplateType(eventType) {
  const mapped = OUTBOX_EVENT_ALIASES[eventType] || eventType || 'GENERAL';
  return TEMPLATES[mapped] ? mapped : 'GENERAL';
}

function renderMultiChannelNotification(eventType, rawParams = {}, recipientLang = 'en') {
  const lang = normalizeLanguage(recipientLang);
  const resolvedType = resolveTemplateType(eventType);
  const sanitizedParams = sanitizeNotificationParams(rawParams);
  const templateSet = TEMPLATES[resolvedType] || TEMPLATES.GENERAL;
  const tpl = templateSet[lang] || templateSet.en;

  const title = interpolate(tpl.title, sanitizedParams);
  const message = interpolate(tpl.message, sanitizedParams);
  const emailSubject = interpolate(tpl.emailSubject, sanitizedParams);
  const emailBody = interpolate(tpl.emailBody, sanitizedParams);
  const smsRaw = interpolate(tpl.sms, sanitizedParams);
  const pushTitle = interpolate(tpl.pushTitle, sanitizedParams);
  const pushBody = interpolate(tpl.pushBody, sanitizedParams);

  return {
    language: lang,
    type: resolvedType,
    sourceEventType: eventType || resolvedType,
    inApp: {
      title,
      message
    },
    email: {
      subject: emailSubject,
      body: emailBody,
      clinicalDetailsIncluded: false
    },
    sms: inspectSmsPayload(smsRaw, lang),
    push: {
      title: pushTitle,
      body: pushBody,
      clinicalDetailsIncluded: false
    },
    sanitizedParams
  };
}

function renderNotification(eventType, rawParams = {}, recipientLang = 'en') {
  const multi = renderMultiChannelNotification(eventType, rawParams, recipientLang);
  return {
    language: multi.language,
    type: multi.type,
    title: multi.inApp.title,
    message: multi.inApp.message,
    sanitizedParams: multi.sanitizedParams
  };
}

function localizeNotification(notificationDoc, viewerLang = 'en') {
  if (!notificationDoc) return notificationDoc;
  const lang = normalizeLanguage(viewerLang);
  const plain = typeof notificationDoc.toObject === 'function'
    ? notificationDoc.toObject()
    : { ...notificationDoc };

  const rawParams = {
    hospitalName: plain.hospitalId?.name || plain.params?.hospitalName,
    ...(plain.params || {})
  };
  const rendered = renderNotification(plain.type || 'GENERAL', rawParams, lang);
  const hasParams = plain.params && Object.keys(plain.params).length > 0;

  return {
    ...plain,
    localizedLanguage: rendered.language,
    localizedTitle: rendered.title,
    localizedMessage: rendered.message,
    title: hasParams || lang !== 'en' ? rendered.title : plain.title || rendered.title,
    message: hasParams || lang !== 'en' ? rendered.message : plain.message || rendered.message
  };
}

function localizeNotificationList(list = [], viewerLang = 'en') {
  return Array.isArray(list)
    ? list.map((item) => localizeNotification(item, viewerLang))
    : [];
}

module.exports = {
  ALLOWED_LANGUAGES,
  BANNED_CLINICAL_KEYS,
  normalizeLanguage,
  sanitizeNotificationParams,
  inspectSmsPayload,
  renderNotification,
  renderMultiChannelNotification,
  localizeNotification,
  localizeNotificationList
};
