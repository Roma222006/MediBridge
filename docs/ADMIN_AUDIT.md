# MediBridge — Hospital Admin Portal Phase 0 Audit

**Audit Date:** 2026-12-05  
**Base Branch:** `fix-super-admin` (`b6e8879`, clean working tree)  
**Scope:** Read-only audit of the Hospital Admin portal across Frontend, Backend, Mongoose Models, Locale Files (6 languages), and Seeds. **Zero code, database, or branch changes were made in Phase 0.**

---

## 1. Architecture Map (Routes, Pages, API Endpoints, Controllers, Services, Models)

### 1.1 Frontend Routes & Shell Components
- `frontend/src/App.jsx`
  - `/admin-console` (`adminRoles = ['hospital_admin', 'super_admin']`) -> `<AdminConsolePage />`
  - Query param `?tab=<section>` selects among 22 Hospital Admin / Super-Admin tabs.
  - Note: No global `DEMO_MODE` banner is mounted in `App.jsx` (a banner `superadmin-demo-banner` only appears in `AdminConsolePage.jsx:402` for super-admin context).
- `frontend/src/components/layout/Sidebar.jsx` (lines 370–620): defines **20 Hospital Admin navigation items across 8 groups**:
  1. Operations: `dashboard`, `beds`, `referrals`
  2. Doctors: `doctors`, `doctor-verification`, `leave-management`, `doctor-availability`
  3. Scheduling & Services: `appointments`, `pending-appointments`, `patient-checkin`, `service-management`, `diagnostic-services`
  4. Leave / Coverage / Coordination: `cancellation-replacement`, `patient-coordination`
  5. Facility & Compliance: `facility-management`, `reports-analytics`, `notifications`, `audit-logs`
  6. Hospital Identity & Settings: `hospital-profile`, `hospital-settings`
- `frontend/src/components/Footer.jsx` (lines 1–88): renders global footer keys from `common.json` (`platformTitle`, `networkSubtitle`, `safetyLabel`, `safetyBody`, `demoBadge`).
- `frontend/src/hooks/useAdminWorkspaceState.js` (lines 1–53): reads/writes `Hospital.workspaceData.<section>` via `GET/PATCH /api/v1/admin/workspace/:section` with optimistic UI state update BEFORE awaiting API commit.

### 1.2 Hospital Admin UI Page Components
1. `frontend/src/pages/AdminConsolePage.jsx`: Dashboard Overview cards, Inline Doctors Modal/List, Inline Slots/Services sections, Account Status Card, shared `msg` toast state (`line 94`) passed across subviews.
2. `frontend/src/components/admin/BedManagementView.jsx`
3. `frontend/src/components/admin/DepartmentManagementView.jsx`
4. `frontend/src/components/admin/DoctorVerificationView.jsx`
5. `frontend/src/components/admin/AppointmentManagementView.jsx` (handles `appointments` and `pending-appointments`)
6. `frontend/src/components/admin/PatientCheckinView.jsx`
7. `frontend/src/components/admin/CancellationReplacementView.jsx`
8. `frontend/src/components/admin/LeaveManagementView.jsx`
9. `frontend/src/components/admin/DoctorAvailabilityView.jsx`
10. `frontend/src/components/admin/ServiceManagementView.jsx`
11. `frontend/src/components/admin/DiagnosticServicesView.jsx`
12. `frontend/src/components/admin/ReferralManagementView.jsx`
13. `frontend/src/components/admin/PatientCoordinationView.jsx`
14. `frontend/src/components/admin/FacilityManagementView.jsx`
15. `frontend/src/components/admin/ReportsAnalyticsView.jsx`
16. `frontend/src/components/admin/NotificationsView.jsx`
17. `frontend/src/components/admin/AuditLogsView.jsx`
18. `frontend/src/components/admin/HospitalProfileView.jsx`
19. `frontend/src/components/admin/HospitalSettingsView.jsx`

