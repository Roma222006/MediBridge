# MediBridge — Complete Codebase & Performance Audit (`final-round`)

**Audit Date:** 2026-12-03  
**Branch:** `final-round` (branched from `i18n` at `c18229f`)  
**Baseline Verification (Before Any Changes):**
- **Backend Jest Suite:** `11 / 11` suites passed, `77 / 77` tests passed (`86.8 s`, `TEST_MONGODB_URI=mongodb://127.0.0.1:27017/medibridge_test`)
- **Frontend i18n & Unit Checks (`lint:i18n`, `i18n:check`, `test:i18n`):** `0` ESLint errors, `2,299 / 2,299` keys across `15` namespaces × `6` locales (`en`, `ta`, `hi`, `te`, `kn`, `ml`), `0` missing static references
- **Frontend Production Build:** `vite build` succeeded (`7.81 s`), main entry JS chunk `dist/assets/index-BE7ephsN.js` = `1,649.04 kB` (`368.18 kB` gzip)
- **Playwright E2E Suite:** `5 / 5` tests passed (`49.4 s`)
- **Local Demo DB Snapshot:** Captured full JSON backup of local `medibridge` DB (`hospitals: 6`, `doctors: 3`, `users: 19`, `patientprofiles: 8`, `services: 5`, `slots: 20`, `appointments: 4`, `referrals: 1`, `healthrecords: 1`, `doctorleaves: 1`, `auditlogs: 122`).

---

## (a) Feature Checklist & Current State

