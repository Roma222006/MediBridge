# MediBridge Multilingual (i18n) Implementation Status Report

**Branch:** `i18n`  
**Status Summary:** **Done** (Technical architecture, 15 domain namespaces, English/Tamil/Hindi 100% key & E2E parity, offline emergency caching, server notification templates, governance docs) / **Draft, pending human review** (Native medical & legal sign-off on Tamil and Hindi strings) / **Future** (Telugu `te`, Kannada `kn`, Malayalam `ml` hidden from selector).

---

## 1. Portal & Language Readiness Matrix

Only languages reaching **100% key parity**, passing portal E2E checks, and enabled in [languageConfig.js](file:///c:/Users/romar/Downloads/medibridge/frontend/src/i18n/languageConfig.js) (`PORTAL_LANGUAGE_MAP`) appear in the live language selector.

| Portal / Surface | English (`en`) | Tamil (`ta` — தமிழ்) | Hindi (`hi` — हिन्दी) | `te` / `kn` / `ml` |
| :--- | :--- | :--- | :--- | :--- |
| **Guest & Shared** (`/login`, `/register`, `/discover`, `/hospital/:id`, Header, Footer, Error pages) | Done (Reference) | Done (Draft, pending human review) | Done (Draft, pending human review) | Future (Hidden in selector) |
| **Emergency Mode** (`/emergency`, offline SW precache, `108`/`112` card, cached hospitals) | Done (Reference) | Done (Draft, pending human review) | Done (Draft, pending human review) | Future (Hidden in selector) |
| **Patient Portal** (`/patient-dashboard`, appointments, Health Vault, consent ledger, family profiles, settings) | Done (Reference) | Done (Draft, pending human review) | Done (Draft, pending human review) | Future (Hidden in selector) |
| **Doctor Portal** (`/doctor-portal`, consultation desk, schedule/leave, referrals, notifications, teleconsult room) | Done (Reference) | Done (Draft, pending human review) | Done (Draft, pending human review) | Future (Hidden in selector) |
| **Hospital Admin Console** (`/admin-console`, doctor onboarding, slots, leave reassignment, live 108 beds, referrals) | Done (Reference) | Done (Draft, pending human review) | Done (Draft, pending human review) | Future (Hidden in selector) |
| **Super-Admin Console** (`/admin-console?tab=platform`, empanelment approvals, users, RBAC matrix, incidents, telemetry, reports) | Done (Reference) | Done (Draft, pending human review) | Done (Draft, pending human review) | Future (Hidden in selector) |
| **Server Multi-Channel Notifications** (In-app, email, SMS, push) | Done (GSM-7) | Done — SMS delivery: *Needs verification with the SMS provider* | Done — SMS delivery: *Needs verification with the SMS provider* | Future |

> [!WARNING]
> **Human Medical & Legal Review Policy:** All non-English UI strings (`ta`, `hi`) are machine-drafted translations labeled **Draft, pending human review**. Clinical terminology and safety warnings are tracked in [docs/I18N_GLOSSARY.md](file:///c:/Users/romar/Downloads/medibridge/docs/I18N_GLOSSARY.md) and [docs/I18N_REVIEW.md](file:///c:/Users/romar/Downloads/medibridge/docs/I18N_REVIEW.md) (which preserves **Needs legal review** flags on DPDP Act 2023 consent and clinical disclaimer copy).

---

## 2. Key Architectural Decisions & Scope Boundaries

1. **Zero Runtime Machine Translation:** All Bhashini runtime endpoints (`/api/v1/translate`) and frontend translation calls were removed in Phase 2 (`404` on `/api/v1/translate`). Zero clinical or user text leaves the application for translation.
2. **Account vs. Guest Language Isolation (`Section 6`):**
   - Guest device storage uses only `localStorage` key `language` (via `i18next-browser-languagedetector`).
   - Logged-in accounts store nullable `User.preferredLanguage` (`enum: ['en', 'ta', 'hi'], default: null`), persisted via `PATCH /api/v1/auth/preferred-language` and excluded from JWT claims.
   - Logging in with `preferredLanguage: null` adopts the device guest preference once; logging in with an existing preference loads the account language without overwriting device `language`; logging out restores guest `language`; Account B never inherits Account A's choice.
3. **15 Namespaces & Pre-Paint Anti-FOUC Loading:**
   - Core namespaces (`common`, `auth`, `emergency`, `errors`, `validation`, `status`, `legal`) load synchronously, while portal namespaces (`patient`, `appointments`, `vault`, `doctor`, `hospitalAdmin`, `superAdmin`, `notifications`, `settings`) split into `24` lazy Vite chunks (`456.89 kB` total across all locales) gated cleanly by `<PortalNamespaceGate>` so route switches never emit missing-key markers.
   - `frontend/index.html` runs an inline pre-paint script setting `<html lang>` before first paint, and `frontend/public/sw.js` (`medibridge-emergency-v2`) precaches `/locales/{en,ta,hi}/emergency.json` plus self-hosted `.woff2` fonts for offline Emergency Mode.
4. **Formatting Conventions (`Section 7`):**
   - [formatters.js](file:///c:/Users/romar/Downloads/medibridge/frontend/src/utils/formatters.js) standardizes `en-IN`, `ta-IN`, and `hi-IN` using **Latin digits (`-u-nu-latn`)** for unambiguous medical counts, dates, appointment times, fees (`INR` Indian grouping via `Intl.NumberFormat`), relative timestamps (`Intl.RelativeTimeFormat`), and `Asia/Kolkata` timezone.
5. **What Deliberately Stays English / Un-translated (`Section 4` & `12`):**
   - **Generated Clinical Summary PDFs:** Kept in English (`jsPDF` Helvetica standard font limitation + inter-facility clinical readability); UI buttons/notifications describe them cleanly in active language.
   - **Audit Logs & Immutable Security Trails:** Stored with canonical English event codes and non-translated payloads for legal/forensic integrity.
   - **DPDP Act 2023 Legal Authoritative Reference:** Tamil and Hindi footers provide an inline `"Read authoritative English text"` disclosure button displaying the binding English legal notice.
   - **SMS UCS-2 / Carrier Verification (`Section 8`):** [notificationTemplateService.js](file:///c:/Users/romar/Downloads/medibridge/backend/src/services/notificationTemplateService.js) strips all clinical/diagnosis/medication/symptom/ABHA fields from all channels and flags Tamil & Hindi UCS-2 SMS (`70` char single segment) as **"Needs verification with the SMS provider"** pending carrier gateway delivery tests.
   - **Hospital & Doctor Search (`Partial`):** Facility names, street addresses, and clinical titles stored in MongoDB remain untouched entity data; cross-script Unicode/transliteration search aliasing on hospital search queries is tracked as a future backend search index enhancement.

---

## 3. Performance, Bundle & Verification Results

### 3.1 Frontend Bundle & Self-Hosted Font Comparison

| Asset Category | Phase 1 Pre-Refactor | Phase 9 Final Build | Delta / Notes |
| :--- | :--- | :--- | :--- |
| **Initial Main JS Chunk (`index-*.js`)** | `2,495.21 kB` (`541.80 kB` gzip) | `1,475.76 kB` (`326.09 kB` gzip) | **-40.9% uncompressed / -39.8% gzip** (split portals + pruned runtime MT) |
| **Vendor JS Chunk (`vendor-*.js`)** | — | `223.14 kB` (`75.44 kB` gzip) | React, Router, Axios |
| **Main CSS (`index-*.css`)** | — | `34.38 kB` (`6.42 kB` gzip) | Includes Indic `unicode-range` & responsive 360px rules |
| **Lazy Portal Locale Chunks** | `0` (all in main bundle) | `24` files (`456.89 kB` total raw) | Loaded on demand per portal & active language |
| **Self-Hosted WOFF2 Fonts (`public/fonts/`)** | External Google Fonts CDN | `14` files (`59.01 kB` Tamil `400–700`; `206.77 kB` Devanagari `400–700`; `236.44 kB` Inter/Manrope) | Zero external font requests; conditional download via `unicode-range` + `font-display: swap` |

> [!NOTE]
> **Lighthouse CLI Availability:** Automated Lighthouse scoring was not run because the `lighthouse` CLI binary is not installed in this environment. Initial payload impact (`-39.8%` gzip JS reduction), self-hosted font footprint, and live Chromium load/switch timings (`37.2 s` total across 5 full multi-portal scenarios) were measured directly.

### 3.2 Automated Test & Lint Suite Results (Final State)

| Check | Command | Latest Result | Scope |
| :--- | :--- | :--- | :--- |
| **ESLint (`eslint-plugin-i18next`)** | `npm --prefix frontend run lint:i18n` | **PASS — 0 errors** | All frontend `.js` / `.jsx` source files |
| **Key Parity & Plurals & Code Refs** | `npm --prefix frontend run i18n:check` | **PASS — 2,299 / 2,299 keys** (`0` missing static code refs across `1,952` calls) | `en`, `ta`, `hi` across `15` namespaces + `_one`/`_other` plurals + `{{param}}` checks |
| **Frontend Unit Checks** | `npm --prefix frontend run test:i18n` | **PASS** | `formatters.js` (`Asia/Kolkata`, `-u-nu-latn`, `INR`, `Collator`, `RelativeTimeFormat`), `languageConfig.js`, pseudo-locale `qps` |
| **Backend Jest Suite** | `npm --prefix backend test` (`LANG=en_US.UTF-8`, local test DB) | **PASS — 11 / 11 suites, 77 / 77 tests** (`72.642 s`) | Auth, Search, Booking concurrency, Reassignment, Referrals, Vault, Emergency, Doctor/Teleconsult, Preference/Security + Phase 8 Notifications *(test count `83 -> 77` reflects retired Bhashini routes replaced by `i18n_preference.test.js`)* |
| **Playwright End-to-End** | `npm --prefix frontend run test:e2e` (Chromium via local Chrome against production bundle + `medibridge_e2e`) | **PASS — 5 / 5 scenarios** (`37.2 s`) | Guest (`en`/`ta`/`hi`, live form preservation, error codes, DPDP toggle), Offline Emergency (`ta`, `360px`), Persistence & Multi-User Isolation + JWT check, Patient/Doctor/Hospital Admin/Super-Admin across `360px`/`768px`/`1280px` |

---

## 4. Captured Visual Verification Screenshots (`docs/i18n/`)

- [guest-search-en-1280.png](file:///c:/Users/romar/Downloads/medibridge/docs/i18n/guest-search-en-1280.png) — Guest Hospital Discovery (`English`, `1280px`)
- [guest-search-ta-1280.png](file:///c:/Users/romar/Downloads/medibridge/docs/i18n/guest-search-ta-1280.png) — Guest Hospital Discovery (`தமிழ்`, `1280px`)
- [guest-search-hi-1280.png](file:///c:/Users/romar/Downloads/medibridge/docs/i18n/guest-search-hi-1280.png) — Guest Hospital Discovery (`हिन्दी`, `1280px`)
- [guest-search-ta-360.png](file:///c:/Users/romar/Downloads/medibridge/docs/i18n/guest-search-ta-360.png) — Mobile Guest Discovery (`தமிழ்`, `360px`)
- [emergency-ta-360.png](file:///c:/Users/romar/Downloads/medibridge/docs/i18n/emergency-ta-360.png) & [emergency-offline-ta.png](file:///c:/Users/romar/Downloads/medibridge/docs/i18n/emergency-offline-ta.png) — Emergency Mode online & offline (`தமிழ்`, `360px`)
- [patient-dashboard-ta-1280.png](file:///c:/Users/romar/Downloads/medibridge/docs/i18n/patient-dashboard-ta-1280.png) & [patient-dashboard-hi-1280.png](file:///c:/Users/romar/Downloads/medibridge/docs/i18n/patient-dashboard-hi-1280.png) — Patient Portal (`தமிழ்` & `हिन्दी`, `1280px`)
- [doctor-portal-ta-1280.png](file:///c:/Users/romar/Downloads/medibridge/docs/i18n/doctor-portal-ta-1280.png) — Doctor Portal (`தமிழ்`, `1280px`)
- [hospital-admin-ta-1280.png](file:///c:/Users/romar/Downloads/medibridge/docs/i18n/hospital-admin-ta-1280.png) — Hospital Admin Console (`தமிழ்`, `1280px`)
- [super-admin-ta-1280.png](file:///c:/Users/romar/Downloads/medibridge/docs/i18n/super-admin-ta-1280.png) — Super-Admin Console (`தமிழ்`, `1280px`)

---

## 5. Font & Open-Source Library Credits

| Component / Asset | Package / Source | License / Attribution |
| :--- | :--- | :--- |
| **Noto Sans Tamil** (`400–700` WOFF2) | `@fontsource/noto-sans-tamil` (Google Noto Fonts) | SIL Open Font License 1.1 (`OFL-1.1`) |
| **Noto Sans Devanagari** (`400–700` WOFF2) | `@fontsource/noto-sans-devanagari` (Google Noto Fonts) | SIL Open Font License 1.1 (`OFL-1.1`) |
| **Inter & Manrope** (`WOFF2`) | Self-hosted in `frontend/public/fonts/` | SIL Open Font License 1.1 (`OFL-1.1`) |
| **i18n Core & Detection** | `i18next`, `react-i18next`, `i18next-browser-languagedetector` | MIT License |
| **Static JSX String Linting** | `eslint`, `eslint-plugin-i18next`, `@eslint/js` | MIT License |
| **End-to-End Verification** | `@playwright/test` | Apache-2.0 License |
