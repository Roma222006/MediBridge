# MediBridge — Platform-Wide Data Synchronisation Audit (`Part 1`)

**Date:** 2026-12-05
**Branch:** `sync-enhancement` (created from `fix/hospital-admin-portal` `be656b1`)
**Backup Taken Before Any Change:** `backups/medibridge_demo_20261205_pre_sync` (26 collections, 337 documents)

---

## 1. Inspected Collections, Models, Services & Frontend State

### 1.1 MongoDB Collections & Mongoose Models
- `Hospital` ([Hospital.js](file:///c:/Users/romar/Downloads/medibridge/backend/src/models/Hospital.js)): `departments: [String]`, `workspaceData: Mixed`, `bedCapacity` (legacy fallback), `opdSchedule`, `cancellationWindowHours`, `enableTelemedicine`.
- `Doctor` ([Doctor.js](file:///c:/Users/romar/Downloads/medibridge/backend/src/models/Doctor.js)): single `hospitalId` (required ref `'Hospital'`), `specialty`, `department`, `verificationStatus`, `reviewStage`, `employmentConfirmedAt/By`, `registrationCheckedAt/By`, `isActive`, `isOnDuty`, `availableDays`, `scheduleConfig`.
- `Appointment` ([Appointment.js](file:///c:/Users/romar/Downloads/medibridge/backend/src/models/Appointment.js)): `hospitalId`, `doctorId`, `patientProfileId`, `serviceId`, `slotId`, `date`, `status`, `type`, `coveringForDoctorId`, `reassignmentDetails`.
- `DoctorLeave` ([DoctorLeave.js](file:///c:/Users/romar/Downloads/medibridge/backend/src/models/DoctorLeave.js)) & `DoctorLeaveRequest` ([DoctorLeaveRequest.js](file:///c:/Users/romar/Downloads/medibridge/backend/src/models/DoctorLeaveRequest.js)): `hospitalId`, `doctorId`, `coveringDoctorId`, `startDate`, `endDate`, `leaveType`, `status`, `recordedEventId`.
- `Referral` ([Referral.js](file:///c:/Users/romar/Downloads/medibridge/backend/src/models/Referral.js)), `BedReport` ([BedReport.js](file:///c:/Users/romar/Downloads/medibridge/backend/src/models/BedReport.js)), `Service`, `Slot`, `Notification`, `AuditLog`, `User`, `PatientProfile`, `HealthRecord`, `ConsentArtifact`.

---

## 2. Read-Only Database Evidence Queries & Results

### Query A — `medibridge_demo` (`demo-v1` current state)
- **Hospitals:** `8` total; `H1` = `Riverside Care Hospital` (`DEMO-LIC-0001`).
- **`H1.departments`:** `["Cardiology", "Neurology", "Orthopaedics", "Paediatrics"]`.
- **`H1.workspaceData.departments`:** `null` (not persisted in MongoDB; UI fell back to hardcoded array in `DepartmentManagementView.jsx`).
- **Doctors:** `12` total platform (`H1`: `5` — Meera `VERIFIED/COMPLETED`, Karthik/Lavanya/Rohan `DEMO_NOT_VERIFIED/PLATFORM_STAGE`, Ishita `SUBMITTED/HOSPITAL_STAGE`), `0` orphan doctors (`hospitalId == null`), `0` duplicate `regNumber`, `0` duplicate `email`, `0` duplicate `(name, hospitalId)`.
- **Leave Requests (`DoctorLeaveRequest`):** `1` across entire DB (`H1`, `-38d`, `RECORDED_BY_ADMIN`); `0` `SUBMITTED` pending requests and `0` `DECLINED` requests in demo DB.
- **Appointments (`H1`):** `COMPLETED: 22`, `CANCELLED: 5`, `CONFIRMED: 11` (`38` total).
- **BedReports (`H1`):** `6` rows (`180` total General / `22` available; `24` total ICU / `5` available).
- **Distinct Status Values:**
  - `Doctor.verificationStatus`: `["DEMO_NOT_VERIFIED", "SUBMITTED", "VERIFIED"]`
  - `Appointment.status`: `["CANCELLED", "COMPLETED", "CONFIRMED"]`
  - `DoctorLeaveRequest.status`: `["RECORDED_BY_ADMIN"]`
  - `Referral.status`: `["ACCEPTED", "COMPLETED", "EXPIRED", "SENT"]`

### Query B — `medibridge` (local non-demo database snapshot)
- **Hospitals:** `17` (`H1`: `Kovai Medical Center & Hospital (KMCH)`).
- **`H1.workspaceData.departments`:** `null`.
- **Doctors:** `49` total (`0` duplicates, `0` orphans). Distinct `verificationStatus`: `["DEMO_NOT_VERIFIED", "REJECTED", "SUBMITTED", "UNDER_REVIEW", "VERIFIED"]`.
- **Mis-bucketing Detected in `platformMetricsService.js:206`:** `allTime` reported `total: 49`, `registrationChecked: 9`, `awaitingRegistrationCheck: 1`, `awaitingEmploymentConfirmation: 39`, `rejected: 1` (`9 + 1 + 39 = 49` — the `1` `REJECTED` doctor was included inside `awaitingEmploymentConfirmation`).
- **Leave Requests (`DoctorLeaveRequest`):** **`0` rows** across all 17 hospitals (`h1LeaveReqsCount: 0`), while `DoctorLeave` had `1` row (`h1LeavesCount: 1`).

---

## 3. Root-Cause Diagnosis for Target Mismatches

| Issue | Confirmed Root Cause | Evidence / Location |
| :--- | :--- | :--- |
| **Dashboard vs Verification / Doctor Management Filter Drift** | `adminController.getOverview` filters `{ hospitalId, isActive: true }`, whereas `metricsService.computeHospitalReport` filters `{ hospitalId }` (including inactive doctors) and `platformMetricsService.computePractitionerStageMetrics` subtracted only `checked` & `awaitingRegCheck` from `total`, folding `REJECTED` doctors into `awaitingEmploymentConfirmation`. Also `getOverview` omitted `rejectedDoctors`, `inactiveDoctors`, and real `"doctorsCurrentlyAvailable"` (verified + active + on-duty + not on leave today + matching schedule today). | [adminController.js](file:///c:/Users/romar/Downloads/medibridge/backend/src/controllers/adminController.js), [metricsService.js](file:///c:/Users/romar/Downloads/medibridge/backend/src/services/metricsService.js), [platformMetricsService.js](file:///c:/Users/romar/Downloads/medibridge/backend/src/services/platformMetricsService.js) |
| **Department Management Fallback Mock & Fuzzy Matching** | `Hospital.workspaceData.departments` is `null` in both DBs. `DepartmentManagementView.jsx:42-47` initializes a hardcoded client-side default array (`dept-1..4` with H1 doctor names like `"Dr. Meera Raman"`), renders only when explicitly navigated (`?tab=departments`), uses substring matching (`d.includes(norm)`), lacks multi-department assignment support on `Doctor`, and allows deactivating a department that still has active doctors. | [DepartmentManagementView.jsx](file:///c:/Users/romar/Downloads/medibridge/frontend/src/components/admin/DepartmentManagementView.jsx) |
| **Leave Management Empty Pending / Declined Data & Conflict Metadata** | `seed-demo.js` seeded only 1 historical `-38d` `RECORDED_BY_ADMIN` cover leave in `H1` and `0` `SUBMITTED`/`DECLINED` leave requests; `seedDemoData.js` created a `DoctorLeave` without any `DoctorLeaveRequest`. `DoctorLeaveRequest` also lacks server-computed `daysCount` and live overlapping `CONFIRMED`/`IN_CONSULTATION` counts on list responses. | [scripts/seed-demo.js](file:///c:/Users/romar/Downloads/medibridge/scripts/seed-demo.js), [DoctorLeaveRequest.js](file:///c:/Users/romar/Downloads/medibridge/backend/src/models/DoctorLeaveRequest.js) |
| **Duplicate / Disconnected Legacy Files & Missing Status Constants** | `DoctorVerificationView.jsx` and `PatientCheckinView.jsx` remain unmounted legacy files on disk after Phases 5 & 6 consolidation. Status literals (`SUBMITTED`, `UNDER_REVIEW`, `CONFIRMED`, `RECORDED_BY_ADMIN`, `SENT`, etc.) are repeated without one shared backend+frontend constants file. | `frontend/src/components/admin/DoctorVerificationView.jsx`, `frontend/src/components/admin/PatientCheckinView.jsx` |
| **Appointment Search/Sort/Pagination & Privacy Alignment** | `getAppointments` lacks server-side `total`/`page`/`limit` metadata, `sort` controls, and department filter; indexes on `(hospitalId, doctorId, date)` / `(hospitalId, date, status)` can be sharpened. (**Important fixed rule**: patient names in admin DTOs stay masked as `initials + age band` per Privacy Gate `P-01` & `phase3_privacy_payload.test.js` — never expose raw patient phone/PII in admin endpoints.) | [adminController.js](file:///c:/Users/romar/Downloads/medibridge/backend/src/controllers/adminController.js), [adminDto.js](file:///c:/Users/romar/Downloads/medibridge/backend/src/utils/adminDto.js), [Appointment.js](file:///c:/Users/romar/Downloads/medibridge/backend/src/models/Appointment.js) |
| **Cross-Portal Query Invalidation & Focus Refetch** | Frontend portals poll or listen ad-hoc; no central `syncBus` triggers instant refetch of sibling tabs on route entry, window focus, or cross-portal mutations (e.g. doctor confirmation, leave approval, booking, department reassignment). | [AdminConsolePage.jsx](file:///c:/Users/romar/Downloads/medibridge/frontend/src/pages/AdminConsolePage.jsx), [DoctorPortalPage.jsx](file:///c:/Users/romar/Downloads/medibridge/frontend/src/pages/DoctorPortalPage.jsx), [PatientDashboardPage.jsx](file:///c:/Users/romar/Downloads/medibridge/frontend/src/pages/PatientDashboardPage.jsx) |
| **UI Hex Tokens & Mobile `< 44px` / Drawer Focus** | ~306 inline hex color strings exist inside `frontend/src/components/admin/*.jsx` outside [tokens.css](file:///c:/Users/romar/Downloads/medibridge/frontend/src/styles/tokens.css). Mobile header/table action buttons (`min-height: 32px` overrides in `main.css`) and sidebar drawer lack Escape/focus-trap/focus-restore polish and multi-viewport `360/390/768/1024/1440` automated assertions. | [main.css](file:///c:/Users/romar/Downloads/medibridge/frontend/src/styles/main.css), [Sidebar.jsx](file:///c:/Users/romar/Downloads/medibridge/frontend/src/components/Sidebar.jsx), `frontend/src/components/admin/*.jsx` |

---

## 4. Duplicate Doctors Report (Read-Only)
- Query on `Doctor` for duplicate `regNumber`, duplicate `User.email`, and duplicate `(name, hospitalId)`:
  - **`medibridge_demo`:** `0` duplicates (`12` unique doctors across `H1..H5`, `0` orphans).
  - **`medibridge`:** `0` duplicates (`49` unique doctors, `0` orphans).
- `regNumber` and `userId` already carry unique indexes on `Doctor`; no destructive cleanup or merge is required.
