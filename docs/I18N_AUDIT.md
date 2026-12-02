# MediBridge i18n Specification Audit (Phase 1)

**Branch:** `i18n`  
**Audit Date:** 2026-12-02  
**Status Rule Applied:** Phase 1 audit performed strictly with **no source code modifications**. Every observation below reflects direct file inspection and command outputs run on `2026-12-02`.

> [!NOTE]
> **Requested Reference Docs Check:** `docs/STATUS.md` was read and verified. `docs/PROJECT_RULES.md` and `docs/UI_SPEC_1.md` do not exist in the repository (`docs/UI_AUDIT.md`, `docs/UI_REDESIGN_COMPLETION.md`, and `docs/ARCHITECTURE_AND_SECURITY.md` exist instead).

---

## 1. Baseline Test Results (English / Pre-Refactor State)

| Suite / Check | Scope & Environment | Result | Notes |
| :--- | :--- | :--- | :--- |
| **Backend Jest Suite** (`npm --prefix backend test`) | `TEST_MONGODB_URI=mongodb://127.0.0.1:27017/medibridge_test`, `LANG=en_US.UTF-8` | **PASS — 11 / 11 suites, 83 / 83 tests** (`64.974 s`) | Includes `doctor_module.test.js`, `module1`–`module8`, `performance.test.js` (1,000-hospital spatial search `35 ms`, 50 parallel race `1` win / `49` conflicts), and `i18n_translation.test.js`. |
| **Playwright E2E Suite** | Frontend E2E (`tests/` / `playwright.config.*`) | **NOT CONFIGURED (`Future` / To Add)** | `@playwright/test` and Playwright config do not exist in `package.json`, `frontend/package.json`, or `backend/package.json`. |
| **Locale Key-Parity Script** (`npm --prefix frontend run i18n:check`) | `frontend/scripts/check-i18n.js` | **PASS — 2,087 / 2,087 keys** across `en`, `ta`, `hi`, `te`, `kn`, `ml` | `0` missing static `t()` references (`1,975` checked); `57` `[WARN]` items for dynamically referenced keys (`common.titles.*`, `common.actions.*`, `common.terms.*`). |
| **ESLint / `eslint-plugin-i18next`** | Frontend static lint check | **NOT CONFIGURED (To Add)** | Neither `eslint` nor `eslint-plugin-i18next` is currently installed; Phase 1 scan performed via Node AST/regex inventory script. |

---

## 2. Current Language Selector & Existing i18n Implementation Audit

