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
  erode: 'patient.search.districts.Erode',
  madurai: 'patient.search.districts.Madurai',
  nilgiris: 'patient.search.districts.Nilgiris',
  thanjavur: 'patient.search.districts.Thanjavur',
  bengaluru: 'patient.search.districts.Bengaluru',
  bangalore: 'patient.search.districts.Bengaluru',
  mysuru: 'patient.search.districts.Mysuru',
  mangaluru: 'patient.search.districts.Mangaluru',
  kochi: 'patient.search.districts.Kochi',
  ernakulam: 'patient.search.districts.Ernakulam',
  thrissur: 'patient.search.districts.Thrissur',
  kollam: 'patient.search.districts.Kollam',
  kottayam: 'patient.search.districts.Kottayam',
  palakkad: 'patient.search.districts.Palakkad',
  kannur: 'patient.search.districts.Kannur',
  malappuram: 'patient.search.districts.Malappuram',
  thiruvananthapuram: 'patient.search.districts.Thiruvananthapuram',
  kozhikode: 'patient.search.districts.Kozhikode',
  'tamil nadu': 'patient.search.states.Tamil Nadu',
  karnataka: 'patient.search.states.Karnataka',
  kerala: 'patient.search.states.Kerala',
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
  'follow-up': {
    ta: 'தொடர் கண்காணிப்பு',
    hi: 'फ़ॉलो-अप',
    te: 'ఫాలో-అప్',
    kn: 'ಫಾಲೋ-ಅಪ್',
    ml: 'ഫോളോ-അപ്പ്'
  },
  'follow up': {
    ta: 'தொடர் கண்காணிப்பு',
    hi: 'फ़ॉलो-अप',
    te: 'ఫాలో-అప్',
    kn: 'ಫಾಲೋ-ಅಪ್',
    ml: 'ഫോളോ-അപ്പ്'
  },
  'review report': {
    ta: 'அறிக்கை மதிப்பாய்வு',
    hi: 'रिपोर्ट समीक्षा',
    te: 'నివేదిక సమీక్ష',
    kn: 'ವರದಿ ಪರಿಶೀಲನೆ',
    ml: 'റിപ്പോർട്ട് അവലോകനം'
  },
  'follow-up checkup': {
    ta: 'தொடர் பரிசோதனை',
    hi: 'फ़ॉलो-अप जांच',
    te: 'ఫాలో-అప్ పరీక్ష',
    kn: 'ಫಾಲೋ-ಅಪ್ ತಪಾಸಣೆ',
    ml: 'ഫോളോ-അപ്പ് പരിശോധന'
  },
  'new visit': {
    ta: 'புதிய வருகை',
    hi: 'नई विज़िट',
    te: 'కొత్త సందర్శన',
    kn: 'ಹೊಸ ಭೇಟಿ',
    ml: 'പുതിയ സന്ദർശനം'
  },
  routine: { ta: 'வழக்கமான', hi: 'सामान्य', te: 'సాధారణ', kn: 'ಸಾಮಾನ್ಯ', ml: 'സാധാരണ' },
  urgent: { ta: 'அவசரம்', hi: 'अत्यावश्यक', te: 'అత్యవసరం', kn: 'ತುರ್ತು', ml: 'അടിയന്തരം' },
  critical: { ta: 'மிக அவசரம்', hi: 'गंभीर', te: 'క్లిష్టమైన', kn: 'ಗಂಭೀರ', ml: 'അതിഗുരുതരം' },
  high_priority: { ta: 'உயர் முன்னுரிமை', hi: 'उच्च प्राथमिकता', te: 'అత్యధిక ప్రాధాన్యత', kn: 'ಹೆಚ್ಚಿನ ಆದ್ಯತೆ', ml: 'ഉയർന്ന മുൻഗണന' },
  upcoming: { ta: 'வரவிருக்கும்', hi: 'आगामी', te: 'రాబోయే', kn: 'ಮುಂಬರುವ', ml: 'വരാനിരിക്കുന്ന' },
  completed: { ta: 'முடிந்தது', hi: 'पूर्ण', te: 'పూర్తయింది', kn: 'ಪೂರ್ಣಗೊಂಡಿದೆ', ml: 'പൂർത്തിയായി' },
  husband: { ta: 'கணவர்', hi: 'पति', te: 'భర్త', kn: 'ಪತಿ', ml: 'ഭർത്താവ്' },
  wife: { ta: 'மனைவி', hi: 'पत्नी', te: 'భార్య', kn: 'ಪತ್ನಿ', ml: 'ഭാര്യ' },
  brother: { ta: 'சகோதரர்', hi: 'भाई', te: 'సోదరుడు', kn: 'ಸಹೋದರ', ml: 'സഹോദരൻ' },
  sister: { ta: 'சகோதரி', hi: 'बहन', te: 'సోదరి', kn: 'ಸಹೋದರಿ', ml: 'സഹോദരി' }
};