### 1.3 Backend Routes, Controllers, Middleware & Services
- **`backend/src/routes/adminRoutes.js`** (25 endpoints mounted at `/api/v1/admin` with `authenticate`, `authorizeRoles('hospital_admin', 'super_admin')`, and `router.use(tenantGuard())` at line 10):
  - `GET /overview` -> `adminController.getOverview`
  - `GET /platform/overview` -> `adminController.getPlatformOverview` (**NO `super_admin` gate; accessible to `hospital_admin`**)
  - `GET /workspace/:section` -> `adminController.getWorkspaceSection`
  - `PATCH /workspace/:section` -> `adminController.saveWorkspaceSection`
  - `GET /appointments` -> `adminController.getAppointments`
  - `PATCH /appointments/:id/status` -> `adminController.updateAppointmentStatus`
  - `POST /slots`, `GET /slots`, `PATCH /slots/:slotId` -> `createSlot`, `getSlots`, `updateSlotStatus`
  - `POST /services`, `GET /services` -> `createService`, `getServices`
  - `GET /doctors`, `POST /doctors`, `PATCH /doctors/:doctorId`, `PATCH /doctors/:doctorId/schedule-config`, `POST /doctors/:doctorId/slots/generate`
  - `GET /doctors/:doctorId/documents`, `POST /doctors/:doctorId/documents/:docId/download-url`
  - `PATCH /doctors/:doctorId/verify-hospital`, `PATCH /doctors/:doctorId/verify-platform`, `PATCH /doctors/:doctorId/request-info`, `PATCH /doctors/:doctorId/reject-verification`
  - `GET /leave-requests`, `POST /leave-requests/:id/record-leave`, `POST /leave-requests/:id/decline`
  - `PATCH /hospital/profile` -> `adminController.updateHospitalProfile`
  - `GET /audit-logs` -> `adminController.getAuditLogs`
- **Public/Shared Search & Bed Routes (`backend/src/routes/searchRoutes.js:14-20`):**
  - `PATCH /api/v1/search/hospitals/:id/bed-capacity` -> `tenantGuard()`, `searchController.updateBedCapacity` -> `searchService`
- **Booking, Leave/Reassignment & Referral Routes Used by Admin Portal:**
  - `backend/src/routes/bookingRoutes.js` -> `bookingController` -> `bookingService` (`createBooking`, `cancelBooking`, `rescheduleBooking`, `rebookFromCancelled`)
  - `backend/src/routes/reassignmentRoutes.js` -> `reassignmentController` -> `reassignmentService` (`recordDoctorLeave`, `getReplacementCandidates`, `reassignBooking`, `markLeaveConfirmed` etc.)
  - `backend/src/routes/referralRoutes.js` -> `referralController` -> `referralService` (`getReferrals`, `acceptReferral`, `declineReferral`, `completeReferral`, etc.)
- **Core Middleware:** `backend/src/middleware/tenantGuard.js`

### 1.4 Mongoose Models Touched
- Direct Hospital Admin models (`backend/src/models/`): `Hospital`, `Doctor`, `User`, `Appointment`, `Slot`, `Service`, `DoctorLeave`, `DoctorLeaveRequest`, `ReassignmentRecord`, `Referral`, `CredentialDocument`, `AuditLog`, `Notification`, `OutboxEvent`, `IdempotencyRecord`, `PatientProfile`, `Review`.
- **Missing collection:** No `BedReport` model exists (`beds` currently live embedded on `Hospital.beds`).

---

## 2. Verification of Hypotheses (H1–H12) & Rule 5 Code Discrepancies

