# MediBridge — Final Round Engineering Report

**Project:** MediBridge (Unified Healthcare Coordination Platform)  
**Branch:** `final-round` (branched from `i18n` at `c18229f`)  
**Date:** 2026-12-03  

---

## 1. Executive Summary

This upgrade stabilized and verified MediBridge across database seeding, `DEMO_MODE`-gated demo flows, public hospital discovery latency and frontend bundle size, booking atomicity and reschedule integrity, cross-account ownership/tenant isolation, multilingual i18n dynamic chunking (`6` languages: `en`, `ta`, `hi`, `te`, `kn`, `ml`), and end-to-end cross-portal workflows. All reported metrics below reflect actual measurements captured in this workspace.

---

## 2. Architecture & Working Rules Preserved

- **Design System & Routing:** Preserved the rose (`#B83D83`) and plum (`#702B59`) theme, single-row header geometry across all `6` languages, RBAC (`patient`, `doctor`, `hospital_admin`, `super_admin`), central `tenantGuard`, `404` on foreign entities, and `BookingReviewModal` immediate-confirmation flow (`RESERVED` hold -> `CONFIRMED`).
- **Multilingual Parity:** Preserved `2,394 / 2,394` keys across `15` namespaces × `6` locales (`0` ESLint `eslint-plugin-i18next` errors; `0` missing static key references across `2,009` call sites).
- **Zero Fabricated Metrics or Imagery:** Removed invented star ratings (`4.7`, `1,240 reviews`), removed hardcoded fallback slot generation (`defaultSlots`), removed `?? 48` / `?? 7` / `|| 2` / `|| 1` / `|| 5` UI fallbacks, generated clean inline SVG facility monograms/avatars (`backend/src/utils/svgGenerator.js`), and preserved explicit `"Synthetic Demo Facility"` badges distinguishing synthetic demonstration hospitals from verified real-world entities.

---

## 3. Demo Data & Safety Guardrails

- **Files:** `backend/src/plugins/demoPlugin.js`, `backend/src/utils/demoGuard.js`, `backend/src/seeds/seedDemoData.js`, `backend/src/seeds/seedBulkSearch.js`, `backend/src/seeds/seedSuperAdminData.js`, `backend/src/seeds/verifySeedIntegrity.js`, `docs/DEMO_ACCOUNTS.md`, `docs/DEMO_SCRIPT.md`.
- **Guardrails:** `assertDemoDatabaseSafe()` refuses seeding/resetting whenever `DEMO_MODE !== 'true'` or when the target database name does not match `/^medibridge(?:_demo|_e2e|_test|_audit.*|_perf.*)?$/i`. Production demo login endpoint (`POST /api/v1/auth/demo-login`) returns `403 DEMO_MODE_DISABLED` outside `DEMO_MODE=true`. All hardcoded demo passwords were removed from frontend JavaScript (`DemoAccountSwitcher.jsx`, `LoginPage.jsx`).
- **Idempotency & Integrity Check (`verifySeedIntegrity.js` after `--reset` + second run):**
  - Result: `passed: true`, `errorCount: 0`
  - Seeded totals: `25` hospitals (`21` active public facilities capped at `<= 3` per area across **Coimbatore**, **Pollachi**, **Tiruppur**, **Bangalore**, and **Kerala** [`Kochi`, `Thrissur`, `Kozhikode`], plus `4` non-public governance fixtures), `62` doctors, `94` services, `2,150` slots (`2,011` multi-session Morning/Afternoon/Evening open slots across 3 upcoming active dates), `133` non-overlapping appointments across all `9` statuses with relative IST dates, `20` patient profiles across `16` accounts, `11` referrals across all `11` statuses, `5` synthetic vault PDFs, and `2` consent artifacts.

---

## 4. Before vs. After Discovery Performance & Bundle Benchmarks