const KNOWN_ENTITIES = {
  'kovai medical center & hospital (kmch)': {
    ta: 'கோவை மருத்துவ மையம் & மருத்துவமனை (கே.எம்.சி.ஹெச்)',
    hi: 'कोवई मेडिकल सेंटर एंड हॉस्पिटल (के.एम.सी.एच)',
    te: 'కోవై మెడికల్ సెంటర్ & హాస్పిటల్ (కె.ఎం.సి.హెచ్)',
    kn: 'ಕೋವೈ ಮೆಡಿಕಲ್ ಸೆಂಟರ್ & ಆಸ್ಪತ್ರೆ (ಕೆ.ಎಂ.ಸಿ.ಎಚ್)',
    ml: 'കോവൈ മെഡിക്കൽ സെന്റർ & ഹോസ്പിറ്റൽ (കെ.എം.സി.എച്ച്)'
  },
  'kovai medical center (kmch)': {
    ta: 'கோவை மருத்துவ மையம் (கே.எம்.சி.ஹெச்)',
    hi: 'कोवई मेडिकल सेंटर (के.एम.सी.एच)',
    te: 'కోవై మెడికల్ సెంటర్ (కె.ఎం.సి.హెచ్)',
    kn: 'ಕೋವೈ ಮೆಡಿಕಲ್ ಸೆಂಟರ್ (ಕೆ.ಎಂ.ಸಿ.ಎಚ್)',
    ml: 'കോവൈ മെഡിക്കൽ സെന്റർ (കെ.എം.സി.എച്ച്)'
  },
  'kmch annex rural outreach (pollachi)': {
    ta: 'கே.எம்.சி.ஹெச் கிராமப்புற இணைப்பு மையம் (பொள்ளாச்சி)',
    hi: 'के.एम.सी.एच ग्रामीण आउटरीच केंद्र (पोल्लाची)',
    te: 'కె.ఎం.సి.హెచ్ గ్రామీణ అనుబంధ కేంద్రం (పొల్లాచ్చి)',
    kn: 'ಕೆ.ಎಂ.ಸಿ.ಎಚ್ ಗ್ರಾಮೀಣ ವಿಸ್ತರಣಾ ಕೇಂದ್ರ (ಪೊಲ್ಲಾಚಿ)',
    ml: 'കെ.എം.സി.എച്ച് ഗ്രാമീണ ഔട്ട്റീച്ച് കേന്ദ്രം (പൊള്ളാച്ചി)'
  },
  'psg institute of medical sciences & research': {
    ta: 'பி.எஸ்.ஜி மருத்துவ அறிவியல் & ஆராய்ச்சி நிறுவனம்',
    hi: 'पी.एस.जी चिकित्सा विज्ञान एवं अनुसंधान संस्थान',
    te: 'పి.ఎస్.జి మెడికల్ సైన్సెస్ & రీసెర్చ్ ఇన్‌స్టిట్యూట్',
    kn: 'ಪಿ.ಎಸ್.ಜಿ ವೈದ್ಯಕೀಯ ವಿಜ್ಞಾನ ಮತ್ತು ಸಂಶೋಧನಾ ಸಂಸ್ಥೆ',
    ml: 'പി.എസ്.ജി ഇൻസ്റ്റിറ്റ്യൂട്ട് ഓഫ് മെഡിക്കൽ സയൻസസ് & റിസർച്ച്'
  },
  'sri ramakrishna hospital': {
    ta: 'ஸ்ரீ ராமகிருஷ்ணா மருத்துவமனை',
    hi: 'श्री रामकृष्ण अस्पताल',
    te: 'శ్రీ రామకృష్ణ ఆసుపత్రి',
    kn: 'ಶ್ರೀ ರಾಮಕೃಷ್ಣ ಆಸ್ಪತ್ರೆ',
    ml: 'ശ്രീ രാമകൃഷ്ണ ആശുപത്രി'
  },
  'kongu district headquarters government hospital (pollachi)': {
    ta: 'கொங்கு மாவட்ட தலைமை அரசு மருத்துவமனை (பொள்ளாச்சி)',
    hi: 'कोंगु जिला मुख्यालय सरकारी अस्पताल (पोल्लाची)',
    te: 'కొంగు జిల్లా ప్రధాన ప్రభుత్వ ఆసుపత్రి (పొల్లాచ్చి)',
    kn: 'ಕೊಂಗು ಜಿಲ್ಲಾ ಮುಖ್ಯ ಸರ್ಕಾರಿ ಆಸ್ಪತ್ರೆ (ಪೊಲ್ಲಾಚಿ)',
    ml: 'കൊങ്കു ജില്ലാ ആസ്ഥാന സർക്കാർ ആശുപത്രി (പൊള്ളാച്ചി)'
  },
  'ganga medical centre & hospital (ram nagar)': {
    ta: 'கங்கா மருத்துவ மையம் & மருத்துவமனை (ராம் நகர்)',
    hi: 'गंगा मेडिकल सेंटर एंड हॉस्पिटल (राम नगर)',
    te: 'గంగా మెడికల్ సెంటర్ & హాస్పిటల్ (రామ్ నగర్)',
    kn: 'ಗಂಗಾ ಮೆಡಿಕಲ್ ಸೆಂಟರ್ & ಆಸ್ಪತ್ರೆ (ರಾಮ್ ನಗರ)',
    ml: 'ഗംഗാ മെഡിക്കൽ സെന്റർ & ഹോസ്പിറ്റൽ (രാം നഗർ)'
  },
  'chennai metro emergency center': {
    ta: 'சென்னை மெட்ரோ அவசர சிகிச்சை மையம்',
    hi: 'चेन्नई मेट्रो इमरजेंसी सेंटर',
    te: 'చెన్నై మెట్రో అత్యవసర కేంద్రం',
    kn: 'ಚೆನ್ನೈ ಮೆಟ್ರೋ ತುರ್ತು ಕೇಂದ್ರ',
    ml: 'ചെന്നൈ മെട്രോ എമർജൻസി സെന്റർ'
  },
  'roma r': { ta: 'ரோமா ஆர்.', hi: 'रोमा आर.', te: 'రోమా ఆర్.', kn: 'ರೋಮಾ ಆರ್.', ml: 'റോമ ആർ.' },
  'ragavi r': { ta: 'ராகவி ஆர்.', hi: 'रागवी आर.', te: 'రాగవి ఆర్.', kn: 'ರಾಗವಿ ಆರ್.', ml: 'രാഗവി ആർ.' },
  'rithika kp': { ta: 'ரித்திகா கே.பி.', hi: 'ऋतिका के.पी.', te: 'రితికా కె.పి.', kn: 'ರಿತಿಕಾ ಕೆ.ಪಿ.', ml: 'രിതിക കെ.പി.' },
  'dr. sundar m': { ta: 'டாக்டர் சுந்தர் எம்.', hi: 'डॉ. सुंदर एम.', te: 'డా. సుందర్ ఎం.', kn: 'ಡಾ. ಸುಂದರ್ ಎಂ.', ml: 'ഡോ. സുന്ദർ എം.' },
  'dr sundar m': { ta: 'டாக்டர் சுந்தர் எம்.', hi: 'डॉ. सुंदर एम.', te: 'డా. సుందర్ ఎం.', kn: 'ಡಾ. ಸುಂದರ್ ಎಂ.', ml: 'ഡോ. സുന്ദർ എം.' },
  'dr. k. sundaram': { ta: 'டாக்டர் கே. சுந்தரம்', hi: 'डॉ. के. सुंदराम', te: 'డా. కె. సుందరం', kn: 'ಡಾ. ಕೆ. ಸುಂದರಂ', ml: 'ഡോ. കെ. സുന്ദരം' },
  'dr. m. revathi': { ta: 'டாக்டர் எம். ரேவதி', hi: 'डॉ. एम. रेवती', te: 'డా. ఎం. రేవతి', kn: 'ಡಾ. ಎಂ. ರೇವತಿ', ml: 'ഡോ. എം. രേവതി' },
  'dr. prakash r': { ta: 'டாக்டர் பிரகாஷ் ஆர்.', hi: 'डॉ. प्रकाश आर.', te: 'డా. ప్రకాష్ ఆర్.', kn: 'ಡಾ. ಪ್ರಕಾಶ್ ಆರ್.', ml: 'ഡോ. പ്രകാശ് ആർ.' },
  'dr. arumugam': { ta: 'டாக்டர் ஆறுமுகம்', hi: 'डॉ. अरुमुगम', te: 'డా. ఆరుముగం', kn: 'ಡಾ. ಆರುಮುಗಂ', ml: 'ഡോ. ആറുമുഖം' },
  'dr. a. arumugam': { ta: 'டாக்டர் ஏ. ஆறுமுகம்', hi: 'डॉ. ए. अरुमुगम', te: 'డా. ఎ. ఆరుముగం', kn: 'ಡಾ. ಎ. ಆರುಮುಗಂ', ml: 'ഡോ. എ. ആറുമുഖം' },
  'dr. lavanya s': { ta: 'டாக்டர் லாவண்யா எஸ்.', hi: 'डॉ. लावण्या एस.', te: 'డా. లావణ్య ఎస్.', kn: 'ಡಾ. ಲಾವಣ್ಯ ಎಸ್.', ml: 'ഡോ. ലാവണ്യ എസ്.' },
  'dr. priya dharshini': { ta: 'டாக்டர் பிரியா தர்ஷினி', hi: 'डॉ. प्रिया दर्शिनी', te: 'డా. ప్రియా దర్శిని', kn: 'ಡಾ. ಪ್ರಿಯಾ ದರ್ಶಿನಿ', ml: 'ഡോ. പ്രിയ ദർശിനി' },
  'anitha k': { ta: 'அனிதா கே.', hi: 'अनिता के.', te: 'అనిత కె.', kn: 'ಅನಿತಾ ಕೆ.', ml: 'അനിത കെ.' },
  'karthik s': { ta: 'கார்த்திக் எஸ்.', hi: 'कार्तिक एस.', te: 'కార్తీక్ ఎస్.', kn: 'ಕಾರ್ತಿಕ್ ಎಸ್.', ml: 'കാർത്തിക് എസ്.' },
  'priya r': { ta: 'பிரியா ஆர்.', hi: 'प्रिया आर.', te: 'ప్రియా ఆర్.', kn: 'ಪ್ರಿಯಾ ಆರ್.', ml: 'പ്രിയ ആർ.' },
  'arun k': { ta: 'அருண் கே.', hi: 'अरुण के.', te: 'అరుణ్ కె.', kn: 'ಅರುಣ್ ಕೆ.', ml: 'അരുൺ കെ.' },
  'deepa n': { ta: 'தீபா என்.', hi: 'दीपा एन.', te: 'దీపా ఎన్.', kn: 'ದೀಪಾ ಎನ್.', ml: 'ദീപ എൻ.' },
  'rajesh k': { ta: 'ராஜேஷ் கே.', hi: 'राजेश के.', te: 'రాజేష్ కె.', kn: 'ರಾಜೇಶ್ ಕೆ.', ml: 'രാജേഷ് കെ.' },
  'rajesh v': { ta: 'ராஜேஷ் வி.', hi: 'राजेश वी.', te: 'రాజేష్ వి.', kn: 'ರಾಜೇಶ್ ವಿ.', ml: 'രാജേഷ് വി.' },
  'suresh k': { ta: 'சுரேஷ் கே.', hi: 'सुरेश के.', te: 'సురేష్ కె.', kn: 'ಸುರೇಶ್ ಕೆ.', ml: 'സുരേഷ് കെ.' },
  'meena m': { ta: 'மீனா எம்.', hi: 'मीना एम.', te: 'మీనా ఎం.', kn: 'ಮೀನಾ ಎಂ.', ml: 'മീന എം.' },
  balasubramanian: { ta: 'பாலசுப்ரமணியன்', hi: 'बालसुब्रमण्यन', te: 'బాలసుబ్రమణ్యన్', kn: 'ಬಾಲಸುಬ್ರಮಣ್ಯನ್', ml: 'ബാലസുബ്രഹ്മണ്യൻ' }
};