### H1 — REFUTED (missing filter on `/overview`) / CONFIRMED (seeded values + 4 sources + missing `platform/overview` tenant scope)
- **Code check (`adminController.js:23,61`):** `getOverview` queries `Hospital.findById(hospitalId)` where `hospitalId = req.user.hospitalId`. It does **not** lack a `hospitalId` filter.
- **Alternative confirmed (`seedDemoData.js:198-199`):** `hosp_kmch` is seeded directly with `general: { total: 350, occupied: 292, reserved: 10 }` (`available = 48`) and `icu: { total: 45, occupied: 36, reserved: 2 }` (`available = 7`).
- **Four conflicting sources confirmed:**
  1. Dashboard (`AdminConsolePage.jsx` -> `/overview`): `48/350` Gen, `7/45` ICU (plus `Hospital.beds` on H1).
  2. `BedManagementView.jsx`: reads `Hospital.beds` + `'Broadcast to 108 Network'` + `'Reserved 108'` column + `'Last verified'` time-only display (`line 111`, etc.).
  3. `DepartmentManagementView.jsx:25-34`: static seed arrays summing hardcoded dept totals (`267` Gen, `59` ICU, `57` Doctors).
  4. `ReportsAnalyticsView.jsx:35-36`: hardcoded `87.4%` Gen / `78.5%` ICU occupancy strings.
- **Tenant leak note:** `GET /api/v1/admin/platform/overview` (`adminController.js:1255-1313`) has zero tenant filter and is callable by `hospital_admin`. No `BedReport` collection exists yet.

### H2 — PARTIALLY CONFIRMED (page-shell state in `AdminConsolePage.jsx`, not `App.jsx`/`AuthContext`)
- **Code check:** `DiagnosticServicesView.jsx:54` emits `"Equipment operational status updated and broadcasted to triage."` via prop `setMsg` from `AdminConsolePage.jsx:94`.
- **Nuance (Rule 5):** `msg` lives in `AdminConsolePage.jsx:94` (not global `App.jsx` context). Because switching admin tabs updates `?tab=...` without unmounting `AdminConsolePage` and there is no `useEffect` resetting `msg` on tab/route change, the banner persists across all 22 Hospital Admin subviews until manually closed.
- **Premature success:** `useAdminWorkspaceState.js:40` mutates local state optimistically before `api.patch` commits.

### H3 — CONFIRMED (3+ disagreeing sources)
1. **Dashboard counts (`adminController.js:96-105`):** counts `DEMO_NOT_VERIFIED` inside `verifiedDoctors`.
2. **Doctor Management list (`AdminConsolePage.jsx:206, 1213`):** table badge shows anything !== `'VERIFIED'` as `'Pending'`, whereas edit modal falls back to `'Verified'` when status is falsy.
3. **Doctor Verification Hub (`DoctorVerificationView.jsx:17-35`):** computes a fake 4-step verification state and displays `regNumber`, `qualifications`, `verificationHistory`. Also `verifyDoctorPlatformStage` (`adminController.js:720`) still resides inside `adminController` despite stage-2 registration checks belonging to super-admin.

### H4 — PARTIALLY CONFIRMED (nuanced: `PENDING` already absent from `Appointment` schema; seed still bypasses services)
- **Rule 5 Discrepancy:** `Appointment.js:65-80` **already has NO `'PENDING'` status** in its enum (`['RESERVED','CONFIRMED','CHECKED_IN','IN_CONSULTATION','COMPLETED','CANCELLED','RESCHEDULED','NO_SHOW','REASSIGNMENT_PENDING']`).
- **Why UI still shows Pending / mismatches:**
  - `AppointmentManagementView.jsx:40-41,367` maps `REASSIGNMENT_PENDING` -> `'Pending'` and renders a `"Pending Requests"` tab/KPI.
  - `adminController.js:140` sets `pendingApprovals = pendingLeaveRequests + pendingReferrals`.
  - `seedDemoData.js:1169-1215` inserts `Appointment` documents directly without going through `bookingService` / `reassignmentService` (note: `scripts/seed-demo.js` already uses services for some future records).
  - `CancellationReplacementView.jsx:29-76` uses hardcoded static `workspaceData.replacements` arrays (including cross-specialty pairings like Neurology covered by General Medicine, Orthopaedics by Cardiology).
  - `LeaveManagementView.jsx` reads `DoctorLeaveRequest` while seeded leave was placed in `DoctorLeave`, leaving Leave requests empty/out-of-sync.