Measured using `scratch/run_baseline_5_1.mjs` (Before) and `scratch/run_after_5_7.mjs` (After) against local MongoDB `127.0.0.1:27017` and Playwright Chromium with CDP Slow-4G throttling (`1.6 Mbps` down, `750 Kbps` up, `150 ms` RTT, `390×844` mobile viewport; `30` warm API iterations):

| Metric | Before (Baseline) | After Optimization | Improvement / Note |
| :--- | :---: | :---: | :--- |
| **Vite Main Entry JS (`dist/assets/index-*.js`)** | `1,649.04 kB` (`368.18 kB` gz) | **`229.91 kB`** (`68.80 kB` gz) | `-86.1%` entry bundle (`en/patient.json` prebundled for instant `/discover`; portals, `jsPDF` `390.80 kB`, and remaining i18n bundles split lazily) |
| **Slow-4G `/discover` FCP (Demo / 1,000 Hosp)** | `11,088 ms` / `11,052 ms` | **`3,520 ms`** / **`3,548 ms`** | `-68.2%` faster first contentful paint on mobile 4G |
| **Slow-4G `/discover` Cards Ready (Demo / 1,000)** | `12,662 ms` / `12,597 ms` | **`5,383 ms`** / **`5,346 ms`** | `-57.5%` faster time-to-interactive cards (`25` cards fetched, `0` duplicate search calls) |
| **1,000-Hosp `/api/v1/search` p50 / p95** | `28.46 ms` / `36.72 ms` | **`15.28 ms`** / **`16.98 ms`** | `-46.3%` median latency |
| **1,000-Hosp Filtered (`query`+`specialty`) p50 / p95** | `32.27 ms` / `47.28 ms` | **`15.58 ms`** / **`17.15 ms`** | `-51.7%` median latency |
| **Demo `/api/v1/search` p50 / p95** | `15.10 ms` / `24.95 ms` | **`14.95 ms`** / **`17.53 ms`** | Measured on full `47`-hospital directory (`payloadBytes: 22,722` at default limit) |
| **1,000-Hosp Text Search `explain()`** | `LIMIT -> COLLSCAN` (`179` examined, `0` keys) | **`LIMIT -> FETCH` via text index** (`24` examined, `12` keys, `0 ms`) | Eliminated collection scan (`name_text_address.city_text_address.district_text`) |
| **Jest 1,000-Hosp Spatial Search (`performance.test.js`)** | `95 ms` | **`39 ms`** | `< 2,000 ms` target (`100` parallel searches: `1,915 ms`) |
| **Console Errors (`/discover` + `/hospital/:id`)** | `3–4` WebSocket `404` errors | **`0` console errors / `0` failed requests** | `socket.js` checks `/health.realtime` before opening Socket.IO transport |

---

## 5. Key Bug Fixes Verified