const ENTITY_WORD_MAP = {
  dr: { ta: 'டாக்டர்', hi: 'डॉ.', te: 'డా.', kn: 'ಡಾ.', ml: 'ഡോ.' },
  mr: { ta: 'திரு.', hi: 'श्री', te: 'శ్రీ', kn: 'ಶ್ರೀ', ml: 'ശ്രീ' },
  mrs: { ta: 'திருமதி', hi: 'श्रीमती', te: 'శ్రీమతి', kn: 'ಶ್ರೀಮತಿ', ml: 'ശ്രീമതി' },
  ms: { ta: 'செல்வி', hi: 'सुश्री', te: 'కుమారి', kn: 'ಕುಮಾರಿ', ml: 'കുമാരി' },
  hospital: { ta: 'மருத்துவமனை', hi: 'अस्पताल', te: 'ఆసుపత్రి', kn: 'ಆಸ್ಪತ್ರೆ', ml: 'ആശുപത്രി' },
  hospitals: { ta: 'மருத்துவமனைகள்', hi: 'अस्पताल', te: 'ఆసుపత్రులు', kn: 'ಆಸ್ಪತ್ರೆಗಳು', ml: 'ആശുപത്രികൾ' },
  medical: { ta: 'மருத்துவ', hi: 'मेडिकल', te: 'మెడికల్', kn: 'ಮೆಡಿಕಲ್', ml: 'മെഡിക്കൽ' },
  center: { ta: 'மையம்', hi: 'सेंटर', te: 'సెంటర్', kn: 'ಸೆಂಟರ್', ml: 'സെന്റർ' },
  centre: { ta: 'மையம்', hi: 'सेंटर', te: 'సెంటర్', kn: 'ಸೆಂಟರ್', ml: 'സെന്റർ' },
  clinic: { ta: 'மருத்துவக் கூடம்', hi: 'क्लिनिक', te: 'క్లినిక్', kn: 'ಕ್ಲಿನಿಕ್', ml: 'ക്ലിനിക്ക്' },
  institute: { ta: 'நிறுவனம்', hi: 'संस्थान', te: 'ఇన్‌స్టిట్యూట్', kn: 'ಸಂಸ್ಥೆ', ml: 'ഇൻസ്റ്റിറ്റ്യൂട്ട്' },
  sciences: { ta: 'அறிவியல்', hi: 'विज्ञान', te: 'సైన్సెస్', kn: 'ವಿಜ್ಞಾನ', ml: 'സയൻസസ്' },
  research: { ta: 'ஆராய்ச்சி', hi: 'अनुसंधान', te: 'పరిశోధన', kn: 'ಸಂಶೋಧನೆ', ml: 'റിസർച്ച്' },
  government: { ta: 'அரசு', hi: 'सरकारी', te: 'ప్రభుత్వ', kn: 'ಸರ್ಕಾರಿ', ml: 'സർക്കാർ' },
  district: { ta: 'மாவட்ட', hi: 'जिला', te: 'జిల్లా', kn: 'ಜಿಲ್ಲಾ', ml: 'ജില്ലാ' },
  headquarters: { ta: 'தலைமை', hi: 'मुख्यालय', te: 'ప్రధాన', kn: 'ಮುಖ್ಯ', ml: 'ആസ്ഥാന' },
  annex: { ta: 'இணைப்பு', hi: 'एनेक्स', te: 'అనుబంధ', kn: 'ಅನುಬಂಧ', ml: 'അനക്സ്' },
  rural: { ta: 'கிராமப்புற', hi: 'ग्रामीण', te: 'గ్రామీణ', kn: 'ಗ್ರಾಮೀಣ', ml: 'ഗ്രാമീണ' },
  outreach: { ta: 'சேவை மையம்', hi: 'आउटरीच', te: 'అవుట్‌రీచ్', kn: 'ವಿಸ್ತರಣಾ', ml: 'ഔട്ട്റീച്ച്' },
  college: { ta: 'கல்லூரி', hi: 'कॉलेज', te: 'కళాశాల', kn: 'ಕಾಲೇಜು', ml: 'കോളേജ്' },
  memorial: { ta: 'நினைவு', hi: 'मेमोरियल', te: 'స్మారక', kn: 'ಸ್ಮಾರಕ', ml: 'സ്മാരക' },
  foundation: { ta: 'அறக்கட்டளை', hi: 'फाउंडेशन', te: 'ఫౌండేషన్', kn: 'ಫೌಂಡೇಶನ್', ml: 'ഫൗണ്ടേഷൻ' },
  trust: { ta: 'அறக்கட்டளை', hi: 'ट्रस्ट', te: 'ట్రస్ట్', kn: 'ಟ್ರಸ್ಟ್', ml: 'ട്രസ്റ്റ്' },
  care: { ta: 'பராமரிப்பு', hi: 'केयर', te: 'కేర్', kn: 'ಕೇರ್', ml: 'കെയർ' },
  specialty: { ta: 'சிறப்பு', hi: 'स्पेशियलिटी', te: 'స్పెషాలిటీ', kn: 'ಸ್ಪೆಷಾಲಿಟಿ', ml: 'സ്പെഷ്യാലിറ്റി' },
  health: { ta: 'சுகாதார', hi: 'स्वास्थ्य', te: 'ఆరోగ్య', kn: 'ಆರೋಗ್ಯ', ml: 'ആരോഗ്യ' },
  city: { ta: 'நகர', hi: 'सिटी', te: 'సిటీ', kn: 'ಸಿಟಿ', ml: 'സിറ്റി' },
  state: { ta: 'மாநில', hi: 'राज्य', te: 'రాష్ట్ర', kn: 'ರಾಜ್ಯ', ml: 'സംസ്ഥാന' },
  metro: { ta: 'மெட்ரோ', hi: 'मेट्रो', te: 'మెట్రో', kn: 'ಮೆಟ್ರೋ', ml: 'മെട്രോ' },
  and: { ta: 'மற்றும்', hi: 'एवं', te: 'మరియు', kn: 'ಮತ್ತು', ml: 'മറ്റും' },
  of: { ta: '', hi: '', te: '', kn: '', ml: '' },
  kmch: { ta: 'கே.எம்.சி.ஹெச்', hi: 'के.एम.सी.एच', te: 'కె.ఎం.సి.హెచ్', kn: 'ಕೆ.ಎಂ.ಸಿ.ಎಚ್', ml: 'കെ.എം.സി.എച്ച്' },
  psg: { ta: 'பி.எஸ்.ஜி', hi: 'पी.एस.जी', te: 'పి.ఎస్.జి', kn: 'ಪಿ.ಎಸ್.ಜಿ', ml: 'പി.എസ്.ജി' },
  aiims: { ta: 'எய்ம்ஸ்', hi: 'एम्स', te: 'ఎయిమ్స్', kn: 'ಏಮ್ಸ್', ml: 'എയിംസ്' },
  kp: { ta: 'கே.பி.', hi: 'के.पी.', te: 'కె.పి.', kn: 'ಕೆ.ಪಿ.', ml: 'കെ.പി.' },
  ram: { ta: 'ராம்', hi: 'राम', te: 'రామ్', kn: 'ರಾಮ್', ml: 'രാം' },
  nagar: { ta: 'நகர்', hi: 'नगर', te: 'నగర్', kn: 'ನಗರ', ml: 'നഗർ' },
  sri: { ta: 'ஸ்ரீ', hi: 'श्री', te: 'శ్రీ', kn: 'ಶ್ರೀ', ml: 'ശ്രീ' },
  ramakrishna: { ta: 'ராமகிருஷ்ணா', hi: 'रामकृष्ण', te: 'రామకృష్ణ', kn: 'ರಾಮಕೃಷ್ಣ', ml: 'രാമകൃഷ്ണ' },
  kovai: { ta: 'கோவை', hi: 'कोवई', te: 'కోవై', kn: 'ಕೋವೈ', ml: 'കോവൈ' },
  kongu: { ta: 'கொங்கு', hi: 'कोंगु', te: 'కొంగు', kn: 'ಕೊಂಗು', ml: 'കൊങ്കു' },
  ganga: { ta: 'கங்கா', hi: 'गंगा', te: 'గంగా', kn: 'ಗಂಗಾ', ml: 'ഗംഗാ' },
  self: { ta: 'தானே', hi: 'स्वयं', te: 'స్వీయ', kn: 'ಸ್ವಯಂ', ml: 'സ്വയം' },
  father: { ta: 'தந்தை', hi: 'पिता', te: 'తండ్రి', kn: 'ತಂದೆ', ml: 'അച്ഛൻ' },
  mother: { ta: 'தாய்', hi: 'माता', te: 'తల్లి', kn: 'ತಾಯಿ', ml: 'അമ്മ' },
  daughter: { ta: 'மகள்', hi: 'पुत्री', te: 'కుమార్తె', kn: 'ಮಗಳು', ml: 'മകൾ' },
  son: { ta: 'மகன்', hi: 'पुत्र', te: 'కొడుకు', kn: 'ಮಗ', ml: 'മകൻ' },
  spouse: { ta: 'துணைவர்', hi: 'जीवनसाथी', te: 'జీవిత భాగస్వామి', kn: 'ಸಂಗಾತಿ', ml: 'പങ്കാളി' },
  patient: { ta: 'நோயாளர்', hi: 'रोगी', te: 'రోగి', kn: 'ರೋಗಿ', ml: 'രോഗി' }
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
  },
  te: {
    a: 'ఎ.', b: 'బి.', c: 'సి.', d: 'డి.', e: 'ఇ.', f: 'ఎఫ్.', g: 'జి.', h: 'హెచ్.',
    i: 'ఐ.', j: 'జె.', k: 'కె.', l: 'ఎల్.', m: 'ఎం.', n: 'ఎన్.', o: 'ఓ.', p: 'పి.',
    q: 'క్యూ.', r: 'ఆర్.', s: 'ఎస్.', t: 'టి.', u: 'యు.', v: 'వి.', w: 'డబ్ల్యూ.',
    x: 'ఎక్స్.', y: 'వై.', z: 'జెడ్.'
  },
  kn: {
    a: 'ಎ.', b: 'ಬಿ.', c: 'ಸಿ.', d: 'ಡಿ.', e: 'ಇ.', f: 'ಎಫ್.', g: 'ಜಿ.', h: 'ಎಚ್.',
    i: 'ಐ.', j: 'ಜೆ.', k: 'ಕೆ.', l: 'ಎಲ್.', m: 'ಎಂ.', n: 'ಎನ್.', o: 'ಓ.', p: 'ಪಿ.',
    q: 'ಕ್ಯೂ.', r: 'ಆರ್.', s: 'ಎಸ್.', t: 'ಟಿ.', u: 'ಯು.', v: 'ವಿ.', w: 'ಡಬ್ಲ್ಯೂ.',
    x: 'ಎಕ್ಸ್.', y: 'ವೈ.', z: 'ಝೆಡ್.'
  },
  ml: {
    a: 'എ.', b: 'ബി.', c: 'സി.', d: 'ഡി.', e: 'ഇ.', f: 'എഫ്.', g: 'ജി.', h: 'എച്ച്.',
    i: 'ഐ.', j: 'ജെ.', k: 'കെ.', l: 'എൽ.', m: 'എം.', n: 'എൻ.', o: 'ഒ.', p: 'പി.',
    q: 'ക്യു.', r: 'ആർ.', s: 'എസ്.', t: 'ടി.', u: 'യു.', v: 'വി.', w: 'ഡബ്ല്യു.',
    x: 'എക്സ്.', y: 'വൈ.', z: 'ഇസഡ്.'
  }
};