### H5 — CONFIRMED
- `ReportsAnalyticsView.jsx:25-50` hardcodes all figures (`1,984`, `1,420`, `412`, `96`, `56`, `87.4%`, `78.5%`, `4.2 Days`, `142`, `64 Doctors`, `58 Verified`, `96.2%`, `94.8%`, `14 Requests`, `128 Patients`, `22 Minutes`, `16 Minutes`) and badges (`Optimal`, `Protected`, `Compliant`, `Certified`, `Life Saving`). `dateRange` and `deptFilter` UI controls do not trigger any backend query, and no `/api/v1/admin/reports` endpoint exists.

### H6 — CONFIRMED
- `AuditLogsView.jsx:55` assigns `hash: entry._id`, `certInCompliant: true`, `oldValue: 'Recorded'`, `newValue: entry.status || 'EXECUTED'`. `AuditLog.js` has no `hash`, `prevHash`, `beforeState`, or `afterState` fields, and no `verifyChain` implementation exists.

### H7 — CONFIRMED
- `referralService.js:781-788` populates `patientProfileId` with `'fullName dateOfBirth gender phone'` and returns raw `clinicalSummary`.
- `ReferralManagementView.jsx:20-36, 341` falls back to `'Received'` for `SENT`, `RECEIVED`, `EXPIRED`, `WITHDRAWN`, `TRANSFERRED` rows and renders `Accept Case` whenever UI `r.status === 'Received'`.

### H8 — CONFIRMED
- `NotificationsView.jsx:22-77`, `FacilityManagementView.jsx:24-48` (OTs, blood units, ambulances `TN-38-BZ-1081..1084` + driver phone numbers), `DiagnosticServicesView.jsx:26-34`, `DepartmentManagementView.jsx:25-34`, `PatientCheckinView.jsx:24-30` (`T-101..T-105`, vitals), and `PatientCoordinationView.jsx:24-29` are static seed/fallback arrays stored in `Hospital.workspaceData` via `useAdminWorkspaceState`.

### H9 — CONFIRMED
- `HospitalSettingsView.jsx:22-36` stores `opdHours` (free text), `slotDuration` (`20`), `cancellationWindow` (`2`), `maxDoctorTokens` (`25`), `enableTelemedicine`, `icuSafetyReserve` (`3`), `autoAlert108`, and SMS/WhatsApp toggles in `Hospital.workspaceData.settings`. Zero backend services read these settings; `bookingService.cancelBooking` (`bookingService.js:681-715`) does not enforce any cancellation window.

### H10 — PARTIALLY CONFIRMED (Critical Middleware & Route Gaps)
- **`adminRoutes.js:10` (`router.use(tenantGuard())`) is a partial no-op for `:id` params:** when mounted at router level before `:id` routes, `req.params` inside the middleware is `{}` (contrast `searchRoutes.js:18`, which mounts `tenantGuard()` directly on `/hospitals/:id/bed-capacity`).
- **Broken endpoints (do NOT return 404 / leak cross-tenant data):**
  1. `GET /api/v1/admin/platform/overview` (`adminRoutes.js:16` / `adminController.js:1255`): open to `hospital_admin`, zero hospital filter — leaks all hospitals, phones, beds, and global `AuditLog` entries.
  2. `POST /api/v1/admin/slots` (`adminController.js:289-326`): does not verify `req.body.serviceId` / `req.body.doctorId` belong to `req.user.hospitalId` (risks cross-tenant slot creation).
  3. `POST /api/v1/admin/doctors` (`adminController.js:959-971`): does not reject (`409`) when a doctor email already belongs to another hospital.
