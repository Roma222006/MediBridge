# MediBridge High-Risk Translation Review Sheet

**Scope:** Emergency dispatch (`emergency`), legal/DPDP consent notices (`legal`), API/booking/security errors (`errors`), canonical status codes (`status`), and Health Vault consent copy (`vault`).
**Review Policy:** **Draft, pending human review** — All Tamil (`ta`) and Hindi (`hi`) strings were machine-drafted and verified for 100% structural key and placeholder parity. Legal, consent, and disclaimer clauses explicitly require **legal counsel review** (`Needs legal review`).
**Total High-Risk Keys Extracted:** 160

> [!CAUTION]
> Do not certify clinical safety or legal compliance until every row below has a named Reviewer and Review Date signed off.

| Key | English (`en` Reference) | Tamil (`ta`) | Hindi (`hi`) | Status | Medical / Legal Reviewer | Sign-Off Date |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `emergency.title` | Emergency Mode & Trauma Dispatch | அவசர நிலை & அதிர்ச்சி சிகிச்சை அனுப்புதல் | आपातकालीन मोड एवं ट्रॉमा डिस्पैच | Draft, pending human review | | |
| `emergency.subtitle` | Zero-auth critical access: triage routing, nearest trauma centers, and immediate 112 / 108 emergency response | உள்நுழைவற்ற உடனடி அணுகல்: முன்னுரிமை வழிப்படுத்தல், அருகிலுள்ள அதிர்ச்சி சிகிச்சை மையங்கள் மற்றும் உடனடி 112 / 108 அவசர உதவி | बिना लॉगिन त्वरित पहुँच: ट्रायज रूटिंग, निकटतम ट्रॉमा सेंटर और तत्काल 112 / 108 आपातकालीन सहायता | Draft, pending human review | | |
| `emergency.breadcrumbPlatform` | Platform | தளம் | प्लेटफ़ॉर्म | Draft, pending human review | | |
| `emergency.breadcrumbMode` | Emergency Mode | அவசர நிலை | आपातकालीन मोड | Draft, pending human review | | |
| `emergency.bannerEyebrow` | Life-Threatening Medical Emergency | உயிருக்கு ஆபத்தான மருத்துவ அவசர நிலை | जीवन-घातक चिकित्सा आपातकाल | Draft, pending human review | | |
| `emergency.bannerTitle` | Dial 112 / 108 (Toll Free) | 112 / 108 அழைக்கவும் (கட்டணமில்லா) | 112 / 108 डायल करें (टोल-फ़्री) | Draft, pending human review | | |
| `emergency.bannerSubtitle` | Ambulance & Emergency Response Service • Zero server dependency • Instant dispatch | ஆம்புலன்ஸ் & அவசர உதவி சேவை • சர்வர் சார்பற்றது • உடனடி அனுப்புதல் | एम्बुलेंस एवं आपातकालीन प्रतिक्रिया सेवा • शून्य सर्वर निर्भरता • तत्काल डिस्पैच | Draft, pending human review | | |
| `emergency.dialNowBtn` | Tap to Dial 112 Now | 112-ஐ உடனே அழைக்கத் தட்டவும் | अभी 112 डायल करने के लिए टैप करें | Draft, pending human review | | |
| `emergency.offlineAlertTitle` | Offline Emergency Mode Active: | ஆஃப்லைன் அவசர நிலை செயலில் உள்ளது: | ऑफ़लाइन आपातकालीन मोड सक्रिय: | Draft, pending human review | | |
| `emergency.offlineAlertBody` | You are currently disconnected from the network. Displaying local cached emergency facilities. | நீங்கள் தற்போது இணையத் தொடர்பில் இல்லை. உள்ளூரில் சேமிக்கப்பட்ட அவசர மருத்துவ வசதிகள் காட்டப்படுகின்றன. | आप वर्तमान में नेटवर्क से डिस्कनेक्ट हैं। स्थानीय रूप से कैश की गई आपातकालीन सुविधाएँ प्रदर्शित की जा रही हैं। | Draft, pending human review | | |
| `emergency.offlineDisclaimer` | Offline cached data. Confirm directly with casualty upon arrival. | ஆஃப்லைன் சேமிக்கப்பட்ட தரவு. மருத்துவமனைக்குச் சென்றவுடன் அவசரப் பிரிவில் நேரடியாக உறுதிப்படுத்தவும். | ऑफ़लाइन कैश किया गया डेटा। आगमन पर सीधे कैज़ुअल्टी विभाग से पुष्टि करें। | Draft — Needs legal review | | |
| `emergency.centersHeading` | Nearest Trauma & Casualty Centers | அருகிலுள்ள அதிர்ச்சி & அவசர சிகிச்சை மையங்கள் | निकटतम ट्रॉमा एवं कैज़ुअल्टी केंद्र | Draft, pending human review | | |
| `emergency.centersSubheading` | No login, patient profile, or payment required. Immediate public admission. | உள்நுழைவு, நோயாளர் சுயவிவரம் அல்லது கட்டணம் தேவையில்லை. உடனடி பொது அனுமதி. | किसी लॉगिन, रोगी प्रोफ़ाइल या भुगतान की आवश्यकता नहीं। तत्काल सार्वजनिक भर्ती। | Draft, pending human review | | |
| `emergency.selectDistrict` | Select District: | மாவட்டத்தைத் தேர்ந்தெடுக்கவும்: | जिला चुनें: | Draft, pending human review | | |
| `emergency.filterAria` | Filter emergency facilities by district | மாவட்ட வாரியாக அவசர மருத்துவ வசதிகளை வடிகட்டுக | जिले के अनुसार आपातकालीन सुविधाएँ फ़िल्टर करें | Draft, pending human review | | |
| `emergency.districtDefault` | Coimbatore (GPS Default) | கோயம்புத்தூர் (GPS இயல்புநிலை) | कोयंबटूर (GPS डिफ़ॉल्ट) | Draft, pending human review | | |
| `emergency.districtPollachi` | Pollachi / Rural Taluk | பொள்ளாச்சி / ஊரக தாலுகா | पोल्लाची / ग्रामीण तालुका | Draft, pending human review | | |
| `emergency.locating` | Locating nearest trauma centers... | அருகிலுள்ள அதிர்ச்சி சிகிச்சை மையங்கள் கண்டறியப்படுகின்றன... | निकटतम ट्रॉमा सेंटर खोजे जा रहे हैं... | Draft, pending human review | | |
| `emergency.kmAway` | {{distance}} km away | {{distance}} km தொலைவில் | {{distance}} km दूर | Draft, pending human review | | |
| `emergency.callCasualty` | Call Casualty: {{phone}} | அவசரப் பிரிவை அழைக்க: {{phone}} | कैज़ुअल्टी को कॉल करें: {{phone}} | Draft, pending human review | | |
| `emergency.icuReported` | ICU Beds Reported | அறிவிக்கப்பட்ட ICU படுக்கைகள் | रिपोर्ट किए गए ICU बेड | Draft, pending human review | | |
| `emergency.generalReported` | General Beds Reported | அறிவிக்கப்பட்ட பொதுப் படுக்கைகள் | रिपोर्ट किए गए सामान्य बेड | Draft, pending human review | | |
| `emergency.openCount` | {{count}} Open | {{count}} காலி | {{count}} उपलब्ध | Draft, pending human review | | |
| `emergency.reportedCapacityLabel` | Reported Capacity: | அறிவிக்கப்பட்ட கொள்ளளவு: | रिपोर्ट की गई क्षमता: | Draft, pending human review | | |
| `emergency.defaultDisclaimer` | Self-reported by facility. Confirm availability with casualty upon arrival. | மருத்துவமனையால் சுயமாக அறிவிக்கப்பட்டது. வருகையின்போது அவசரப் பிரிவில் இருப்பை உறுதிப்படுத்தவும். | सुविधा द्वारा स्वयं-रिपोर्ट किया गया। आगमन पर कैज़ुअल्टी से उपलब्धता की पुष्टि करें। | Draft — Needs legal review | | |
| `emergency.cachedUpdated` | Cached facility snapshot updated {{ago}} | சேமிக்கப்பட்ட மருத்துவமனை தகவல் {{ago}} புதுப்பிக்கப்பட்டது | सहेजी गई आपातकालीन सूची {{ago}} अपडेट हुई | Draft, pending human review | | |
| `legal.privacyNotice.badge` | Verified Reference | சட்ட ஆய்வு தேவை (Needs legal review) | कानूनी समीक्षा आवश्यक (Needs legal review) | Draft — Needs legal review | | |
| `legal.privacyNotice.title` | DPDP Act 2023 Consent & Privacy Notice | DPDP சட்டம் 2023 ஒப்புதல் மற்றும் தனியுரிமை அறிவிப்பு (வரைவு) | DPDP अधिनियम 2023 सहमति एवं गोपनीयता सूचना (ड्राफ्ट) | Draft — Needs legal review | | |
| `legal.privacyNotice.summary` | Your medical files stay encrypted in your Health Vault. Doctors only access documents with explicit time-bound patient consent. | உங்கள் மருத்துவ ஆவணங்கள் பாதுகாப்பாகச் சேமிக்கப்படுகின்றன. உங்கள் நேர-வரையறுக்கப்பட்ட ஒப்புதலுடன் மட்டுமே மருத்துவர்கள் ஆவணங்களைப் பார்க்க முடியும். | आपके मेडिकल दस्तावेज़ स्वास्थ्य वॉल्ट में सुरक्षित रहते हैं। डॉक्टर केवल आपकी समयबद्ध स्पष्ट सहमति से ही दस्तावेज़ देख सकते हैं। | Draft — Needs legal review | | |
| `legal.privacyNotice.readEnglishLink` | View Authoritative English Text | அங்கீகரிக்கப்பட்ட ஆங்கில உரையைப் படிக்கவும் | अधिकृत अंग्रेज़ी पाठ देखें | Draft — Needs legal review | | |
| `legal.privacyNotice.emergencyDirective` | In life-threatening emergencies, proceed directly to the nearest verified trauma center or call 108 / 112 immediately. | உயிருக்கு ஆபத்தான அவசர நிலைகளில், உடனடியாக அருகிலுள்ள அவசர சிகிச்சை மையத்திற்குச் செல்லவும் அல்லது 108 / 112 எண்ணை அழைக்கவும். | जानलेवा आपात स्थिति में तुरंत नजदीकी ट्रॉमा सेंटर जाएँ या अभी 108 / 112 पर कॉल करें। | Draft — Needs legal review | | |
| `errors.NETWORK_ERROR` | Unable to reach MediBridge servers. Please check your internet connection. | MediBridge சேவையகத்தை அடைய முடியவில்லை. உங்கள் இணைய இணைப்பை சரிபார்க்கவும். | MediBridge सर्वर से संपर्क नहीं हो पा रहा है। कृपया अपना इंटरनेट कनेक्शन जांचें। | Draft, pending human review | | |
| `errors.MISSING_FIELDS` | Please fill in all required fields. | தேவையான அனைத்து புலங்களையும் நிரப்பவும். | कृपया सभी आवश्यक फ़ील्ड भरें। | Draft, pending human review | | |
| `errors.INVALID_CREDENTIALS` | Incorrect email or password. | மின்னஞ்சல் அல்லது கடவுச்சொல் தவறானது. | ईमेल या पासवर्ड गलत है। | Draft, pending human review | | |
| `errors.TOKEN_EXPIRED` | Your session has expired. Please sign in again. | உங்கள் அமர்வு காலாவதியானது. மீண்டும் உள்நுழையவும். | आपका सत्र समाप्त हो गया है। कृपया पुनः साइन इन करें। | Draft, pending human review | | |
| `errors.TOO_MANY_REQUESTS` | Too many requests. Please wait a moment and try again. | அதிகப்படியான கோரிக்கைகள். சிறிது நேரம் கழித்து மீண்டும் முயற்சிக்கவும். | बहुत अधिक अनुरोध। कृपया थोड़ी देर प्रतीक्षा करके पुनः प्रयास करें। | Draft, pending human review | | |
| `errors.DUPLICATE_RESOURCE` | A matching record already exists. | இதே போன்ற பதிவு ஏற்கனவே உள்ளது. | एक समान रिकॉर्ड पहले से मौजूद है। | Draft, pending human review | | |
| `errors.VALIDATION_ERROR` | Validation failed for the submitted data. | சமர்ப்பிக்கப்பட்ட தரவு சரிபார்ப்பில் தோல்வியடைந்தது. | प्रस्तुत डेटा का सत्यापन विफल रहा। | Draft, pending human review | | |
| `errors.INTERNAL_SERVER_ERROR` | Something went wrong. Please try again later. | ஏதோ தவறு நடந்துவிட்டது. சிறிது நேரம் கழித்து மீண்டும் முயற்சிக்கவும். | कुछ गलत हो गया। कृपया कुछ देर बाद पुनः प्रयास करें। | Draft, pending human review | | |
| `errors.ROUTE_NOT_FOUND` | Requested service endpoint was not found. | கோரிய சேவை முகவரி கிடைக்கவில்லை. | अनुरोधित सेवा एंडपॉइंट नहीं मिला। | Draft, pending human review | | |
| `errors.TRANSLATION_UNAVAILABLE` | Live translation is currently unavailable; showing English text. | நேரடி மொழிபெயர்ப்பு தற்போது கிடைக்கவில்லை; ஆங்கில உரை காட்டப்படுகிறது. | लाइव अनुवाद वर्तमान में उपलब्ध नहीं है; अंग्रेज़ी पाठ दिखाया जा रहा है। | Draft, pending human review | | |
| `errors.DUPLICATE_EMAIL` | An account with this email address already exists. Please sign in or use a different email. | இந்த மின்னஞ்சல் முகவரியுடன் ஏற்கனவே ஒரு கணக்கு உள்ளது. உள்நுழையவும் அல்லது வேறு மின்னஞ்சலைப் பயன்படுத்தவும். | इस ईमेल पते के साथ एक खाता पहले से मौजूद है। कृपया साइन इन करें या कोई भिन्न ईमेल उपयोग करें। | Draft, pending human review | | |
| `errors.REGISTRATION_FAILED` | Registration could not be completed. Please verify your details and try again. | பதிவை முடிக்க முடியவில்லை. உங்கள் விவரங்களைச் சரிபார்த்து மீண்டும் முயற்சிக்கவும். | पंजीकरण पूर्ण नहीं किया जा सका। कृपया अपने विवरण सत्यापित करें और पुनः प्रयास करें। | Draft, pending human review | | |
| `errors.OFFLINE_ERROR` | You appear to be offline. Emergency resources remain available. | நீங்கள் ஆஃப்லைனில் உள்ளீர்கள். அவசர உதவி பக்கங்கள் தொடர்ந்து செயல்படும். | आप ऑफ़लाइन प्रतीत होते हैं। आपातकालीन सेवाएँ अभी भी उपलब्ध हैं। | Draft, pending human review | | |
| `errors.SLOT_TAKEN` | This consultation slot has just been booked by another patient. Please select another slot. | இந்த ஆலோசனை நேரம் மற்றொரு நோயாளியால் முன்பதிவு செய்யப்பட்டுவிட்டது. வேறு நேரத்தைத் தேர்ந்தெடுக்கவும். | यह परामर्श स्लॉट अभी किसी अन्य रोगी द्वारा बुक कर लिया गया है। कृपया दूसरा समय चुनें। | Draft, pending human review | | |
| `errors.SLOT_RESERVATION_EXPIRED` | Your slot reservation has expired. Please select a new time slot. | நேர முன்பதிவு காலாவதியானது. புதிய நேரத்தைத் தேர்ந்தெடுக்கவும். | आपका स्लॉट आरक्षण समाप्त हो गया है। कृपया नया समय चुनें। | Draft, pending human review | | |
| `errors.PATIENT_SCHEDULE_CONFLICT` | You already have another confirmed appointment at this time. | இந்த நேரத்தில் உங்களுக்கு ஏற்கனவே மற்றொரு உறுதிசெய்யப்பட்ட சந்திப்பு உள்ளது. | इस समय पर आपकी पहले से ही एक अन्य पुष्ट की गई अपॉइंटमेंट है। | Draft, pending human review | | |
| `errors.TOKEN_INVALID` | Your session token is invalid. Please sign in again. | அமர்வு டோக்கன் செல்லுபடியாகாது. மீண்டும் உள்நுழையவும். | सत्र टोकन अमान्य है। कृपया पुनः साइन इन करें। | Draft, pending human review | | |
| `errors.SESSION_REVOKED` | Your session has been signed out across devices. Please sign in again. | அனைத்து சாதனங்களிலிருந்தும் உங்கள் அமர்வு வெளியேற்றப்பட்டது. மீண்டும் உள்நுழையவும். | सभी उपकरणों से आपका सत्र लॉग आउट कर दिया गया है। कृपया पुनः साइन इन करें। | Draft, pending human review | | |
| `errors.AUTH_REQUIRED` | Authentication is required to continue. | தொடர உள்நுழைவு அவசியம். | जारी रखने के लिए साइन इन आवश्यक है। | Draft, pending human review | | |
| `errors.ACCOUNT_LOCKED` | Account temporarily locked due to repeated failed attempts. Please try again shortly. | தொடர் தவறான முயற்சிகளால் கணக்கு தற்காலிகமாக பூட்டப்பட்டது. சிறிது நேரத்தில் முயற்சிக்கவும். | लगातार गलत प्रयासों के कारण खाता अस्थायी रूप से लॉक है। कृपया कुछ देर बाद प्रयास करें। | Draft, pending human review | | |
| `errors.CONSENT_REQUIRED_OR_REVOKED` | Patient consent is required or has been revoked for this health record. | இந்த மருத்துவ ஆவணத்திற்கு நோயாளியின் ஒப்புதல் தேவை அல்லது திரும்பப் பெறப்பட்டது. | इस स्वास्थ्य रिकॉर्ड के लिए रोगी की सहमति आवश्यक है या वापस ले ली गई है। | Draft — Needs legal review | | |
| `errors.CONSENT_NOT_FOUND` | The requested consent record could not be found. | கோரிய ஒப்புதல் பதிவு கிடைக்கவில்லை. | अनुरोधित सहमति रिकॉर्ड नहीं मिला। | Draft — Needs legal review | | |
| `errors.CONSENT_SCOPE_EXCEEDED` | Requested access exceeds the patient consent scope. | கோரிய அணுகல் நோயாளியின் ஒப்புதல் வரம்பை மீறுகிறது. | अनुरोधित पहुँच रोगी की सहमति सीमा से अधिक है। | Draft — Needs legal review | | |
| `errors.DOCTOR_NOT_VERIFIED` | This doctor profile has not completed medical council verification yet. | இந்த மருத்துவர் மருத்துவ கவுன்சில் சரிபார்ப்பை இன்னும் முடிக்கவில்லை. | इस डॉक्टर की मेडिकल काउंसिल सत्यापन प्रक्रिया अभी पूरी नहीं हुई है। | Draft, pending human review | | |
| `errors.DOCTOR_NOT_FOUND` | Requested doctor record was not found. | கோரிய மருத்துவர் பதிவு கிடைக்கவில்லை. | अनुरोधित डॉक्टर रिकॉर्ड नहीं मिला। | Draft, pending human review | | |
| `errors.HOSPITAL_NOT_FOUND` | Requested hospital record was not found. | கோரிய மருத்துவமனை பதிவு கிடைக்கவில்லை. | अनुरोधित अस्पताल रिकॉर्ड नहीं मिला। | Draft, pending human review | | |
| `errors.PROFILE_NOT_FOUND` | Selected patient profile could not be found. | தேர்ந்தெடுக்கப்பட்ட நோயாளி சுயவிவரம் கிடைக்கவில்லை. | चयनित रोगी प्रोफ़ाइल नहीं मिली। | Draft, pending human review | | |
| `errors.PATIENT_NOT_FOUND` | Patient record was not found. | நோயாளி பதிவு கிடைக்கவில்லை. | रोगी का रिकॉर्ड नहीं मिला। | Draft, pending human review | | |
| `errors.SLOT_NOT_FOUND` | Selected consultation slot was not found. | தேர்ந்தெடுக்கப்பட்ட ஆலோசனை நேரம் கிடைக்கவில்லை. | चयनित परामर्श स्लॉट नहीं मिला। | Draft, pending human review | | |
| `errors.BOOKING_NOT_FOUND` | Booking record was not found. | முன்பதிவு பதிவு கிடைக்கவில்லை. | बुकिंग रिकॉर्ड नहीं मिला। | Draft, pending human review | | |
| `errors.APPOINTMENT_NOT_FOUND` | Appointment could not be found. | சந்திப்பு பதிவு கிடைக்கவில்லை. | अपॉइंटमेंट नहीं मिला। | Draft, pending human review | | |
| `errors.RECORD_NOT_FOUND` | Health record was not found. | மருத்துவ ஆவணம் கிடைக்கவில்லை. | स्वास्थ्य रिकॉर्ड नहीं मिला। | Draft, pending human review | | |
| `errors.RESOURCE_NOT_FOUND` | Requested resource could not be found. | கோரிய தகவல் கிடைக்கவில்லை. | अनुरोधित संसाधन नहीं मिला। | Draft, pending human review | | |
| `errors.NOT_FOUND` | Requested record was not found. | கோரிய பதிவு கிடைக்கவில்லை. | अनुरोधित रिकॉर्ड नहीं मिला। | Draft, pending human review | | |
| `errors.FILE_NOT_FOUND` | Requested document file could not be found. | கோரிய கோப்பு கிடைக்கவில்லை. | अनुरोधित दस्तावेज़ फ़ाइल नहीं मिली। | Draft, pending human review | | |
| `errors.UNAUTHORIZED_BOOKING_ACCESS` | You are not authorized to access or modify this booking. | இந்த முன்பதிவை அணுகவோ மாற்றவோ உங்களுக்கு அனுமதி இல்லை. | आप इस बुकिंग को देखने या बदलने के लिए अधिकृत नहीं हैं। | Draft, pending human review | | |
| `errors.UNAUTHORIZED` | You must be signed in to perform this action. | இந்தச் செயலைச் செய்ய நீங்கள் உள்நுழைந்திருக்க வேண்டும். | यह कार्य करने के लिए साइन इन करना आवश्यक है। | Draft, pending human review | | |
| `errors.FORBIDDEN` | You do not have permission to perform this action. | இந்தச் செயலைச் செய்ய உங்களுக்கு அனுமதி இல்லை. | आपको यह कार्य करने की अनुमति नहीं है। | Draft, pending human review | | |
| `errors.JOIN_UNAUTHORIZED` | You are not authorized to join this teleconsultation room. | இந்த தொலைமருத்துவ அறையில் சேர உங்களுக்கு அனுமதி இல்லை. | आप इस टेलीपरामर्श कक्ष में शामिल होने के लिए अधिकृत नहीं हैं। | Draft, pending human review | | |
| `errors.VAULT_ACCESS_PROHIBITED` | Direct vault access is restricted for your role without active patient consent. | செயலில் உள்ள நோயாளி ஒப்புதல் இல்லாமல் ஆவணப் பெட்டக அணுகல் தடைசெய்யப்பட்டுள்ளது. | सक्रिय रोगी सहमति के बिना आपकी भूमिका के लिए वॉल्ट पहुँच प्रतिबंधित है। | Draft, pending human review | | |
| `errors.TENANT_UNASSIGNED` | Your account is not assigned to a verified hospital facility. | உங்கள் கணக்கு சரிபார்க்கப்பட்ட மருத்துவமனையுடன் இணைக்கப்படவில்லை. | आपका खाता किसी सत्यापित अस्पताल से जुड़ा नहीं है। | Draft, pending human review | | |
| `errors.EMAIL_EXISTS` | An account with this email address already exists. | இந்த மின்னஞ்சல் முகவரியுடன் ஏற்கனவே ஒரு கணக்கு உள்ளது. | इस ईमेल पते से पहले से एक खाता मौजूद है। | Draft, pending human review | | |
| `errors.SUPERADMIN_KEY_INVALID` | Invalid Master Platform Activation Key. | தவறான முதன்மை தளம் செயல்பாட்டு விசை. | अमान्य मास्टर प्लेटफ़ॉर्म सक्रियण कुंजी। | Draft, pending human review | | |
| `errors.USER_NOT_FOUND` | User account was not found or is inactive. | பயனர் கணக்கு கிடைக்கவில்லை அல்லது செயலில் இல்லை. | उपयोगकर्ता खाता नहीं मिला या निष्क्रिय है। | Draft, pending human review | | |
| `errors.USER_INACTIVE` | This account has been deactivated. | இந்தக் கணக்கு செயலிழக்கச் செய்யப்பட்டுள்ளது. | यह खाता निष्क्रिय कर दिया गया है। | Draft, pending human review | | |
| `errors.TOKEN_REQUIRED` | Required security token is missing. | தேவையான பாதுகாப்பு டோக்கன் இல்லை. | आवश्यक सुरक्षा टोकन गायब है। | Draft, pending human review | | |
| `errors.TOKEN_REUSE_DETECTED` | Security alert: refresh token reuse detected. All sessions were revoked. | பாதுகாப்பு எச்சரிக்கை: டோக்கன் மறுபயன்பாடு கண்டறியப்பட்டது. அனைத்து அமர்வுகளும் ரத்து செய்யப்பட்டன. | सुरक्षा चेतावनी: टोकन का पुनः उपयोग पाया गया। सभी सत्र रद्द कर दिए गए। | Draft, pending human review | | |
| `errors.MISSING_SLOT` | Please select an available time slot. | கிடைக்கக்கூடிய நேரத்தைத் தேர்ந்தெடுக்கவும். | कृपया उपलब्ध समय स्लॉट चुनें। | Draft, pending human review | | |
| `errors.MISSING_CHOICE` | Please select a replacement option. | மாற்று விருப்பத்தைத் தேர்ந்தெடுக்கவும். | कृपया प्रतिस्थापन विकल्प चुनें। | Draft, pending human review | | |
| `errors.MISSING_PARAMS` | Required search or query parameters are missing. | தேவையான தேடல் அளவுருக்கள் இல்லை. | आवश्यक खोज पैरामीटर गायब हैं। | Draft, pending human review | | |
| `errors.VALIDATION_FAILED` | One or more submitted fields are invalid. | சமர்ப்பிக்கப்பட்ட ஒன்று அல்லது அதற்கு மேற்பட்ட தகவல்கள் தவறானவை. | प्रस्तुत एक या अधिक फ़ील्ड अमान्य हैं। | Draft, pending human review | | |
| `errors.INVALID_ID_FORMAT` | Invalid record identifier format. | தவறான அடையாள எண் வடிவம். | अमान्य रिकॉर्ड पहचानकर्ता प्रारूप। | Draft, pending human review | | |
| `errors.INVALID_LANGUAGE` | Selected language is not currently enabled. | தேர்ந்தெடுக்கப்பட்ட மொழி தற்போது இயக்கப்படவில்லை. | चयनित भाषा वर्तमान में सक्षम नहीं है। | Draft, pending human review | | |
| `errors.INVALID_CONSULTATION_TYPE` | This appointment is not configured for video teleconsultation. | இந்தச் சந்திப்பு வீடியோ தொலைமருத்துவ ஆலோசனைக்கு அமைக்கப்படவில்லை. | यह अपॉइंटमेंट वीडियो टेलीपरामर्श के लिए निर्धारित नहीं है। | Draft, pending human review | | |
| `errors.INVALID_APPOINTMENT_STATUS` | This action is not permitted for the current appointment status. | தற்போதைய சந்திப்பு நிலையில் இந்தச் செயல் அனுமதிக்கப்படாது. | वर्तमान अपॉइंटमेंट स्थिति में यह कार्रवाई अनुमत नहीं है। | Draft, pending human review | | |
| `errors.INVALID_STATE_TRANSITION` | Requested status update is not valid for the current state. | தற்போதைய நிலையில் கோரிய நிலை மாற்றம் செல்லுபடியாகாது. | वर्तमान स्थिति के लिए अनुरोधित स्थिति परिवर्तन मान्य नहीं है। | Draft, pending human review | | |
| `errors.INVALID_STATE` | Record is not in a valid state for this operation. | இந்தச் செயலுக்கு பதிவு சரியான நிலையில் இல்லை. | इस कार्य के लिए रिकॉर्ड सही स्थिति में नहीं है। | Draft, pending human review | | |
| `errors.NEW_SLOT_UNAVAILABLE` | The selected replacement slot is no longer available. | தேர்ந்தெடுக்கப்பட்ட மாற்று நேரம் இப்போது கிடைக்கவில்லை. | चयनित प्रतिस्थापन स्लॉट अब उपलब्ध नहीं है। | Draft, pending human review | | |
| `errors.NO_REPLACEMENT_SLOT` | No replacement slot is currently available. | தற்போது மாற்று நேரம் எதுவும் கிடைக்கவில்லை. | वर्तमान में कोई प्रतिस्थापन स्लॉट उपलब्ध नहीं है। | Draft, pending human review | | |
| `errors.ALREADY_HANDLED` | This request has already been processed. | இந்தக் கோரிக்கை ஏற்கனவே செயல்படுத்தப்பட்டது. | यह अनुरोध पहले ही संसाधित किया जा चुका है। | Draft, pending human review | | |
| `errors.FILE_REQUIRED` | Please select a file to upload. | பதிவேற்ற கோப்பைத் தேர்ந்தெடுக்கவும். | कृपया अपलोड करने के लिए एक फ़ाइल चुनें। | Draft, pending human review | | |
| `errors.INVALID_DOCUMENT_TYPE` | Unsupported document type selected. | ஆதரிக்கப்படாத ஆவண வகை தேர்ந்தெடுக்கப்பட்டது. | असमर्थित दस्तावेज़ प्रकार चुना गया। | Draft, pending human review | | |
| `errors.INVALID_MIME_TYPE` | Unsupported file format. Upload PDF, JPG, or PNG files only. | ஆதரிக்கப்படாத கோப்பு வடிவம். PDF, JPG அல்லது PNG கோப்புகளை மட்டும் பதிவேற்றவும். | असमर्थित फ़ाइल प्रारूप। केवल PDF, JPG या PNG फ़ाइलें अपलोड करें। | Draft, pending human review | | |
| `errors.INVALID_FILE_SIGNATURE` | File content signature does not match an allowed format. | கோப்பு உள்ளடக்க கையொப்பம் அனுமதிக்கப்பட்ட வடிவத்துடன் பொருந்தவில்லை. | फ़ाइल सामग्री हस्ताक्षर अनुमत प्रारूप से मेल नहीं खाता। | Draft, pending human review | | |
| `errors.DOWNLOAD_LINK_EXPIRED` | This secure download link has expired. Please request a fresh link. | இந்தப் பாதுகாப்பான பதிவிறக்க இணைப்பு காலாவதியானது. புதிய இணைப்பைப் பெறவும். | यह सुरक्षित डाउनलोड लिंक समाप्त हो गया है। कृपया नया लिंक प्राप्त करें। | Draft, pending human review | | |
| `errors.REQUEST_IN_PROGRESS` | A duplicate request is already being processed. Please wait. | இதே கோரிக்கை ஏற்கனவே செயலாக்கத்தில் உள்ளது. காத்திருக்கவும். | एक डुप्लिकेट अनुरोध पहले से प्रक्रियाधीन है। कृपया प्रतीक्षा करें। | Draft, pending human review | | |
| `errors.HTTP_403` | Access denied (HTTP 403). You do not have permission for this action. | அணுகல் மறுக்கப்பட்டது (HTTP 403). இந்தச் செயலுக்கு உங்களுக்கு அனுமதி இல்லை. | प्रवेश अस्वीकृत (HTTP 403)। आपको इस कार्य की अनुमति नहीं है। | Draft, pending human review | | |
| `errors.HTTP_404` | Requested resource could not be found (HTTP 404). | கோரிய தகவல் கிடைக்கவில்லை (HTTP 404). | अनुरोधित संसाधन नहीं मिला (HTTP 404)। | Draft, pending human review | | |
| `errors.HTTP_409` | This record was modified concurrently or conflicts with existing state (HTTP 409). | இந்தப் பதிவு ஒரே நேரத்தில் மாற்றப்பட்டது அல்லது முரண்படுகிறது (HTTP 409). | यह रिकॉर्ड एक साथ संशोधित किया गया या टकराव में है (HTTP 409)। | Draft, pending human review | | |
| `errors.HTTP_422` | Submitted data could not be processed (HTTP 422). Please check your entries. | சமர்ப்பிக்கப்பட்ட தரவைச் செயல்படுத்த முடியவில்லை (HTTP 422). தகவல்களைச் சரிபார்க்கவும். | प्रस्तुत डेटा संसाधित नहीं किया जा सका (HTTP 422)। कृपया प्रविष्टियाँ जांचें। | Draft, pending human review | | |
| `errors.HTTP_429` | Too many requests (HTTP 429). Please wait before trying again. | அதிகப்படியான கோரிக்கைகள் (HTTP 429). சற்று காத்திருந்து மீண்டும் முயற்சிக்கவும். | बहुत अधिक अनुरोध (HTTP 429)। कृपया पुनः प्रयास करने से पहले प्रतीक्षा करें। | Draft, pending human review | | |
| `errors.HTTP_503` | Service temporarily unavailable (HTTP 503). Cached emergency views remain active. | சேவை தற்காலிகமாக கிடைக்கவில்லை (HTTP 503). சேமிக்கப்பட்ட அவசர உதவி தகவல்கள் செயல்படும். | सेवा अस्थायी रूप से अनुपलब्ध है (HTTP 503)। सहेजे गए आपातकालीन पृष्ठ उपलब्ध रहेंगे। | Draft, pending human review | | |
| `status.CONFIRMED` | Confirmed | உறுதி செய்யப்பட்டது | पुष्ट | Draft, pending human review | | |
| `status.ACCEPTED` | Accepted | ஏற்றுக்கொள்ளப்பட்டது | स्वीकृत | Draft, pending human review | | |
| `status.COMPLETED` | Completed | நிறைவடைந்தது | पूर्ण | Draft, pending human review | | |
| `status.AVAILABLE` | Available | கிடைக்கிறது | उपलब्ध | Draft, pending human review | | |
| `status.ACTIVE` | Active | செயலில் உள்ளது | सक्रिय | Draft, pending human review | | |
| `status.CLEAN` | Clean | தூய்மையானது | स्वच्छ | Draft, pending human review | | |
| `status.VERIFIED` | Verified | சரிபார்க்கப்பட்டது | सत्यापित | Draft, pending human review | | |
| `status.REASSIGNMENT_PENDING` | Reassignment Pending | மறுஒதுக்கீடு நிலுவையில் | पुनर्नियुक्ति लंबित | Draft, pending human review | | |
| `status.UNVERIFIED` | Unverified | சரிபார்க்கப்படாதது | असत्यापित | Draft, pending human review | | |
| `status.HOLD` | Hold | நிறுத்திவைப்பு | रोका गया | Draft, pending human review | | |
| `status.UNDER_REVIEW` | Under Review | மதிப்பாய்வில் உள்ளது | समीक्षाधीन | Draft, pending human review | | |
| `status.SENT` | Sent | அனுப்பப்பட்டது | भेजा गया | Draft, pending human review | | |
| `status.RECEIVED` | Received | பெறப்பட்டது | प्राप्त | Draft, pending human review | | |
| `status.PATIENT_NOTIFIED` | Patient Notified | நோயாளருக்குத் தெரிவிக்கப்பட்டது | रोगी को सूचित किया गया | Draft, pending human review | | |
| `status.CHECKED_IN` | Checked In | வருகைப் பதிவு செய்யப்பட்டது | चेक-इन पूर्ण | Draft, pending human review | | |
| `status.IN_CONSULTATION` | In Consultation | ஆலோசனையில் உள்ளது | परामर्श जारी | Draft, pending human review | | |
| `status.CANCELLED` | Cancelled | ரத்து செய்யப்பட்டது | रद्द | Draft, pending human review | | |
| `status.REJECTED` | Rejected | நிராகரிக்கப்பட்டது | अस्वीकृत | Draft, pending human review | | |
| `status.BLOCKED_LEAVE` | Blocked Leave | தடுக்கப்பட்ட விடுப்பு | अवरुद्ध अवकाश | Draft, pending human review | | |
| `status.EXPIRED` | Expired | காலாவதியானது | समय-सीमा समाप्त | Draft, pending human review | | |
| `status.REVOKED` | Revoked | திரும்பப் பெறப்பட்டது | निरस्त | Draft, pending human review | | |
| `status.INFECTED` | Infected | தொற்று ஏற்பட்டது | संक्रमित | Draft, pending human review | | |
| `status.CRITICAL` | Critical | நெருக்கடி நிலை | गंभीर | Draft, pending human review | | |
| `status.STALE_DATA` | Stale data | பழைய தரவு | पुराना डेटा | Draft, pending human review | | |
| `status.NOT_COVERED` | Not covered | காப்பீட்டில் இல்லை | कवर नहीं है | Draft, pending human review | | |
| `status.DEMO_NOT_VERIFIED` | Demo, not verified | செயல்முறை மாதிரி, சரிபார்க்கப்படாதது | डेमो, असत्यापित | Draft, pending human review | | |
| `status.PENDING` | Pending | நிலுவையில் உள்ளது | लंबित | Draft, pending human review | | |
| `status.URGENT` | Urgent | அவசரம் | अत्यावश्यक | Draft, pending human review | | |
| `status.HANDOVER_CONFIRMED` | Handover Confirmed | பொறுப்பு ஒப்படைப்பு உறுதி | हैंडओवर की पुष्टि हुई | Draft, pending human review | | |
| `status.ONLINE` | Online | ஆன்லைன் | ऑनलाइन | Draft, pending human review | | |
| `status.IN_PERSON` | In-Person | நேரில் | प्रत्यक्ष | Draft, pending human review | | |
| `status.IN_PROGRESS` | In Progress | செயல்பாட்டில் உள்ளது | प्रगति में | Draft, pending human review | | |
| `status.appointment.confirmed` | Confirmed | உறுதி செய்யப்பட்டது | पुष्ट | Draft, pending human review | | |
| `status.appointment.pending` | Pending | நிலுவையில் உள்ளது | लंबित | Draft, pending human review | | |
| `status.appointment.completed` | Completed | நிறைவடைந்தது | पूर्ण | Draft, pending human review | | |
| `status.appointment.cancelled` | Cancelled | ரத்து செய்யப்பட்டது | रद्द | Draft, pending human review | | |
| `status.appointment.checkedIn` | Checked In | வருகைப் பதிவு செய்யப்பட்டது | चेक-इन पूर्ण | Draft, pending human review | | |
| `status.appointment.inConsultation` | In Consultation | ஆலோசனையில் உள்ளது | परामर्श जारी | Draft, pending human review | | |
| `status.appointment.reassignmentPending` | Reassignment Pending | மறுஒதுக்கீடு நிலுவையில் | पुनर्नियुक्ति लंबित | Draft, pending human review | | |
| `status.referral.sent` | Sent | அனுப்பப்பட்டது | भेजा गया | Draft, pending human review | | |
| `status.referral.received` | Received | பெறப்பட்டது | प्राप्त | Draft, pending human review | | |
| `status.referral.accepted` | Accepted | ஏற்றுக்கொள்ளப்பட்டது | स्वीकृत | Draft, pending human review | | |
| `status.referral.rejected` | Rejected | நிராகரிக்கப்பட்டது | अस्वीकृत | Draft, pending human review | | |
| `status.referral.urgent` | Urgent | அவசரம் | अत्यावश्यक | Draft, pending human review | | |
| `status.consent.active` | Active | செயலில் உள்ளது | सक्रिय | Draft — Needs legal review | | |
| `status.consent.revoked` | Revoked | திரும்பப் பெறப்பட்டது | निरस्त | Draft — Needs legal review | | |
| `status.consent.expired` | Expired | காலாவதியானது | समय-सीमा समाप्त | Draft — Needs legal review | | |
| `status.OPERATIONAL` | Operational | செயல்பாட்டில் | संचालित | Draft, pending human review | | |
| `status.CALIBRATING` | Calibrating | சீரமைப்பில் | कैलिब्रेशन में | Draft, pending human review | | |
| `status.IN_SURGERY` | In Surgery | அறுவை சிகிச்சையில் | सर्जरी में | Draft, pending human review | | |
| `status.IN_TRANSIT` | In Transit | பயணத்தில் | मार्ग में | Draft, pending human review | | |
| `status.ABUNDANT` | Abundant | போதுமான அளவுக்கு மேல் | प्रचुर | Draft, pending human review | | |
| `status.ADEQUATE` | Adequate | போதுமானது | पर्याप्त | Draft, pending human review | | |
| `status.WAITING_LOUNGE` | Waiting Lounge | காத்திருப்பு அறை | प्रतीक्षा कक्ष | Draft, pending human review | | |
| `vault.uploadRecord` | Upload Record | Upload Record | Upload Record | Draft, pending human review | | |
| `vault.consentGranted` | Granted | Granted | Granted | Draft — Needs legal review | | |
| `vault.consentRevoked` | Revoked | Revoked | Revoked | Draft — Needs legal review | | |