const INDIC_SCRIPT_TABLES = {
  ta: {
    virama: '்',
    trailingVirama: true,
    indep: { aa: 'ஆ', a: 'அ', ee: 'ஈ', ii: 'ஈ', i: 'இ', oo: 'ஊ', uu: 'ஊ', u: 'உ', ai: 'ஐ', au: 'ஔ', ou: 'ஔ', e: 'எ', o: 'ஒ' },
    matra: { aa: 'ா', a: '', ee: 'ீ', ii: 'ீ', i: 'ி', oo: 'ூ', uu: 'ூ', u: 'ு', ai: 'ை', au: 'ௌ', ou: 'ௌ', e: 'ெ', o: 'ொ' },
    cons: [
      ['sh', 'ஷ'], ['ch', 'ச'], ['th', 'த'], ['dh', 'த'], ['bh', 'ப'], ['ph', 'ப'],
      ['kh', 'க'], ['gh', 'க'], ['ng', 'ங'], ['ny', 'ஞ'], ['zh', 'ழ'], ['tr', 'த்ர'],
      ['k', 'க'], ['c', 'க'], ['g', 'க'], ['j', 'ஜ'], ['t', 'ட'], ['d', 'ட'],
      ['n', 'ந'], ['p', 'ப'], ['b', 'ப'], ['f', 'ஃப'], ['m', 'ம'], ['y', 'ய'],
      ['r', 'ர'], ['l', 'ல'], ['v', 'வ'], ['w', 'வ'], ['s', 'ச'], ['h', 'ஹ'],
      ['z', 'ஸ'], ['q', 'க'], ['x', 'க்ஸ']
    ]
  },
  hi: {
    virama: '्',
    trailingVirama: false,
    indep: { aa: 'आ', a: 'अ', ee: 'ई', ii: 'ई', i: 'इ', oo: 'ऊ', uu: 'ऊ', u: 'उ', ai: 'ऐ', au: 'औ', ou: 'औ', e: 'ए', o: 'ओ' },
    matra: { aa: 'ा', a: '', ee: 'ी', ii: 'ी', i: 'ि', oo: 'ू', uu: 'ू', u: 'ु', ai: 'ै', au: 'ौ', ou: 'ौ', e: 'े', o: 'ो' },
    cons: [
      ['sh', 'श'], ['ch', 'च'], ['th', 'थ'], ['dh', 'ध'], ['bh', 'भ'], ['ph', 'फ'],
      ['kh', 'ख'], ['gh', 'घ'], ['ng', 'ंग'], ['ny', 'न्य'], ['zh', 'झ'], ['tr', 'त्र'],
      ['k', 'क'], ['c', 'क'], ['g', 'ग'], ['j', 'ज'], ['t', 'त'], ['d', 'द'],
      ['n', 'न'], ['p', 'प'], ['b', 'ब'], ['f', 'फ'], ['m', 'म'], ['y', 'य'],
      ['r', 'र'], ['l', 'ल'], ['v', 'व'], ['w', 'व'], ['s', 'स'], ['h', 'ह'],
      ['z', 'ज़'], ['q', 'क'], ['x', 'क्स']
    ]
  },
  te: {
    virama: '్',
    trailingVirama: false,
    indep: { aa: 'ఆ', a: 'అ', ee: 'ఈ', ii: 'ఈ', i: 'ఇ', oo: 'ఊ', uu: 'ఊ', u: 'ఉ', ai: 'ఐ', au: 'ఔ', ou: 'ఔ', e: 'ఎ', o: 'ఒ' },
    matra: { aa: 'ా', a: '', ee: 'ీ', ii: 'ీ', i: 'ి', oo: 'ూ', uu: 'ూ', u: 'ు', ai: 'ై', au: 'ౌ', ou: 'ౌ', e: 'ె', o: 'ొ' },
    cons: [
      ['sh', 'శ'], ['ch', 'చ'], ['th', 'థ'], ['dh', 'ధ'], ['bh', 'భ'], ['ph', 'ఫ'],
      ['kh', 'ఖ'], ['gh', 'ఘ'], ['ng', 'ంగ'], ['ny', 'న్య'], ['zh', 'ఝ'], ['tr', 'త్ర'],
      ['k', 'క'], ['c', 'క'], ['g', 'గ'], ['j', 'జ'], ['t', 'త'], ['d', 'ద'],
      ['n', 'న'], ['p', 'ప'], ['b', 'బ'], ['f', 'ఫ'], ['m', 'మ'], ['y', 'య'],
      ['r', 'ర'], ['l', 'ల'], ['v', 'వ'], ['w', 'వ'], ['s', 'స'], ['h', 'హ'],
      ['z', 'జ'], ['q', 'క'], ['x', 'క్స్']
    ]
  },
  kn: {
    virama: '್',
    trailingVirama: false,
    indep: { aa: 'ಆ', a: 'ಅ', ee: 'ಈ', ii: 'ಈ', i: 'ಇ', oo: 'ಊ', uu: 'ಊ', u: 'ಉ', ai: 'ಐ', au: 'ಔ', ou: 'ಔ', e: 'ಎ', o: 'ಒ' },
    matra: { aa: 'ಾ', a: '', ee: 'ೀ', ii: 'ೀ', i: 'ಿ', oo: 'ೂ', uu: 'ೂ', u: 'ು', ai: 'ೈ', au: 'ೌ', ou: 'ೌ', e: 'ೆ', o: 'ೊ' },
    cons: [
      ['sh', 'ಶ'], ['ch', 'ಚ'], ['th', 'ಥ'], ['dh', 'ಧ'], ['bh', 'ಭ'], ['ph', 'ಫ'],
      ['kh', 'ಖ'], ['gh', 'ಘ'], ['ng', 'ಂಗ'], ['ny', 'ನ್ಯ'], ['zh', 'ಝ'], ['tr', 'ತ್ರ'],
      ['k', 'ಕ'], ['c', 'ಕ'], ['g', 'ಗ'], ['j', 'ಜ'], ['t', 'ತ'], ['d', 'ದ'],
      ['n', 'ನ'], ['p', 'ಪ'], ['b', 'ಬ'], ['f', 'ಫ'], ['m', 'ಮ'], ['y', 'ಯ'],
      ['r', 'ರ'], ['l', 'ಲ'], ['v', 'ವ'], ['w', 'ವ'], ['s', 'ಸ'], ['h', 'ಹ'],
      ['z', 'ಜ'], ['q', 'ಕ'], ['x', 'ಕ್ಸ್']
    ]
  },
  ml: {
    virama: '്',
    trailingVirama: true,
    indep: { aa: 'ആ', a: 'അ', ee: 'ഈ', ii: 'ഈ', i: 'ഇ', oo: 'ഊ', uu: 'ഊ', u: 'ഉ', ai: 'ഐ', au: 'ഔ', ou: 'ഔ', e: 'എ', o: 'ഒ' },
    matra: { aa: 'ാ', a: '', ee: 'ീ', ii: 'ീ', i: 'ി', oo: 'ൂ', uu: 'ൂ', u: 'ു', ai: 'ൈ', au: 'ൗ', ou: 'ൗ', e: 'െ', o: 'ൊ' },
    cons: [
      ['sh', 'ശ'], ['ch', 'ച'], ['th', 'ത'], ['dh', 'ധ'], ['bh', 'ഭ'], ['ph', 'ഫ'],
      ['kh', 'ഖ'], ['gh', 'ഘ'], ['ng', 'ങ്ങ'], ['ny', 'ഞ്ഞ'], ['zh', 'ഴ'], ['tr', 'ത്ര'],
      ['k', 'ക'], ['c', 'ക'], ['g', 'ഗ'], ['j', 'ജ'], ['t', 'ട'], ['d', 'ഡ'],
      ['n', 'ന'], ['p', 'പ'], ['b', 'ബ'], ['f', 'ഫ'], ['m', 'മ'], ['y', 'യ'],
      ['r', 'ര'], ['l', 'ല'], ['v', 'വ'], ['w', 'വ'], ['s', 'സ'], ['h', 'ഹ'],
      ['z', 'സ'], ['q', 'ക'], ['x', 'ക്സ്']
    ]
  }
};