| Module / Portal | Feature | State | Notes |
| :--- | :--- | :--- | :--- |
| **Auth & Security** | Signed JWT access + refresh rotation, account lockout (`5` attempts), `tokenVersion` revocation, central `tenantGuard` + `rbacMiddleware` | **Working** | Minor gap: `DemoAccountSwitcher` & fallback secrets/Atlas URI lack strict `DEMO_MODE` gating; `User` PII masking good. |
| **Multilingual (i18n)** | 6 languages (`en`, `ta`, `hi`, `te`, `kn`, `ml`), offline Noto Sans fonts, SW offline emergency cache, static desktop header | **Working** | Recently stabilized at 100% key parity (`2,299` keys × `15` namespaces) & single-row desktop header invariance. |
| **Hospital Discovery (`/discover`, `/api/v1/search`)** | Spatial search (`2dsphere`), scheme filter, real-time Socket bed listeners | **Buggy / Incomplete** | `Hospital.createIndexes()` runs on every spatial request; `specialty`/`maxPrice` filter is bypassed whenever a hospital has any doctor; Slot lookup fetches ALL future available slots instead of `$group` `nextSlot`; lacks `type`, `availability`, `specialty`, `sortBy`, pagination (`total`/`page`), debounce (`300ms`), `AbortController`, and text index search (`COLLSCAN`). Frontend hardcodes fake ratings (`4.7`, `4.6`, `4.4`) & uses heavy `hospital-login-bg.jpg` (`59 kB`) instead of synthetic SVG monograms. Suspended/rejected hospitals only gated by `isVerified`, ignoring `approvalStatus`/`accountStatus`. |
| **Hospital Details (`/hospital/:id`)** | Hospital info, doctors, services, slot selection, `BookingReviewModal` | **Buggy** | Falls back to **hardcoded fake slots** (`slot_${id}_0900`) when `/search/slots` returns `0` slots — clicking them fails booking with `CastError`; hardcodes fallback bed counts (`?? 48`, `?? 7`); lacks `serviceId` fallback when `selectedDoctor` is clicked alone (causing backend `getAvailableSlots` auto-provisioning to fail silently on required `Slot.serviceId`). Lacks "Last updated" & "Reported capacity" disclaimers in several places. Sequential waterfall (`/hospitals/:id` then `/slots`). |
| **Booking & Rescheduling (`/api/v1/bookings`)** | `POST /hold`, `POST /confirm` (immediate confirmation model, `Idempotency-Key`), cancel, reschedule | **Buggy** | 1) Direct `confirmBooking` on an `AVAILABLE` slot checks `Slot.findOne()` then saves separately — **non-atomic race condition** if called without `/hold`. 2) `cancelBooking` and `rescheduleBooking` do **not** verify `patientProfileId` ownership against `req.user._id`! 3) `rescheduleBooking` does not check patient time-overlap on the new slot, does not update `doctorId`/`serviceId` if slot changes provider, and writes no `OutboxEvent` / `AuditLog`. |
| **Patient Portal (`/patient-dashboard`)** | Appointments, Family Profiles, Vault, Consents, Referrals, Follow-ups, Settings | **Buggy / Incomplete** | Dashboard KPI cards **hardcode** fallback counts (`\|\| 2`, `\|\| 1`, `\|\| 5`) when DB records are `0`! Uses large inline `DEFAULT_VAULT_RECORDS`, `DEFAULT_FOLLOWUPS`, `DEFAULT_FAMILY_MEMBERS` constants; `patient_portal_verify.js` / legacy un-namespaced settings mixed in. Clinical summary PDF / Health Vault actions need live verification against real API docs. |
| **Doctor Portal (`/doctor-portal`)** | Today's clinic, ledger, referrals, consented vault viewer, leave requests, credentials, teleconsult | **Buggy** | **Pending requests (`Anitha K`, `Karthik S`, etc.) & KPI counts (`6`, `2`) are hardcoded & stored in un-scoped `localStorage`** (`medibridge_doctor_pending_requests`) rather than derived from backend `Appointment` records! |
| **Hospital Admin Portal (`/admin-console`)** | Overview, slots, services, leave requests, credential verification (`backend/src/controllers/adminController.js`) | **Buggy / Partial** | 1) `GET /admin/overview` crashes (`500 TypeError`) when `hospital` is `null` (reproduced in E2E log: `super_admin` has `hospitalId: null`). 2) `PATCH /search/hospitals/:id/bed-capacity` lacks `available <= total` validation, optimistic `version` check, and `occupied`/`reserved` consistency. 3) All **18 modular `components/admin/*` views** (`BedManagementView`, `AppointmentManagementView`, `DoctorAvailabilityView`, `DoctorVerificationView`, `AuditLogsView`, `CancellationReplacementView`, `LeaveManagementView`, `ReferralManagementView`, etc.) use **0 API calls (`api=0`) and un-scoped `localStorage`** instead of real tenant-isolated backend APIs! |
| **Super Admin Portal (`/admin-console?tab=platform`)** | Overview, hospital management, approvals, users, roles, monitoring, audit logs, reports, settings | **Mostly Working** | All 11 `components/superadmin/*` views query real `/api/v1/super-admin/*` endpoints. Minor gap: audit search filters use unescaped `new RegExp(...)`; metrics only seeded with 6 hospitals; needs consistent dashboard-vs-management alignment checks across all tabs. |
| **Frontend Performance / Bundle** | Vite SPA + Socket.IO + Recharts/jsPDF/i18n | **Buggy (Slow 4G)** | Entry JS bundle `index.js` is **`1.65 MB` (`368 kB` gzip)** due to eager imports of all portals + `jsPDF`/`html2canvas` in `App.jsx`, producing **`11.09 s` FCP** and **`12.66 s` Discover Ready** on simulated Slow 4G mobile. `socket.js` logs `404` WebSocket console errors when Socket.IO endpoint is absent (e.g. serverless / static preview). |

---

## (b) Bug Log Table