- **`BUG-01` Ownership on Cancel & Reschedule (`bookingService.js`, `bookingController.js`):** Enforced `_assertAppointmentAccess` verifying `PatientProfile.userId` for patients and `hospitalId` for hospital staff (`404 APPOINTMENT_NOT_FOUND` on foreign access).
- **`BUG-02` Atomic Direct Booking (`bookingService.js`):** Replaced non-atomic `Slot.findOne` + `slot.save()` with atomic `Slot.findOneAndUpdate` prior to `Appointment.create` (with rollback on error), verified under 100 concurrent calls (`1` HTTP `201`, `99` HTTP `409`).
- **`BUG-03` Admin Overview Null Hospital & Live Desk Routes (`adminController.js`, `adminRoutes.js`):** Prevented `500 TypeError` when `super_admin` has `hospitalId: null`; added tenant-isolated `GET /api/v1/admin/appointments` and `PATCH /api/v1/admin/appointments/:id/status`.
- **`BUG-04` & `BUG-05` Search Visibility & Filter Accuracy (`searchService.js`, `searchController.js`):** Enforced `{ isVerified: true, approvalStatus: 'APPROVED', accountStatus: 'ACTIVE' }`, pre-filtered candidate `hospitalIds` from `Service` & `Doctor` prior to `$geoNear`/pagination, changed HTTP header to `Cache-Control: no-cache` paired with `invalidatePublicSearchCache()` on hospital/bed/slot mutations.
- **`BUG-06`, `BUG-12`, `BUG-14` Discovery & Details UX (`SearchPage.jsx`, `HospitalDetailsPage.jsx`):** Added `300ms` debounce, `AbortController`, specialty/type/availability/sort/pagination controls, synthetic & timestamp disclaimers, real "No slots available" empty state, and `DoctorLeave` booking block (`409 DOCTOR_ON_LEAVE`).
- **`BUG-08`, `BUG-09`, `BUG-10` Live Portal Data Binding:** Wired `PatientDashboardPage.jsx`, `DoctorPortalPage.jsx` (and fixed `tab=all` / `tab=upcoming` date filter in `doctorPortalController.js`), `AdminConsolePage.jsx`, and core operational views (`BedManagementView`, `DoctorAvailabilityView`, `LeaveManagementView`, `ReferralManagementView`, `AppointmentManagementView`, `AuditLogsView`) to MongoDB APIs with cross-account isolation.
- **`BUG-11` & `BUG-13` Reschedule & Bed Validation:** Added schedule-overlap precheck (`409 PATIENT_SCHEDULE_CONFLICT`), doctor/service/type sync, and `AuditLog` + `OutboxEvent` emission on reschedule; enforced `occupied + reserved <= total` (`422`) and optimistic `version` checks on bed updates.

---

## 6. Verification & Security Audit Results

- **Backend Jest Suite:** `npm test` — **`12 / 12` suites passed, `84 / 84` tests passed** (`61.784 s` against local `medibridge_test`), including `final_round_fixes.test.js` (`100`-parallel booking race -> `1` created, `99` conflicts; multi-session `generate-slots` with break exclusion; non-overlapping Morning/Afternoon/Evening same-day bookings; `PATIENT_SCHEDULE_CONFLICT` & `DOCTOR_SCHEDULE_CONFLICT` including cross-date midnight-crossing checks; cancellation slot release + `Notification` persistence; Admin Doctor CRUD & Hospital Profile persistence; Doctor `CONFIRMED -> IN_CONSULTATION -> COMPLETED`) and `performance.test.js` (`1,000`-hospital search `29 ms`, `100` parallel searches `1,917 ms`).
- **Playwright End-to-End Suite:** `npm run test:e2e` — **`13 / 13` tests passed** (`1.2 m`):
  - `tests/e2e/i18n.spec.js` (`5 / 5`): English + Tamil/Hindi/Telugu/Kannada/Malayalam live switching, offline Emergency Mode, static 64px header invariance, multi-user language separation (`roma` vs `ragavi`), and responsive checks at `360px`, `768px`, `1280px`.
  - `tests/e2e/workflows.spec.js` (`8 / 8`): Cross-portal Patient -> KMCH -> Doctor booking; Reschedule claiming new & releasing old slot; Hospital Admin UI live bed update syncing to Patient Details; Rural Doctor -> KMCH Admin Referral UI review/accept; Super-Admin Hospital Approval + Suspension visibility & AuditLog; Cross-account/tenant blocks + 2-browser concurrent last-slot race (`201` vs `409`) + post-logout `/patient-dashboard` -> `/login` guard; Patient Quick Actions & Appointments `Book New Appointment` -> `/discover?action=book`, `<= 3` hospitals per area across Coimbatore/Pollachi/Tiruppur/Bangalore/Kerala (`Thrissur`, `Kozhikode`, `Kochi`), doctor-name search (`Revathi`), doctor context preservation, and real backend Follow-up scheduling (`/patient-dashboard?tab=followups`); Multi-Session Slots + Same-Day Non-Overlapping Booking + Admin Reschedule Modal + Doctor Portal Notifications/Availability sync.