function matchTable(str, index, keys) {
  for (const k of keys) {
    if (str.startsWith(k, index)) return k;
  }
  return null;
}

function transliterateWordToIndic(word, targetLang) {
  if (!word || !/[a-zA-Z]/.test(word)) return word;
  if (/@/.test(word) || (/^[A-Z0-9_-]{3,}$/.test(word) && /\d/.test(word))) {
    return word;
  }

  const lower = word.toLowerCase();
  if (lower.length === 1 && LETTER_NAMES[targetLang]?.[lower]) {
    return LETTER_NAMES[targetLang][lower];
  }

  const tbl = INDIC_SCRIPT_TABLES[targetLang];
  if (!tbl) return word;
  const vowelKeys = Object.keys(tbl.indep).sort((a, b) => b.length - a.length);

  let out = '';
  let idx = 0;
  let prevCons = false;

  while (idx < lower.length) {
    const ch = lower[idx];
    if (!/[a-z]/.test(ch)) {
      if (prevCons) {
        out += tbl.virama;
        prevCons = false;
      }
      out += word[idx];
      idx += 1;
      continue;
    }

    const vKey = matchTable(lower, idx, vowelKeys);
    if (vKey) {
      if (prevCons) {
        out += tbl.matra[vKey];
        prevCons = false;
      } else {
        out += tbl.indep[vKey];
      }
      idx += vKey.length;
      continue;
    }

    let matchedCons = null;
    for (const [pat, glyph] of tbl.cons) {
      if (lower.startsWith(pat, idx)) {
        matchedCons = [pat, glyph];
        break;
      }
    }

    if (matchedCons) {
      if (prevCons) {
        out += tbl.virama;
      }
      out += matchedCons[1];
      prevCons = true;
      idx += matchedCons[0].length;
    } else {
      if (prevCons) {
        out += tbl.virama;
        prevCons = false;
      }
      out += word[idx];
      idx += 1;
    }
  }

  if (prevCons && tbl.trailingVirama) {
    out += tbl.virama;
  }

  return out;
}

