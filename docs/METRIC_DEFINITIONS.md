# MediBridge — Canonical Metric Definitions (`Part 1.4` & `Part 2`)

All Hospital Admin Dashboard cards, Doctors/Departments lists, Operational Reports, and Super-Admin aggregates call the shared query builders in [backend/src/services/metricsService.js](file:///c:/Users/romar/Downloads/medibridge/backend/src/services/metricsService.js) and [backend/src/services/platformMetricsService.js](file:///c:/Users/romar/Downloads/medibridge/backend/src/services/platformMetricsService.js) using status constants from [backend/src/constants/statuses.js](file:///c:/Users/romar/Downloads/medibridge/backend/src/constants/statuses.js).

Every hospital metric enforces `hospitalId` via `resolveScopedHospitalId(req)` (never trusting client-supplied tenant IDs; returning `404` on foreign IDs).

| Metric | Source Collection | Exact Filter & Formula | Linked List / Page Filter |
| :--- | :--- | :--- | :--- |
| **Total Registered Doctors** | `Doctor` | `{ hospitalId, isActive: true }` (also tracks `{ hospitalId, isActive: false }` separately as `inactiveDoctors`) | `/admin-console?tab=doctors&stage=ALL` |
| **Verified Doctors (Registration Checked)** | `Doctor` | `{ hospitalId, isActive: true }` where `verificationStatus === 'VERIFIED'` OR `registrationCheckedAt != null` | `/admin-console?tab=doctors&stage=REGISTRATION_CHECKED` |
| **Employment Confirmed Only (Stage 2 Queue)** | `Doctor` | `{ hospitalId, isActive: true }` not verified, not rejected, and (`employmentConfirmedAt != null` OR `reviewStage === 'PLATFORM_STAGE'` OR `verificationStatus === 'UNDER_REVIEW'`) | `/admin-console?tab=doctors&stage=EMPLOYMENT_CONFIRMED` |
| **Awaiting Employment Confirmation (Stage 1)** | `Doctor` | `{ hospitalId, isActive: true }` not verified, not rejected, and not employment-confirmed (`SUBMITTED` / `PROFILE_INCOMPLETE` / `HOSPITAL_STAGE`) | `/admin-console?tab=doctors&stage=AWAITING_EMPLOYMENT` |
| **Pending Verifications (Total)** | `Doctor` | `awaitingEmploymentConfirmation + employmentConfirmedOnly` (both sub-counts exposed individually in detail breakdown) | `/admin-console?tab=doctors&stage=PENDING` |
| **Rejected / Suspended / Inactive Doctors** | `Doctor` | `rejected`: `{ hospitalId, verificationStatus: 'REJECTED' }`; `inactive`: `{ hospitalId, isActive: false }` | `/admin-console?tab=doctors&stage=REJECTED` |
| **Doctors Currently Available Today** | `Doctor` + `DoctorLeave` + `Slot` | Active doctors (`isActive: true`, `isOnDuty !== false`, bookable `VERIFIED` or `DEMO_NOT_VERIFIED`), NOT in `DoctorLeave` covering `todayIST` (`status: 'ACTIVE'`), AND either having `>= 1` `AVAILABLE` slot today or `availableDays` matching today's IST weekday. Never `total - pending`. | `/admin-console?tab=doctors&stage=AVAILABLE_TODAY` |
| **Doctors on Leave Today** | `DoctorLeave` | Distinct `doctorId` in `{ hospitalId, status: 'ACTIVE', startDate: { $lte: todayIST }, endDate: { $gte: todayIST } }` | `/admin-console?tab=leave-management` |
| **Active Departments** | `Hospital` + `Doctor` | Persisted active departments (`status === 'ACTIVE'`) derived/stored on hospital workspace + distinct assigned active doctor count per department | `/admin-console?tab=departments` |
| **Today's Appointments** | `Appointment` | `{ hospitalId, date: todayIST, status: { $ne: 'CANCELLED' } }` | `/admin-console?tab=appointments&view=today` |
| **Appointments by Status** | `Appointment` | Exact counts grouped by `Appointment.status` (`CONFIRMED`, `CHECKED_IN`, `IN_CONSULTATION`, `COMPLETED`, `CANCELLED`, `NO_SHOW`, `REASSIGNMENT_PENDING`, `RESCHEDULED`, `RESERVED`) — `PENDING` is forbidden | `/admin-console?tab=appointments&status=<STATUS>` |
| **Reported Beds (General & ICU)** | `BedReport` | Latest `BedReport` per `{ hospitalId }` via `bedService.getLatestBedSummary(hospitalId)`; `occupied = total - available`; staleness compared against `bed_stale_threshold_minutes` | `/admin-console?tab=beds` |
| **Pending Referrals** | `Referral` | `{ receivingHospitalId: hospitalId, status: { $in: ['SENT', 'RECEIVED', 'UNDER_REVIEW'] } }` | `/admin-console?tab=referrals` |
| **Pending Leave Requests** | `DoctorLeaveRequest` | `{ hospitalId, status: 'SUBMITTED' }` | `/admin-console?tab=leave-management` |
| **Recent Operational Activity** | `AuditLog` | `{ hospitalId }` sorted `{ timestamp: -1, _id: -1 }`, formatted through allow-listed `toAdminAuditLogDto` | `/admin-console?tab=audit` |