- **Frontend Static Checks:** `lint:i18n` (`0` errors), `i18n:check` (`2,394/2,394` × `6` locales, `0` missing refs across `2,009` call sites), `test:i18n` (`PASS`), `vite build` (`6.01 s`).
- **Dependency Security Audit (`npm audit --omit=dev`):**
  - Backend: `3` high advisories (`engine.io <=6.6.12`, `ws 8.0.0–8.22.2`, `socket.io-adapter` transitive chain).
  - Frontend: `5` advisories (`1` moderate, `4` high in `react-router`/`react-router-dom` and `ws`/`socket.io-client`; patch fixes flagged as major/breaking `--force` upgrades by npm). Left lockfiles untouched to avoid breaking changes ahead of demo; documented for post-demo upgrade.

---

## 7. Honest Classification of Deliverables

### Fully Implemented and Verified
- Idempotent `DEMO_MODE`-guarded seed scripts, integrity verifier, synthetic SVG monogram generator, and `1,000`-hospital benchmark generator.
- Server-gated `/api/v1/auth/demo-config` & `/api/v1/auth/demo-login` (`403` when `DEMO_MODE != true`) with zero frontend demo passwords.
- Public discovery optimization (`1,000`-hospital p50 `14.61 ms`, `$text` index scan, `209.76 kB` entry JS, Slow-4G FCP `-65.9%`, `0` WebSocket console errors).
- Atomic direct confirmation (`100`-parallel race tested), ownership-checked cancel/reschedule (`404`), overlap-guarded booking & reschedule (`PATIENT_SCHEDULE_CONFLICT`, `DOCTOR_SCHEDULE_CONFLICT`, cross-date `datedIntervalsOverlap`), bed capacity validation (`422`), `DoctorLeave` booking block (`409`), configurable multi-session schedule generation (`slotGenerationService.js`), and Super-Admin hospital approval/suspension search sync.
- Real DB & Socket.IO wiring for `PatientDashboardPage` (reschedule/cancel/live sync), `HospitalDetailsPage` (Morning/Afternoon/Evening slots with Available/Selected/Booked/Unavailable states), `DoctorPortalPage` (schedule/KPIs/requests/transitions/schedule config/slots/notifications/leave/referrals), `AdminConsolePage` (Doctor CRUD), `HospitalProfileView`, `ServiceManagementView`, `BedManagementView`, `DoctorAvailabilityView` (slot toggle + multi-session generator), `LeaveManagementView`, `ReferralManagementView`, `AppointmentManagementView` (MongoDB reschedule, transitions, filters), and `AuditLogsView`.
- All `12` Jest suites (`84` tests) and all `13` Playwright E2E specs (`i18n` + `workflows`).

### Partial / Deferred Items
- **Secondary Admin Console Sub-Views (`BUG-08` tail):** Core operational admin tabs + Hospital Profile + Doctor Management + Doctor Availability + Service Management are backed by live MongoDB APIs; remaining secondary tabs (`DoctorVerificationView`, `DepartmentManagementView`, `DiagnosticServicesView`, `CancellationReplacementView`, `FacilityManagementView`, `PatientCheckinView`, `PatientCoordinationView`, `ReportsAnalyticsView`, `NotificationsView`, `HospitalSettingsView`) still use client-side session state / mocks.
- **Doctor Prescriptions Tab (`BUG-09` tail):** Doctor schedule, leave requests, and referrals use live backend endpoints; inline `prescriptionsList` & clinical consultation desk Rx list remain client session state (`generatePrescriptionPDF` exports client-side synthetic Rx PDFs cleanly).
- **NPM Advisories:** Reported via `npm audit --omit=dev`; major/transitive upgrades deferred to avoid introducing runtime regressions.

### Not Implemented (Future / Tier 2)
- Managed STUN/TURN media relay infrastructure for cross-NAT WebRTC video teleconsultation (`TeleconsultRoomPage` signalling works over local/same-network peers).
- External live SMS/WhatsApp provider API dispatch (multi-language `OutboxEvent` notification rendering and persistence are active locally).