| ID | Portal | Page / Endpoint | Severity | Steps to Reproduce | Expected vs Actual | Suspected Root Cause | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **BUG-01** | Patient | `POST /api/v1/bookings/:id/cancel` & `/:id/reschedule` | **P0** | Log in as Patient B and POST `/cancel` or `/reschedule` using Patient A's `appointmentId`. | **Expected:** `404` / `403` ownership rejection.<br>**Actual:** Cancels/reschedules Patient A's appointment! | `BookingService.cancelBooking` & `rescheduleBooking` only lookup by `_id` without verifying `patientProfileId` belongs to `userId` (or admin hospitalId). | **Open** |
| **BUG-02** | Patient | `POST /api/v1/bookings/confirm` | **P0** | Send 50–100 parallel `/bookings/confirm` calls directly against an `AVAILABLE` slot (without `/hold`). | **Expected:** Exactly 1 `CONFIRMED`, rest `409 SLOT_TAKEN`.<br>**Actual:** Multiple calls pass `Slot.findOne` before `slot.save()`, creating orphan appointments. | `confirmBooking` reads `Slot.findOne` and mutates `.save()` instead of an atomic `Slot.findOneAndUpdate`. | **Open** |
| **BUG-03** | Admin | `GET /api/v1/admin/overview` | **P0** | `super_admin` (whose `hospitalId` is `null`) or admin without hospital opens `/admin-console`. | **Expected:** Empty/clean response or `404`/`400`.<br>**Actual:** Server throws unhandled `TypeError: Cannot read properties of null (reading '_id')`. | `AdminController.getOverview` accesses `hospital._id` without checking `if (!hospital)`. (Seen in E2E server logs.) | **Open** |
| **BUG-04** | Discovery / Super Admin | `GET /api/v1/search` | **P1** | Reject or suspend a hospital (`approvalStatus: 'REJECTED'` or `accountStatus: 'SUSPENDED'`) while `isVerified` remains unchanged, then search `/discover`. | **Expected:** Hospital hidden from public discovery.<br>**Actual:** Appears in search results. | `SearchService.searchHospitals` only filters `{ isVerified: true }`, ignoring `approvalStatus: 'APPROVED'` and `accountStatus: 'ACTIVE'`. | **Open** |
| **BUG-05** | Discovery | `GET /api/v1/search?specialty=...&maxPrice=...` | **P1** | Filter hospitals by `specialty=Neurology` or low `maxPrice=150`. | **Expected:** Only hospitals offering Neurology / fee `<= 150` return.<br>**Actual:** Hospitals with any Cardiology/General doctor pass the check (`doctors.length > 0`). | `Doctor.find(...)` query in `searchService.js` ignores `specialty` and `maxPrice`, making `services.length === 0 && doctors.length === 0` always `false`. | **Open** |
| **BUG-06** | Discovery | `SearchPage.jsx` & `HospitalDetailsPage.jsx` | **P1** | View a hospital with 0 available slots and click a displayed slot on `/hospital/:id`. | **Expected:** Shows real "No slots available" state.<br>**Actual:** UI injects fake `slot_${id}_0900` slots; clicking fails confirmation. | Hardcoded fallback `defaultSlots` in `HospitalDetailsPage.jsx` lines 97–113. | **Open** |
| **BUG-07** | Discovery | `GET /api/v1/search` (`1,000` dataset + Load) | **P1** | Load `/discover` on Slow 4G mobile or with many future slots. | **Expected:** Fast bundle (`< 5s` Slow 4G), bounded `nextSlot` aggregation, zero `createIndexes()` per call.<br>**Actual:** `1,649 kB` entry JS causes `11.09 s` FCP / `12.66 s` ready; backend calls `Hospital.createIndexes()` on every geo search and fetches ALL future `AVAILABLE` slots. | Eager React imports in `App.jsx`; `createIndexes()` inside `searchHospitals`; ungrouped `Slot.find()` instead of `$group` `$first`; `COLLSCAN` on `$regex` text search. | **Open** |
| **BUG-08** | Hospital Admin | `components/admin/*` (all 18 subviews) | **P1** | Switch between hospitals or create/update doctors, beds, schedules, appointments across sessions/browsers. | **Expected:** Persisted in MongoDB, tenant-isolated per hospital.<br>**Actual:** `localStorage` mocks (`api=0`) ignore backend DB and leak state between hospital admins on the same browser! | Modular views created with mock `localStorage` instead of calling `/api/v1/admin/*` & `/api/v1/referrals/*`. | **Open** |
| **BUG-09** | Doctor | `DoctorPortalPage.jsx` | **P1** | Log in as `dr.sundaram` vs `dr.revathi` on the same browser. | **Expected:** Each doctor sees their own DB appointments and computed dashboard KPIs.<br>**Actual:** Sees shared `localStorage` mock (`Anitha K`, `Karthik S`, count `6`/`2`). | Hardcoded initial state + un-scoped `localStorage` keys in `DoctorPortalPage.jsx` lines 89–112. | **Open** |
| **BUG-10** | Patient | `PatientDashboardPage.jsx` | **P1** | Log in as a patient with `0` appointments or `0` vault records. | **Expected:** Dashboard counters show `0` (exact DB count).<br>**Actual:** Shows `2` upcoming, `1` pending, `5` medical records. | `\|\| 2`, `\|\| 1`, `\|\| 5` fallbacks and hardcoded `DEFAULT_*` arrays in `PatientDashboardPage.jsx`. | **Open** |
| **BUG-11** | Patient / Booking | `POST /api/v1/bookings/:id/reschedule` | **P1** | Reschedule an appointment to a slot overlapping another confirmed appointment or belonging to a different doctor. | **Expected:** Rejects schedule overlap (`409`); syncs `doctorId`/`serviceId`; logs audit + outbox notification.<br>**Actual:** Overwrites `slotId`/`date`/`time` with no overlap check, stale `doctorId`, and no notification. | Incomplete implementation in `BookingService.rescheduleBooking` lines 474–499. | **Open** |
| **BUG-12** | Discovery | `SearchPage.jsx` | **P2** | Type in search box, or try to filter by specialty / hospital type / availability / sort order / view page 2. | **Expected:** Debounced (`300ms`) search + cancel stale requests + type/specialty/availability/sort filters + synthetic badge, no fake ratings.<br>**Actual:** Typing does not trigger search (must hit submit); missing specialty/type/availability/sort filters; displays invented `4.7 (1,240 reviews)` ratings. | Missing filter controls, debounce, `AbortController`, and hardcoded UI ratings (`lines 235–239`). | **Open** |
| **BUG-13** | Admin / Bed | `PATCH /api/v1/search/hospitals/:id/bed-capacity` | **P2** | Submit `available > total`, negative count, or concurrent stale bed update. | **Expected:** Rejected with `422`/`409` version conflict and sets `lastUpdated`.<br>**Actual:** Silently persists impossible bed counts (`available > total`) without optimistic version check. | `SearchService.updateBedCapacity` performs unchecked field assignment. | **Open** |
| **BUG-14** | Booking / Slots | `GET /api/v1/search/slots` (`getAvailableSlots`) | **P2** | Query slots for a doctor who has no pre-generated slots (`serviceId` omitted) or is on leave. | **Expected:** Finds matching service or avoids creating slots during `DoctorLeave`/past dates.<br>**Actual:** `Slot.insertMany` silently fails (`Slot.serviceId` is required) and returns `[]`; or ignores leave dates. | `searchService.js` lines 287–325 passes `serviceId: serviceId || null`. | **Open** |
| **BUG-15** | Auth / Seed | `seedDemoData.js`, `config/index.js`, `DemoAccountSwitcher.jsx` | **P2** | Run seed script against non-demo DB, or deploy `DemoAccountSwitcher` with `DEMO_MODE != true`. | **Expected:** Seed & demo helpers strictly require `DEMO_MODE=true` + demo DB name guard.<br>**Actual:** Unconditionally calls `deleteMany({})` on whatever `MONGO_URI` points to (even production!). | Missing `DEMO_MODE` & DB-name safety checks (`Section 0` & `Section 3`). | **Open** |
| **BUG-16** | Socket / Network | `frontend/src/services/socket.js` | **P3** | Load `/discover` on Vercel or HTTP preview without Socket.IO server. | **Expected:** Graceful silent degradation with 0 console errors.<br>**Actual:** Logs repeated WebSocket 404 errors in browser console (`4` console errors recorded on `/discover`). | Unconditional `ws://` websocket retry without transport capability check. | **Open** |

