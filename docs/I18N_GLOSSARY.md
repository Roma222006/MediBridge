# MediBridge Healthcare i18n Glossary

**Status:** Draft, pending human review (requires native clinical reviewer sign-off before production staff certification).  
**Reference Locale:** English (`en`)  
**Active Target Tier-1 Locales:** Tamil (`ta` — தமிழ்), Hindi (`hi` — हिन्दी)  
**Future Locales (Preserved Offline):** Telugu (`te`), Kannada (`kn`), Malayalam (`ml`)

> [!IMPORTANT]
> All Tamil and Hindi clinical, operational, and consent terms below are **Draft, pending human review**. Medical claims, DPDP legal phrasing, and emergency triage prompts must not be treated as clinically certified until reviewed by a fluent medical practitioner and legal counsel for each language.

## Core Domain Terminology

| English Term | Context / Rule | Tamil (`ta`) Draft | Hindi (`hi`) Draft | Translator & Reviewer Notes |
| :--- | :--- | :--- | :--- | :--- |
| **Appointment** | Scheduled outpatient or teleconsultation visit | சந்திப்பு / நேர ஒதுக்கீடு | अपॉइंटमेंट / परामर्श | Patient portal uses `சந்திப்பு`; schedule slot tables use `நேர ஒதுக்கீடு` (avoid mixing within the same dialog). Needs review. |
| **Slot** | Discrete bookable time window | நேர ஒதுக்கீடு / நேரம் | स्लॉट / समय | Keep `நேரம்` / `समय` concise in tight pill selectors; reserve full phrase where ambiguity with appointment status could occur. |
| **Referral** | Inter-facility clinical transfer or specialty escalation | பரிந்துரை | रेफरल | Distinguish facility referral (`பரிந்துரை` / `रेफरल`) cleanly from feedback/recommendation. |
| **Consent** | DPDP Act 2023 explicit time-bound health record permission | ஒப்புதல் | सहमति | Flagged **Needs legal review**. Always preserve time-bound & revocable nuance (`நேர வரம்புள்ள` / `समय-सीमा आधारित`). |
| **Health Record / Vault** | Patient-uploaded encrypted medical documents | சுகாதாரப் பதிவு / பாதுகாப்புப் பெட்டகம் | स्वास्थ्य रिकॉर्ड / हेल्थ वॉल्ट | Avoid suggesting MediBridge is an EMR system of record where disclaimer applies. |
| **Availability** | Doctor or diagnostic unit schedule status | கிடைக்கும் நிலை | उपलब्धता | Distinguish live schedule state (`கிடைக்கும் நிலை`) from emergency reported bed capacity. |
| **Bed / General Bed** | Inpatient non-ICU admission bed | படுக்கை / பொதுப் படுக்கை | बिस्तर / सामान्य बेड | Pair count with `_one`/`_other` plurals; use Latin digits (`-u-nu-latn`). |
| **ICU** | Intensive Care Unit / Critical Care Bed | அவசர சிகிச்சைப் பிரிவு (ICU) | गहन चिकित्सा इकाई (ICU) | Retain `ICU` acronym inside or beside localized phrasing for rapid emergency recognition. |
| **Emergency** | Life-threatening acute medical situation / 108 / 112 | அவசர நிலை | आपातकाल / इमरजेंसी | Never use soft/general alert phrasing for acute trauma; keep `112` and `108` prominent. |
| **Reported Capacity** | Facility-submitted live bed telemetry (vs independently audited count) | மருத்துவமனை அறிவித்த கொள்ளளவு | अस्पताल द्वारा सूचित क्षमता | Crucial safety distinction: indicates facility self-reported figure pending physical confirmation. |
| **Verified** | State Medical Council / Facility credential checked by reviewer | சரிபார்க்கப்பட்டது | सत्यापित | Never show `Verified` without documented verification state (`DEMO_NOT_VERIFIED` must never be translated as verified). |
| **Unverified / Demo, Not Verified** | Sample or pending facility/doctor profile | சரிபார்க்கப்படாதது / மாதிரி, சரிபார்க்கப்படாதது | असत्यापित / डेमो, सत्यापित नहीं | High patient-safety priority: must unmistakably signal unverified/demo standing. |
| **Reassignment** | Replacement doctor offer when primary doctor takes sudden leave | மாற்று மருத்துவர் ஒதுக்கீடு | वैकल्पिक डॉक्टर आवंटन | Emphasize patient choice (`ஏற்கவும்` / `ரத்து செய்`, accept replacement or cancel) before cutoff deadline. |
| **DPDP Act 2023** | Digital Personal Data Protection Act, 2023 | DPDP சட்டம் 2023 | DPDP अधिनियम 2023 | Keep act acronym/year exact; paired with "Read authoritative English text" toggle in Footer & Consent Ledger. |
| **108 / 112** | National & State ambulance/emergency toll-free numbers | 108 / 112 (கட்டணமில்லா) | 108 / 112 (टोल-फ़्री) | Keep numeric dial strings exact (`tel:108` / `tel:112`). |

## Formatting & Representation Standards

- **Numerals:** Always render counts, dates, times, bed numbers, phone numbers, and `INR` amounts using Western/Latin digits (`0-9`) via `-u-nu-latn` across `en-IN`, `ta-IN`, and `hi-IN` (`Asia/Kolkata` timezone or facility timezone).
- **Codes & Acronyms Preserved:** `INR`, `OTP`, `UUID`, `ICU`, `OPD`, `ECG`, `ABHA`, `DPDP Act 2023`, `108`, `112`, hospital license IDs, and medical registration numbers (`TNMC/...`) remain verbatim.
- **Person & Place Names:** Patient names, doctor names, hospital proper names, and diagnostic titles from clinical data remain untranslated unless explicitly authored in that language.