### 2.1 Existing Language Selector & Persistence
- **Components:** [LanguageSelector.jsx](file:///c:/Users/romar/Downloads/medibridge/frontend/src/components/LanguageSelector.jsx) (mounted in [Header.jsx](file:///c:/Users/romar/Downloads/medibridge/frontend/src/components/Header.jsx), [LoginPage.jsx](file:///c:/Users/romar/Downloads/medibridge/frontend/src/pages/LoginPage.jsx), [RegisterPage.jsx](file:///c:/Users/romar/Downloads/medibridge/frontend/src/pages/RegisterPage.jsx)) plus a duplicate settings selector in [PatientDashboardPage.jsx](file:///c:/Users/romar/Downloads/medibridge/frontend/src/pages/PatientDashboardPage.jsx#L2466).
- **Currently Listed Languages** ([config.js](file:///c:/Users/romar/Downloads/medibridge/frontend/src/i18n/config.js#L12-L19)):
  - `en` (`English`)
  - `ta` (`தமிழ் (Tamil)`)
  - `hi` (`हिन्दी (Hindi)`)
  - `te` (`తెలుగు (Telugu)`)
  - `kn` (`ಕನ್ನಡ (Kannada)`)
  - `ml` (`മലയാളം (Malayalam)`)
- **Current Persistence & Loading:**
  - Single `i18next` instance using one combined `"translation"` namespace (`2,087` keys loaded eagerly at startup for all 6 languages).
  - Guest persistence uses `localStorage` key `'medibridge_lang'` (no `i18next-browser-languagedetector`).
  - Authenticated persistence stores `User.preferredLanguage` (`enum: ['en','ta','hi','te','kn','ml'], default: 'en'`) via `PATCH /api/v1/auth/preferred-language`.

### 2.2 Specification Conformance Gaps Discovered (Delta vs Sections 0–15)

| Spec Area | Current State on Repo | Required Spec Change |
| :--- | :--- | :--- |
| **Zero Runtime MT (Section 0)** | `backend/src/services/translationService.js`, `TranslationCache.js`, `translationRoutes.js`, and `translateDynamicText()` in `api.js` exist for optional Bhashini runtime calls | **Remove/disable runtime translation endpoints & external API hooks** so zero text ever leaves the app (`i18n` branch should contain only `preferredLanguage` field + preference update). |
| **Selector Labels & Tiers (Section 2)** | Shows English in brackets (`தமிழ் (Tamil)`), shows all 6 languages without named clinical reviewers (`review-checklist.json` has `verifiedBy: null` for 353 items) | Show own-script names only (`English`, `தமிழ்`, `हिन्दी`) with `lang` and accessible labels; restrict selector per portal via `languageConfig` (`portal -> enabledLanguages`); mark `te`, `kn`, `ml` **Future** (hidden from selector) unless human-reviewed with 100% parity. |
| **Namespaces & Lazy Loading (Section 3 & 10)** | Single monolithic `translation` namespace (`2,087` keys) eagerly imported for all 6 locales (~2.5 MB main JS chunk before code-split) | Split into domain/portal namespaces (`common`, `auth`, `errors`, `validation`, `status`, `patient`, `appointments`, `vault`, `doctor`, `hospitalAdmin`, `superAdmin`, `emergency`, `notifications`, `settings`, `legal`); preload only active language `common` + `emergency` (precached in SW); lazy-load portal namespaces with route chunks. |
| **Plurals & Missing Key Handling (Section 3)** | Flat keys without `_one`/`_other` plural suffixes; missing keys fall back silently to English with console log | Add `_one`/`_other` plural rules for every counted noun; emit structured missing-key telemetry in prod & visible `[MISSING:key]` marker + test failure in dev. |
| **Guest Storage Key & Flow (Section 6)** | Uses `localStorage` key `medibridge_lang`; no `i18next-browser-languagedetector`; `logout()` leaves previous state without clean account isolation if user logged in | Use `language` as the sole guest device storage key with `i18next-browser-languagedetector` on first visit; strictly isolate account vs device language on login/logout/switch. |
| **Date, Time, Number & Currency (Section 7)** | `30+` inline `toLocaleDateString`/`toLocaleTimeString` and raw `₹{fee}` calls; no `timeZone: 'Asia/Kolkata'`, no `-u-nu-latn`, no `Intl.RelativeTimeFormat`, no `Intl.Collator` | Create single shared formatting module (`en-IN`, `ta-IN`, `hi-IN` with Latin digits `-u-nu-latn`, `Asia/Kolkata` / hospital timezone, `INR` Indian grouping, `Intl.RelativeTimeFormat`, `Intl.Collator`). |
| **Fonts & CSS Typography (Section 9)** | Indic fonts load from Google Fonts CDN; global `line-height: 1.5`/`1.3`/`1.4`, `letter-spacing: 0.04em`/`0.5px`, and `text-transform: uppercase` active | Self-host `WOFF2` subsets of Noto Sans Tamil and Noto Sans Devanagari with `unicode-range` + `font-display: swap`; enforce `line-height >= 1.6` and disable `letter-spacing` / `text-transform` on Tamil/Hindi text. |
| **Medical/Legal Review Docs & Pseudo-Locale (Sections 8, 9, 14)** | `review-checklist.json` exists; no `docs/I18N_STATUS.md`, `docs/I18N_GLOSSARY.md`, `docs/I18N_REVIEW.md`, or pseudo-locale (`qps`) | Generate all four formal governance docs (`Draft, pending human review`), English fallback link on DPDP privacy/consent notices, and development pseudo-locale (+40% length). |

---

## 3. Portal-by-Portal File Inventory & String Scan

Scanned all **72 frontend `.js`/`.jsx` files** (`frontend/src`). Note that an initial ad-hoc migration already converted `1,975` calls to `t()`, leaving specific untranslated strings, hardcoded props (`aria-label`/`placeholder`), and non-namespaced inline strings documented below.

### 3.1 Guest & Shared Pages / Layout

| File | Role / Route | Existing `t()` Calls | Remaining Hardcoded Strings / Props | Audit Notes |
| :--- | :--- | :---: | :---: | :--- |
| `App.jsx` | Router, `DocumentTitleSync`, `ProtectedRoute` | 2 | 0 | Uses `common.titles.*` cleanly. |
| `pages/LoginPage.jsx` | `/login`, `/` | 23 | 2 | Split brand wordmark `Medi` / `Bridge` (allow-list brand). |
| `pages/RegisterPage.jsx` | `/register` | 56 | 3 | Brand wordmark + demo key constant `MEDIBRIDGE_SUPERADMIN_SECURE_2026`. |
| `pages/SearchPage.jsx` | `/discover`, `/search` | 20 | 0 | Review Hospital/Doctor data vs UI copy rules (Section 4). |
| `pages/HospitalDetailsPage.jsx` | `/hospital/:id` | 43 | 1 | `parseInt(...)` false positive; wraps `doc.specialty` / `srv.category` in `terms.js`. |
| `pages/EmergencyPage.jsx` | `/emergency` | 29 | 0 | Needs offline SW precached `emergency` namespace verification & stale-data banner audit. |
| `components/Header.jsx` | App shell top bar | 26 | 1 | `aria-label="Current Portal"` hardcoded English. |
| `components/Sidebar.jsx` | App shell navigation | 61 | 3 | `aria-label="Main Navigation"` hardcoded English; `Medi`/`Bridge` wordmark. |
| `components/Footer.jsx` | App shell footer | 5 | 0 | Needs English authoritative privacy/disclaimer link check (Section 8). |
| `components/LanguageSelector.jsx` | Navbar & auth switcher | 2 | 0 | Currently shows `(Tamil)` etc. in English brackets; needs `lang` attr tuning & portal gating. |
| `components/ErrorBoundary.jsx` | Global crash fallback | 4 | 0 | Already migrated. |
| `components/PageHeader.jsx` | Page breadcrumb header | 0 | 1 | `aria-label="Breadcrumb"` hardcoded English. |
| `components/StatusBadge.jsx` | Global status pills | 2 | 0 | Migrated to `common.status.*` (needs namespace `status.*` alignment). |
| `components/auth/AuthHospitalHero.jsx` | Auth visual panel | 0 | 0 | Clean. |
| `components/RoleAccessGate.jsx` | Access helper | 0 | 0 | Check if legacy/unused vs active. |
| `components/Navbar.jsx` | **Orphaned (unused)** | 0 | 5 | Not imported anywhere in active app; leave out or clean/ignore in lint. |
| `components/DemoAccountSwitcher.jsx` | **Orphaned (unused)** | 0 | 1 | Not imported anywhere in active app. |
| `components/ui/*` (`Button`, `EmptyState`, `Input`, `Modal`, `Select`, `Skeleton`, `Table`, `Toast`, `Tabs`) | Shared UI primitives | 7 | 0 | Already using `t()` cleanly. |

### 3.2 Patient Portal

| File | Role / Route | Existing `t()` Calls | Remaining Hardcoded Strings / Props | Audit Notes |
| :--- | :--- | :---: | :---: | :--- |
| `pages/PatientDashboardPage.jsx` | `/patient-dashboard` (Appointments, Vault, Family Profiles, Consent, Follow-ups, Referrals, Settings) | 306 | 10 | Demo doctor/hospital names (`Dr. Sundar M`, `Dr. K. Sundaram`, `Sri Ramakrishna Hospital`), storage quota `3.4 MB / 100 MB`, inline language `<select>`, 5 inline date calls. |
| `components/BookingReviewModal.jsx` | Slot booking confirmation modal | 31 | 0 | Raw `₹` fee display (`L258`) needs `Intl` INR formatter; scheme names need code-mapped check. |

### 3.3 Doctor Portal

| File | Role / Route | Existing `t()` Calls | Remaining Hardcoded Strings / Props | Audit Notes |
| :--- | :--- | :---: | :---: | :--- |
| `pages/DoctorPortalPage.jsx` | `/doctor-portal` (Clinical Desk, Schedule, Prescriptions, Referrals, Follow-ups, Leave, Credentials) | 243 | 17 | Demo vitals (`122/80 mmHg`, `72 bpm`), council strings (`TNMC-123456`, qualifications), covering doctor dropdown values, demo patient strings, `'Verified Active'` fallback. |
| `pages/TeleconsultRoomPage.jsx` | `/teleconsult/room/:id` (Shared Doctor/Patient) | 72 | 7 | WebRTC status pills (`WebRTC Live`, `E2EE 1080p HD`, `Bitrate: 2.4 Mbps...`), demo hospital/doctor details, 2 inline date/time calls. |

### 3.4 Hospital Admin Portal

| File | Existing `t()` Calls | Remaining Hardcoded Strings / Props | Audit Notes |
| :--- | :---: | :---: | :--- |
| `pages/AdminConsolePage.jsx` | 101 | 1 | Demo license code `LIC-TN-CBE-001`; 2 inline date/time calls. |
| `components/admin/AppointmentManagementView.jsx` | 44 | 0 | Slot times stored/displayed as raw strings (`09:30 AM` etc.). |
| `components/admin/AuditLogsView.jsx` | 30 | 0 | Clean. |
| `components/admin/BedManagementView.jsx` | 30 | 0 | Check pluralization for bed counts (`_one` / `_other`). |
| `components/admin/CancellationReplacementView.jsx` | 56 | 2 | Hardcoded placeholders (`e.g. Anitha K`, `e.g. T-103`) + inline toast interpolation check. |
| `components/admin/DepartmentManagementView.jsx` | 39 | 0 | Clean. |
| `components/admin/DiagnosticServicesView.jsx` | 40 | 0 | Inline `₹{d.fee}` formatting. |
| `components/admin/DoctorAvailabilityView.jsx` | 33 | 0 | Clean. |
| `components/admin/DoctorVerificationView.jsx` | 37 | 0 | 3 inline `toLocaleTimeString('en-US')` calls. |
| `components/admin/FacilityManagementView.jsx` | 15 | 0 | Clean. |
| `components/admin/HospitalProfileView.jsx` | 34 | 0 | Clean. |
| `components/admin/HospitalSettingsView.jsx` | 51 | 0 | Clean. |
| `components/admin/LeaveManagementView.jsx` | 33 | 0 | Clean. |
| `components/admin/NotificationsView.jsx` | 22 | 0 | Clean. |
| `components/admin/PatientCheckinView.jsx` | 33 | 4 | Hardcoded vitals placeholders (`e.g. 120/80`, `74`, `98`, `98.4`). |
| `components/admin/PatientCoordinationView.jsx` | 33 | 1 | Conditional `.includes('Translator')` check on demo string. |
| `components/admin/ReferralManagementView.jsx` | 40 | 0 | Clean. |
| `components/admin/ReportsAnalyticsView.jsx` | 20 | 0 | Clean. |
| `components/admin/ServiceManagementView.jsx` | 52 | 0 | Inline `₹{s.fee}` formatting. |

### 3.5 Super-Admin Portal

| File | Existing `t()` Calls | Remaining Hardcoded Strings / Props | Audit Notes |
| :--- | :---: | :---: | :--- |
| `components/superadmin/HospitalApprovalsView.jsx` | 53 | 0 | 3 inline `toLocaleDateString()` calls. |
| `components/superadmin/HospitalManagementView.jsx` | 89 | 0 | 1 inline date call. |
| `components/superadmin/PlatformMonitoringView.jsx` | 71 | 0 | 4 inline date/time calls. |
| `components/superadmin/RoleManagementView.jsx` | 57 | 0 | Clean. |
| `components/superadmin/SuperAdminAuditLogsView.jsx` | 47 | 0 | 2 inline date/time calls. |
| `components/superadmin/SuperAdminDashboardView.jsx` | 36 | 0 | 2 inline date/time calls. |
| `components/superadmin/SuperAdminNotificationModal.jsx` | 6 | 0 | 1 inline `toLocaleTimeString()` call. |
| `components/superadmin/SuperAdminReportsView.jsx` | 35 | 0 | Clean. |
| `components/superadmin/SuperAdminSearchModal.jsx` | 11 | 0 | Clean. |
| `components/superadmin/SystemSettingsView.jsx` | 23 | 0 | 2 inline date/time calls. |
| `components/superadmin/UserManagementView.jsx` | 61 | 0 | 1 inline `toLocaleDateString()` call. |

---

## 4. Text Generated Outside React

1. **API Error Codes & Messages (`backend/src/**`)**:
   - Controllers & services return `{ success: false, error: { code, message } }` with `60+` distinct error codes across `authService.js`, `bookingService.js`, `reassignmentService.js`, `referralService.js`, `vaultService.js`, `vaultStorageService.js`, `doctorPortalController.js`, `teleconsultController.js`, `adminController.js`, `authMiddleware.js`, `rbacMiddleware.js`, `tenantGuard.js`, `idempotencyMiddleware.js`, `errorHandler.js`, and `app.js`.
   - [api.js](file:///c:/Users/romar/Downloads/medibridge/frontend/src/services/api.js#L6-L16) currently maps only ~12 keys under `errors.*` (`TOKEN_EXPIRED`, `SLOT_TAKEN`, etc.) and falls back to the raw English `err.response.data.error.message` for the other `48+` error codes. All backend error codes must map to `errors.<CODE>` on the frontend.
2. **Schema & Form Validation**:
   - **No Joi or Zod libraries exist** in frontend or backend. Validation uses Mongoose schema errors (`VALIDATION_ERROR`, `INVALID_ID_FORMAT`, `DUPLICATE_RESOURCE` in `errorHandler.js`), manual backend controller checks (`MISSING_FIELDS`, `VALIDATION_FAILED`), and browser/React validation strings in `LoginPage.jsx`, `RegisterPage.jsx`, and portal forms.
3. **Toasts, Alerts & Dialogs**:
   - No `window.alert`, `window.confirm`, or `window.prompt` calls exist. All notifications/confirmations use custom `<Toast />` and `<Modal />` components.
4. **Document Titles, `aria-label`s, Placeholders**:
   - `document.title` is dynamically updated in [App.jsx](file:///c:/Users/romar/Downloads/medibridge/frontend/src/App.jsx#L156-L176) (`DocumentTitleSync`).
   - Hardcoded English `aria-label` attributes remain on [Header.jsx](file:///c:/Users/romar/Downloads/medibridge/frontend/src/components/Header.jsx#L181) (`"Current Portal"`), [PageHeader.jsx](file:///c:/Users/romar/Downloads/medibridge/frontend/src/components/PageHeader.jsx#L13) (`"Breadcrumb"`), and [Sidebar.jsx](file:///c:/Users/romar/Downloads/medibridge/frontend/src/components/Sidebar.jsx#L64) (`"Main Navigation"`).
   - Hardcoded placeholders remain in `CancellationReplacementView.jsx` and `PatientCheckinView.jsx`.
5. **PWA Manifest, `index.html`, Service Worker**:
   - [manifest.json](file:///c:/Users/romar/Downloads/medibridge/frontend/public/manifest.json): English `short_name` (`"MediBridge"`), `name` (`"MediBridge Healthcare Coordination Platform"`), `start_url: "/emergency"`.
   - [index.html](file:///c:/Users/romar/Downloads/medibridge/frontend/index.html): Static `lang="en"` at first paint, English meta description and `<title>` before React hydration (no inline script setting `document.documentElement.lang` from pre-render storage).
   - [sw.js](file:///c:/Users/romar/Downloads/medibridge/frontend/public/sw.js): Precaches `/`, `/emergency`, `/manifest.json`, `/icon.svg`, and `/api/v1/emergency/offline-bundle`; no versioned precaching of split locale chunks yet (must be added when splitting namespaces).
6. **Email, SMS, Push & Notification Payloads**:
   - **No Email (`nodemailer`), SMS (`twilio`), or Web-Push (`web-push`) provider or templates exist** in `backend/src`.
   - [Notification.js](file:///c:/Users/romar/Downloads/medibridge/backend/src/models/Notification.js) stores raw English `title` and `message` strings alongside `type` enum (`APPOINTMENT_NEW`, `APPOINTMENT_CANCELLED`, etc.), with **no `params` field**. [OutboxEvent.js](file:///c:/Users/romar/Downloads/medibridge/backend/src/models/OutboxEvent.js) models outbox event dispatching (`eventType`, `payload`), ready for code-based per-locale rendering in Phase 8.
7. **PDF Documents**:
   - [prescriptionPdf.js](file:///c:/Users/romar/Downloads/medibridge/frontend/src/utils/prescriptionPdf.js) and [clinicalSummaryPdf.js](file:///c:/Users/romar/Downloads/medibridge/frontend/src/utils/clinicalSummaryPdf.js) use `jsPDF` with built-in Helvetica font in English — matches Section 5 policy (*PDFs stay in English by decision*).

---

## 5. Date, Time, Number & Currency Formatting Inventory

- **Shared Formatting Module:** **None exists.** Formatting is inline across **15+ files** (`34` occurrences found):
  - **Bare `.toLocaleDateString()` / `.toLocaleTimeString()` (browser locale dependent, no `timeZone`):** Used in `HospitalApprovalsView.jsx`, `SuperAdminAuditLogsView.jsx`, `SuperAdminNotificationModal.jsx`, `SystemSettingsView.jsx`, `UserManagementView.jsx`, `PatientDashboardPage.jsx`, `TeleconsultRoomPage.jsx`, `clinicalSummaryPdf.js`, `prescriptionPdf.js`.
  - **Hardcoded `'en-GB'` or `'en-US'`:** Used in `AdminConsolePage.jsx` (`toLocaleTimeString('en-US')`, `toLocaleDateString('en-GB')`), `DoctorVerificationView.jsx` (`toLocaleTimeString('en-US')`), `DoctorPortalPage.jsx` (`toLocaleDateString('en-GB')`), `PatientDashboardPage.jsx` (`toLocaleDateString('en-GB')`), `TeleconsultRoomPage.jsx` (`toLocaleDateString('en-GB')`), `backend/src/controllers/doctorPortalController.js` (`toLocaleDateString('en-GB')`).
  - **Currency:** Raw string concatenation `₹{amount}` in `DiagnosticServicesView.jsx`, `ServiceManagementView.jsx`, `BookingReviewModal.jsx` (plus `Fee: ₹{{amount}}` in locale files) without `Intl.NumberFormat` Indian digit grouping or forced Latin numerals (`-u-nu-latn`).
  - **Hospital Timezone:** `Hospital.js` (`default: 'Asia/Kolkata'`) is stored on hospital documents but never passed into `Intl.DateTimeFormat(..., { timeZone })`.
  - **Relative Times & List Sorting:** No `Intl.RelativeTimeFormat` or `Intl.Collator` is currently implemented anywhere in the codebase.

---

## 6. Proposed Plan & Language Scope Question (Awaiting Approval)

### Short Execution Plan (Phases 2–9)
1. **Phase 2 (Infrastructure):** On branch `i18n`, remove/retire runtime translation routes (`translationService.js`, `translationRoutes.js`, `TranslationCache.js`) to enforce Section 0 strictly; configure single `i18next` + `i18next-browser-languagedetector` with split namespaces (`common`, `auth`, `errors`, `validation`, `status`, `patient`, `appointments`, `vault`, `doctor`, `hospitalAdmin`, `superAdmin`, `emergency`, `notifications`, `settings`, `legal`), preload active `common` + SW-precached `emergency`, lazy-load portal namespaces, enforce `localStorage` key `language`, build centralized `Intl` formatting module (`Asia/Kolkata`, `INR`, `-u-nu-latn`), self-host Tamil + Devanagari WOFF2 fonts (`unicode-range`), fix CSS `line-height >= 1.6` / Indic spacing, add pseudo-locale (`qps`), `eslint-plugin-i18next`, parity script (`_one`/`_other` + placeholders), and Playwright harness.
2. **Phases 3–7 (Portal-by-Portal Migration & Verification):** Complete and lock `100%` key parity & `languageConfig` portal enablement in priority order: Phase 3 Guest/Shared/Emergency -> Phase 4 Patient -> Phase 5 Doctor -> Phase 6 Hospital Admin -> Phase 7 Super-Admin.
3. **Phase 8 (Server-Side Templates & Notifications):** Code + parameter notification storage (`{ type, params }`), per-locale notification/email/SMS/push renderers (no medical details), mark Tamil/Hindi SMS *"Needs verification with the SMS provider"*.
4. **Phase 9 (Full Pass, Governance & Performance):** Full Playwright pass across all enabled portals/languages at `360px`/`768px`/`1280px` with screenshots in `docs/i18n/`, before/after bundle & Lighthouse metrics, `docs/I18N_STATUS.md`, `docs/I18N_GLOSSARY.md`, `docs/I18N_REVIEW.md`, and font/library credits.

### Language Scope Question (Required by Section 2)
Tier 1 targets **English (`en`, default/fallback)**, **Tamil (`ta`, தமிழ்)**, and **Hindi (`hi`, हिन्दी)** with clean native labels (`English`, `தமிழ்`, `हिन्दी`) and portal-level readiness gating (`languageConfig`).  
Currently the repo also contains unreviewed machine-drafted dictionaries for **Telugu (`te`)**, **Kannada (`kn`)**, and **Malayalam (`ml`)**, and currently displays English names in brackets (`தமிழ் (Tamil)`).

**Before Phase 2 begins, please confirm:**
1. Should we **hide `te`, `kn`, and `ml` from the selector** (retaining their JSON files as `Future` per Section 2 until each has a named human reviewer and 100% portal namespace parity), or do you have named reviewers and want any of `te`/`kn`/`ml` included in Tier 1?
2. Confirm reverting selector labels from `"தமிழ் (Tamil)"` back to own-script names only (**`English`**, **`தமிழ்`**, **`हिन्दी`**) and removing the runtime Bhashini `/api/v1/translate` backend routes per Section 0.