---

## (c) Baseline Measurement Set (Section 5.1 — Measured Before Any Changes)

Measured on `2026-12-03` using `scratch/run_baseline_5_1.mjs` (Node + MongoDB local `127.0.0.1:27017` + Playwright Chromium with CDP Slow-4G emulation: `1.6 Mbps` down, `750 Kbps` up, `150 ms` RTT, `390×844` mobile viewport; `30` measured API calls after `5` warmup calls).

### 1. API Response Times (30 calls per endpoint)

| Dataset | Endpoint | p50 (ms) | p95 (ms) | Min / Max (ms) | Payload (Bytes) | Results Returned |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| **Demo (3 Hospitals)** | `GET /api/v1/search?lat=11.0168&lng=76.9558&radiusKm=60` | `15.10` | `24.95` | `9.11 / 26.79` | `2,865` | `3` |
| **Demo (3 Hospitals)** | `GET /api/v1/search?...&query=Coimbatore&specialty=Cardiology` | `18.32` | `40.19` | `10.11 / 58.10` | `1,774` | `2` |
| **Demo (3 Hospitals)** | `GET /api/v1/search/hospitals/:id` | `15.65` | `23.58` | `8.48 / 28.38` | `4,015` | `1` |
| **Demo (3 Hospitals)** | `GET /api/v1/search/slots?hospitalId=...&date=today` | `15.13` | `20.81` | `6.76 / 23.92` | `1,143` | `2` |
| **1,000 Hospitals** | `GET /api/v1/search?lat=11.0168&lng=76.9558&radiusKm=60` | `28.46` | `36.72` | `17.41 / 41.94` | `17,621` | `25` |
| **1,000 Hospitals** | `GET /api/v1/search?...&query=Coimbatore&specialty=Cardiology` | `32.27` | `47.28` | `17.12 / 55.15` | `1,104` | `1` |
| **1,000 Hospitals** | `GET /api/v1/search/hospitals/:id` | `15.34` | `21.83` | `7.26 / 21.99` | `4,015` | `1` |
| **1,000 Hospitals** | `GET /api/v1/search/slots?hospitalId=...&date=today` | `15.02` | `19.92` | `6.04 / 20.84` | `1,143` | `2` |