- **Working endpoints (internally scoped, returning `404` on foreign ID):** `PATCH /appointments/:id/status`, `POST /leave-requests/:id/*`, `GET/PATCH /doctors/:doctorId*`, `PATCH /slots/:slotId`, `POST /bookings/:id/{cancel,reschedule}`, `PATCH /referrals/:id/*`.
- **Missing admin-facing resources:** dedicated `bedReports`, `notifications` (admin-scoped), and `reports` endpoints do not yet exist and will be built with explicit tenant checks in Phases 4 & 9.

### H11 — CONFIRMED
- `GET /api/v1/admin/appointments` returns `patientProfileId` (`fullName phone age gender bloodGroup`) and `followUpNotes`.
- `GET /api/v1/admin/doctors` & `GET /api/v1/admin/leave-requests` return `regNumber` and `verificationHistory`.
- `GET /api/v1/referrals` returns `patientProfileId` (`fullName dateOfBirth gender phone`) and `clinicalSummary`.
- `GET /api/v1/admin/audit-logs` returns raw `metadata` and `actorId` across unfiltered events.
- `PATCH /api/v1/admin/appointments/:id/status` returns raw Mongoose `Appointment` document.

### H12 — CONFIRMED
- `authService.js:266-296` triggers MFA only when `user.role === 'super_admin'`; `hospital_admin` logs in with password only (no MFA step).
- `App.jsx:156-229` renders no top-of-layout `DEMO_MODE` banner (only `AdminConsolePage.jsx:402` renders a conditional super-admin banner).

---

## 3. Banned-Term Scan (`268` files scanned across `frontend/src`, `backend/src`, `scripts/`, locales)

- **Zero hits (already clean):** `DPDP`, `ABDM`, `ABHA`, `NABH`, `NDHM`, `statutory`, `regulatory`, `Directorate`, `E2EE`, `immutable`, `microservices`, `verified trauma`.
  - *Rule 5 observation:* Footer strings **B-01** (`networkSubtitle: "Hospital Directory (demo)"`), **B-02** (`safetyLabel: "Notice:"`), and **B-03** (`"Hospital-reported..."`) in `frontend/src/i18n/locales/en/common.json:104-109` were already neutralized during prior cleanup. However **B-04** (`"nearest trauma center"` -> `"nearest hospital"`) STILL remains in `en/common.json:108` and `en/legal.json:7` (plus all 5 other locales).
- **Terms with active hits:**
  - **`certified` (12 hits):** `CancellationReplacementView.jsx:151,539`; `ReportsAnalyticsView.jsx:37`; `en/hospitalAdmin.json:208,481,510`; `en/patient.json:325`; `en.json:587,1321,1590,1619`; `review-checklist.json:613`.
  - **`CERT-In` (26 hits):** `en|hi|kn|ml|ta|te/hospitalAdmin.json:140,677`; `en|hi|kn|ml|ta|te.json:1253,1786`; comments in `adminController.js:620`, `doctorPortalController.js:1533`.
  - **`PM-JAY` (64 hits):** `HospitalProfileView.jsx:57`; `HospitalSettingsView.jsx:342`; `BookingReviewModal.jsx:310`; `en|hi|kn|ml|ta|te/(appointments|hospitalAdmin|patient).json` & root locale files; `pseudoLocale.js:11`; `formatters.js:206`; enums in `Appointment.js:62`, `Hospital.js:58`, `PatientProfile.js:50`; seeds `seedBulkSearch.js:34`, `seedDemoData.js` (19 lines), `seedSuperAdminData.js:48,172,232`, `scripts/seed-demo.js:177,247,353`.
  - **`CMCHIS` (63 hits):** `HospitalProfileView.jsx:58`; `BookingReviewModal.jsx:309`; `RoleAccessGate.jsx:102`; all 6 locale bundles (`appointments`, `hospitalAdmin`, `patient`, root JSON); `pseudoLocale.js:11`; `formatters.js:207`; enums in `Appointment.js:62`, `Hospital.js:58`, `PatientProfile.js:50`; seeds `seedBulkSearch.js:34`, `seedDemoData.js` (17 lines), `seedSuperAdminData.js:48,119,172,232`, `scripts/seed-demo.js:177,247,282`.
  - **`CGHS` (1 hit):** `HospitalProfileView.jsx:59`.
  - **`State Health` (3 hits):** `Navbar.jsx:16` (`"Unified State Healthcare Coordination..."`), `en/auth.json:25`, `en.json:224`.
  - **`Verified Doctor` / unverified phrase (1 hit):** `referralService.js:130` (`"Unverified doctors cannot create referrals."`).
  - **`Broadcast to 108` (3 hits):** `BedManagementView.jsx:111`, `en/hospitalAdmin.json:156`, `en.json:1269`.
  - **`zero-divert` (1 hit):** `ReportsAnalyticsView.jsx:37`.
  - **`Life Saving` (1 hit):** `ReportsAnalyticsView.jsx:48`.
  - **`Verified` (47 hits):** `DoctorVerificationView.jsx` (14 lines), `AdminConsolePage.jsx:206,807,835,836,1174,1213`, `ReportsAnalyticsView.jsx:40`, `Navbar.jsx:15`, `clinicalSummaryPdf.js:282`, and locale keys in `appointments`, `hospitalAdmin`, `patient`, `status`, `superAdmin`, and root JSON.