/**
 * Localizes any hospital name, doctor name, patient name, or facility label
 * into Tamil ('ta'), Hindi ('hi'), Telugu ('te'), Kannada ('kn'), or Malayalam ('ml')
 * using deterministic curated maps and an offline phonetic transliterator.
 */
export function localizeDisplayName(raw, lngOverride) {
  if (!raw || typeof raw !== 'string') return raw || '';
  const trimmed = raw.trim();
  if (!trimmed) return raw;

  const activeLang = (lngOverride || i18n.resolvedLanguage || i18n.language || 'en').split('-')[0].toLowerCase();
  if (!INDIC_SCRIPT_TABLES[activeLang]) {
    return raw;
  }

  // Already contains Tamil, Devanagari, Telugu, Kannada, or Malayalam characters
  if (/[\u0900-\u097F\u0B80-\u0BFF\u0C00-\u0C7F\u0C80-\u0CFF\u0D00-\u0D7F]/.test(trimmed)) {
    return raw;
  }

  const lowerExact = trimmed.toLowerCase().replace(/\s+/g, ' ');
  if (KNOWN_ENTITIES[lowerExact]?.[activeLang]) {
    return KNOWN_ENTITIES[lowerExact][activeLang];
  }

  const tokens = trimmed.split(/(\s+|[(),&/.-])/);
  const localizedTokens = [];

  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i];
    if (!tok) continue;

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

  if (INDIC_SCRIPT_TABLES[activeLang] && KNOWN_TERMS_FALLBACK[lower]?.[activeLang]) {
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