### 2. MongoDB `explain('executionStats')` Findings

| Query | Demo Dataset (`3` hospitals) | 1,000-Hospital Dataset (`1,003` hospitals) | Root Diagnosis |
| :--- | :--- | :--- | :--- |
| Geo Search (`$geoNear` + `$limit: 25`) | `$geoNearCursor -> $limit`, index `2dsphere` | `$geoNearCursor -> $limit`, index `2dsphere` | Uses `2dsphere`, but code runs `await Hospital.createIndexes()` on **every request** before aggregating! |
| Text / Name Search (`$regex` `$or` on `name`/`city`/`district`) | `LIMIT -> COLLSCAN` (`examined: 3`, `keys: 0`) | **`LIMIT -> COLLSCAN`** (`examined: 179`, `returned: 25`, `keys: 0`) | Full collection scan because `$or` `$regex` cannot use `text` index or district compound index cleanly. |
| Next Available Slot (`Slot.find(...).sort({ date: 1, startTime: 1 })`) | `SORT -> FETCH` (`index: status_1`) | **`SORT -> FETCH`** (`examined: 27`, `keys: 30`, `index: hospitalId_1_date_1_status_1`) | In-memory `SORT` on `startTime` AND returns ALL future available slots instead of `1` earliest slot per hospital via `$group`. |
| Doctors Batch Lookup (`hospitalId: { $in: [...] }`) | `FETCH -> IXSCAN` (`hospitalId_1`, `examined: 3`) | `FETCH -> IXSCAN` (`hospitalId_1`, `examined: 3`) | Good index, but missing `specialty` / `consultationFee` filtering in query (`BUG-05`). |
| Detail Services Lookup (`hospitalId`) | `FETCH -> IXSCAN` (`hospitalId_1`, `examined: 3`) | `FETCH -> IXSCAN` (`hospitalId_1`, `examined: 3`) | Efficient index lookup. |

### 3. Browser Waterfall & Mobile Slow 4G Metrics (Playwright CDP Slow 4G)

| Metric | Demo Dataset | 1,000-Hospital Dataset | Observation / Root Cause |
| :--- | :---: | :---: | :--- |
| **`/discover` FCP (First Contentful Paint)** | **`11,088 ms`** | **`11,052 ms`** | Blocked by monolithic **`1,649,039 bytes` (`1.65 MB`)** entry script `index.js` (`8,320 ms` download alone on Slow 4G!). |
| **`/discover` DOMContentLoaded / Load** | `10,346 ms / 10,348 ms` | `10,347 ms / 10,348 ms` | No route-level lazy splitting in `App.jsx`. |
| **`/discover` Complete & Cards Rendered** | **`12,662 ms`** (`3` cards) | **`12,597 ms`** (`25` cards) | Above target; API call itself took only `244–250 ms`! Frontend bundle bloat is 95% of discovery latency. |
| **`/discover` Network Requests** | `15` requests (`1` API call `2.8 kB`, `1` `59 kB` JPEG image) | `15` requests (`1` API call `17.6 kB`, `1` `59 kB` JPEG image) | `hospital-login-bg.jpg` (`59 kB`) reused on every card; `notifications`/`appointments` i18n chunks fetched unnecessarily on guest `/discover`. |
| **`/hospital/:id` Ready & Waterfall** | `1,811 ms` (`16` requests, **sequential** API: `208 ms` + `175 ms`) | `1,786 ms` (`16` requests, **sequential** API: `194 ms` + `178 ms`) | Sequential `/slots` waits for `/hospitals/:id`; `/slots` returned empty `36 bytes` for doctor-only selection (`BUG-14`). |
| **Console Errors** | `4` WebSocket 404 errors | `3` WebSocket 404 errors | Unconditional Socket.IO polling/ws retry when WS endpoint is unavailable. |

---

## (d) Existing Seed Data — Gaps & Contradictions