---

## 4. Real-Looking Data Scan

- **`Kovai` (12 hits):** `HospitalProfileView.jsx:30`; `PatientDashboardPage.jsx:90,109,127,3158`; `i18n/terms.js:122,129,241`; `seedDemoData.js:190,1516,1517`; `scripts/capture-screenshots.js:120`.
- **`KMCH` (89 hits):** `FacilityManagementView.jsx:43,45`; `HospitalProfileView.jsx:30,31,42,43`; `RoleAccessGate.jsx:38,60,62`; `LoginPage.jsx:518`; `PatientDashboardPage.jsx:90,102,109,116,127,3158`; `clinicalSummaryPdf.js:178`; all 6 locale `auth`/`doctor`/root files; `i18n/terms.js`; `review-checklist.json`; `authController.js:22`; `authService.js:312`; `seedDemoData.js`; probe/screenshot scripts.
- **`Avinashi Road` (5 hits):** `HospitalProfileView.jsx:36`; `clinicalSummaryPdf.js:31`; `seedDemoData.js:194,210`; `scripts/seed-demo.js:377`.
- **`+91 422` (19 hits):** `HospitalProfileView.jsx:40,41`; `HospitalSettingsView.jsx:25,26`; `seedBulkSearch.js:68`; `seedDemoData.js:195,211,243,539,558,577`; `seedSuperAdminData.js:43,114`; `scripts/seed-demo.js:174,175,209,210,279,280`.
- **`TN-38` & driver phones (4 hits):** `FacilityManagementView.jsx:43-46` (`TN-38-BZ-1081..1084` with `+91 98421...`, `+91 97890...`, `+91 94432...`, `+91 98401...`).
- **Non-synthetic doctor names (`Dr. Arumugam` 9 hits, `Dr. Revathi` 73 hits, `Dr. Sundaram` 69 hits):** Across `CancellationReplacementView`, `DepartmentManagementView`, `FacilityManagementView`, `LeaveManagementView`, `NotificationsView`, `PatientCheckinView`, `PatientCoordinationView`, `RoleAccessGate.jsx`, `LoginPage.jsx`, `PatientDashboardPage.jsx`, all 6 locale bundles (`doctor`, `hospitalAdmin`, root JSON), `i18n/terms.js`, `authController.js`, `authService.js`, `seedDemoData.js`, and probe scripts.

---

## 5. Amended Fix Plan (Phases 1–12) & Scope Guidance