Inspection of `backend/src/seeds/{seedDemoData,seedSuperAdminData,seedBulkSearch}.js` & local `medibridge` DB:
1. **Unconditional Destructive Purge & Missing Guard:** `seedDemoData.js` executes `deleteMany({})` on all 14 collections without verifying `DEMO_MODE=true` or matching a demo DB name. Also `seedDemoData` wipes records created by `seedSuperAdminData.js` (and lacks `isDemo: true` / `seedKey` for idempotent upsert or targeted demo reset).
2. **Tiny Dataset Volume:** Only `3` demo hospitals (+ `3` Super-Admin applications), `3` doctors, `3` patient accounts (`4` profiles), `2` active confirmed/reassignment appointments + `1` teleconsult, and `1` referral (`ACCEPTED`). Far below the target (`12–15` hospitals across types/locations/states including no-slots, stale update, pending, rejected, suspended; `40–60` doctors including unverified and on-leave; `15–20` patients; `120+` appointments across every status; referrals across all `11` statuses including a complete `CONSULT -> COMPLETED` journey).
3. **Hardcoded Frontend State Contradicting DB:** `PatientDashboardPage.jsx` (`24 Nov 2026`, `Dr. Sundar M`, `5` vault records), `DoctorPortalPage.jsx` (`Anitha K`, `Karthik S`, `6` confirmed), `SearchPage.jsx` (fake ratings `4.7`), and `HospitalDetailsPage.jsx` (fake `defaultSlots` and `?? 48` beds) inject synthetic state client-side rather than reading MongoDB.
4. **Hardcoded / Non-Relative Seed Dates in Frontend & SuperAdmin Seed:** Some UI fallbacks use static `'24 Nov 2026'`, whereas seed dates must compute relative to `Date.now()` cleanly (and never place `COMPLETED` in the future or overlap active slots for one profile).

---

## (e) Action Plan & Schema/Index Notes

1. **Schema & Index Extensions Needed (Non-destructive, additive only — check before running seed):**
   - Add `isDemo: { type: Boolean, default: false, index: true }` and `seedKey: { type: String, sparse: true, index: true }` across models so seed upserts idempotently and reset deletes ONLY `{ isDemo: true }` records.
   - Add `Hospital` metadata fields: `logoSvg`, `departments: [String]`, `facilities: [String]`, `rating` omitted (no fake ratings!), plus `bedCapacity.general.occupied` / `reserved` / `version` (supporting optimistic locking on bed updates) and `bedCapacity.icu.occupied` / `reserved` / `version`.
   - Add `Doctor` fields: `avatarSvg`, `isOnLeave` / schedule metadata cleanly aligned with `DoctorLeave`.
   - Add compound & text indexes (`Hospital` multi-field text + filter compound `{ isVerified: 1, approvalStatus: 1, accountStatus: 1, 'address.district': 1, type: 1 }`; `Slot` `{ hospitalId: 1, status: 1, date: 1, startTime: 1 }`; `Service` `{ hospitalId: 1, isActive: 1, specialty: 1, price: 1 }`).
2. **Execution Sequence:**
   - **Section 2 & 3:** Upgrade `seedDemoData.js`, `seedBulkSearch.js`, add `verifySeedIntegrity.js` & `docs/DEMO_ACCOUNTS.md` + `docs/DEMO_SCRIPT.md`, gate everything strictly with `DEMO_MODE=true` + DB name guard.
   - **Section 5 & 6:** Eliminate `createIndexes()` per request, add `$group` next-slot pipeline + text index + `type`/`specialty`/`availability`/`sortBy`/pagination + `60s` public list cache invalidated on hospital/bed/slot mutations; code-split all portal routes with `React.lazy()` in `App.jsx` + `300ms` debounce + `AbortController` + inline SVG hospital logos & ordered `HospitalDetailsPage` sections.
   - **Section 7, 8, 9, 10, 11:** Fix `BUG-01`..`BUG-16` (atomic direct `confirmBooking`, ownership checks on `cancel`/`reschedule`, `AdminController.getOverview` null check, wire all `components/admin/*` and `DoctorPortalPage` & `PatientDashboardPage` to real MongoDB APIs with zero hardcoded fallbacks), automate all 6 Cross-Portal Workflows + 100-parallel-slot-race test in Playwright & Jest.
   - **Section 12 & 13:** Re-run Section 5.1 post-fix benchmarks (demo & 1,000-hospital + Slow 4G mobile waterfall + audit), complete `docs/FINAL_REPORT.md` & update `docs/STATUS.md`.