### Plan Confirmations & Rule 5 Amendments
The Phase 1–12 sequence is confirmed with the following code-verified amendments:
1. **Phase 1 (Existing Demo Guard Amendment):** `scripts/seed-demo.js`, `scripts/demo-reset.js`, and `backend/src/utils/demoGuard.js` already exist from `fix-super-admin`, but `ALLOWED_DEMO_DB_REGEX` currently allows bare `medibridge`. Phase 1 will strictly require `_demo` suffix for CLI `seed:demo`, `demo:reset`, and the new `demo:age-beds` script (while preserving `_test` / `_e2e` under Jest/Playwright test runners so existing suites do not break).
2. **Phase 2 (`PM-JAY` / `CMCHIS` / `certified` CI Scope Amendment):** `PM-JAY` and `CMCHIS` also appear in Patient Booking (`BookingReviewModal.jsx`, `formatters.js`, Mongoose schema enums, and existing E2E specs). Before activating `tests/banned-terms.test.js` globally across `frontend/src`, `backend/src`, and locales, Phase 2 must replace those strings in Patient/Doctor locales, `BookingReviewModal.jsx`, `formatters.js`, schema enums (mapping `scheme`/`insurance` generically if needed, without breaking booking API payloads or updating E2E assertions atomically), and strip `certified` from `patient.json`/`review-checklist.json`.
3. **Phase 4 (`tenantGuard` Amendment):** Move `tenantGuard()` from router-level `router.use` in `adminRoutes.js:10` to an explicit per-route / helper DB-scope wrapper so `:id`, `:doctorId`, `:slotId`, and request-body foreign IDs (`serviceId`, `doctorId`) consistently resolve to `404` when outside `req.user.hospitalId`. Lock `GET /api/v1/admin/platform/overview` to `super_admin` only.
4. **Phase 5 (`Doctor` Stage Amendment):** Remove `verifyDoctorPlatformStage` from hospital-admin flow (`super_admin` already handles registration check); expose one derived `stage` (`AWAITING_EMPLOYMENT` / `EMPLOYMENT_CONFIRMED` / `REGISTRATION_CHECKED`) shared identically by Hospital Admin and Super-Admin APIs.
5. **Phases 6–10 Navigation Consolidation (20 -> 11 items):** Progressively retire `pending-appointments`, `patient-checkin`, `cancellation-replacement`, `doctor-verification`, `diagnostic-services`, `facility-management`, merging `service-management` into `doctor-availability` (Schedules & Services) and `hospital-profile` + `hospital-settings` into Profile & Settings.
6. **Phase 11 (Synthetic World Migration without Breaking Existing Tests):** Transition `scripts/seed-demo.js` (and `RoleAccessGate.jsx` / `authController.js` / `seedSuperAdminData.js` if shared) cleanly to the Riverside / Lakeview / Greenfield / Hillcrest / Eastgate `demo-v1` cast, keeping `medibridge_demo` and existing Super-Admin/Patient/Doctor integration suites green.

### What to Cut First if Time Is Short (Priority Order)
1. **Cut first (already marked `Future` in `STATUS.md`):** OT/Blood Bank/Ambulance interactive controls, Diagnostic Services catalog, SMS/WhatsApp delivery providers, 108 telemetry integrations, Vitals capture, and Hospital Admin MFA (keep top `DEMO_MODE` banner + mark Admin MFA `Partial` in `docs/STATUS.md`).
2. **Never cut:** Tenant guard `404` isolation (`T-01`, `GET /platform/overview`), DTO PII allow-listing (`P-01..P-09`), banned-term CI gate (`B-01..B-13`), single `BedReport` truth + validation (`T-02..T-06`), 2-stage doctor verification boundary (`D-01..D-07`), transactional leave/cover with rollback test (`L-01..L-08`), real per-hospital `AuditLog` hash chain (`U-01..U-07`), and `Phase 11–12` automated CI verification.
