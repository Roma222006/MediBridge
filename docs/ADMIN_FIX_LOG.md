# Hospital Admin Portal Fix Log

## Branch & Environment Setup (Phase 1)
- **Branch:** `fix/hospital-admin-portal` (created from `fix-super-admin` commit `b6e8879`)
- **Demo Database:** `mongodb://127.0.0.1:27017/medibridge_demo` (configured in `.env.demo`, `DEMO_MODE=true`, `SEED_BATCH=demo-v1`)
- **Production Database:** Untouched (`backend/.env` target `medibridge` never modified by seeds/tests)

## Pre-Change Database Backup
- **Timestamp:** 2026-12-05T00:57:26+05:30
- **Method:** BSON EJSON export across all 25 collections (`mongodump` binary not present in PATH)
- **Location:** `backups/medibridge_demo_20261205_pre_admin_fix` (25 collections, 335 documents; ignored via `.gitignore`)
- **Command:**
  ```powershell
  cd backend; node -e "const fs=require('fs'), path=require('path'); require('dotenv').config({path:'../.env.demo'}); const m=require('mongoose'); const {EJSON}=m.mongo.BSON; const outDir=path.resolve('../backups/medibridge_demo_20261205_pre_admin_fix'); fs.mkdirSync(outDir,{recursive:true}); m.connect(process.env.MONGODB_URI, {serverSelectionTimeoutMS:5000}).then(async()=>{ const cols=await m.connection.db.listCollections().toArray(); let total=0; for(const c of cols){ const docs=await m.connection.db.collection(c.name).find({}).toArray(); fs.writeFileSync(path.join(outDir, c.name+'.ejson.json'), EJSON.stringify(docs, {relaxed:false}, 2)); total+=docs.length; } console.log('Backed up', cols.length, 'collections,', total, 'docs to', outDir); await m.disconnect(); }).catch(e=>{ console.error(e); process.exit(1); });"
  ```

## Demo Guard Verification (Gate 1)
- Tightened `backend/src/utils/demoGuard.js` (`STRICT_DEMO_DB_REGEX = /_demo$/i`) so CLI runs of `seed:demo`, `demo:reset`, and `demo:age-beds` refuse any database not ending in `_demo` (including bare `medibridge`) and refuse execution unless `DEMO_MODE=true`.
- Added `scripts/demo-age-beds.js` (`npm run demo:age-beds`) and top-of-layout `DemoModeBanner` in `frontend/src/App.jsx` displaying `"Demonstration environment. Synthetic data."` whenever `demoMode === true`.
- Guard failure proofs:
  - `DEMO_MODE=true MONGODB_URI=mongodb://127.0.0.1:27017/medibridge node scripts/seed-demo.js` -> Exit `1` (`[DemoGuard] REFUSED: Target database "medibridge" does not match an allowed demo database pattern (must end with "_demo").`)
  - `DEMO_MODE=true MONGODB_URI=mongodb://127.0.0.1:27017/medibridge node scripts/demo-reset.js` -> Exit `1`
  - `DEMO_MODE=true MONGODB_URI=mongodb://127.0.0.1:27017/medibridge node scripts/demo-age-beds.js` -> Exit `1`
  - `DEMO_MODE=false MONGODB_URI=mongodb://127.0.0.1:27017/medibridge_demo node scripts/seed-demo.js` -> Exit `1` (`[DemoGuard] REFUSED: Seeding and resetting require DEMO_MODE=true in environment.`)

---

## Logical Fix Changelog
*(Updated progressively across Phases 1–12)*
- **Phase 1 (`fix(admin): safety scaffolding, strict _demo guard, demo:age-beds & DEMO banner`):** Created `fix/hospital-admin-portal`, took pre-change EJSON backup (`backups/medibridge_demo_20261205_pre_admin_fix`), hardened `demoGuard.js` (`_demo` suffix required for CLI runs), added `scripts/demo-age-beds.js`, added `DemoModeBanner` in `frontend/src/App.jsx` across 6 locales, created `docs/ADMIN_FIX_LOG.md`, updated `docs/STATUS.md`.
- **Phase 2 (`fix(admin): B-01..B-13 remove banned terms and false claims + CI test`):** Removed all `CERT-In`, `certified`, `PM-JAY`, `CMCHIS`, `CGHS`, `ABHA`, `State Health`, `Broadcast to 108`, `zero-divert`, `Life Saving`, and `"nearest trauma center"` references across `Navbar`, `Footer`/locales (`common`, `legal`, `auth`, `appointments`, `patient`, `hospitalAdmin`), `HospitalProfileView` (replaced hardcoded capabilities with real `/admin/services` tags), `HospitalSettingsView`, `ReportsAnalyticsView`, `AuditLogsView`, `CancellationReplacementView`, `DepartmentManagementView`, `BedManagementView`, `PatientDashboardPage`, `BookingReviewModal`, `formatters`, Mongoose models/seeds, and comments; added CI gate `backend/tests/banned-terms.test.js` (`19/19` tests + `2749/2749` i18n keys + `0` lint/claims errors).
- **Phase 3 (`fix(admin): P-01..P-09 explicit allow-listed admin DTOs and UI masking`):** Added `backend/src/utils/adminDto.js` (`toAdminHospitalDto`, `toAdminAppointmentDto`, `toAdminDoctorDto`, `toAdminLeaveRequestDto`, `toAdminReferralDto`, `toAdminAuditLogDto`, `toInitials`, `toAgeBand`, `maskActorLabel`); applied across `adminController.js`, `referralService.js`, and `referralController.js`; enforced read-only legal name/license/code on `PATCH /admin/hospital-profile` (`403 IDENTITY_FIELDS_READ_ONLY`) & `HospitalProfileView.jsx`; removed patient phone/gender/chief complaint, vitals columns/modals, clinical summary/diagnosis search, family relationship labels, and CSV PII across `AppointmentManagementView.jsx`, `ReferralManagementView.jsx`, `PatientCheckinView.jsx`, and 6-locale files; verified via `phase3_privacy_payload.test.js` (`1/1`), `doctor_module`, `final_round_fixes`, `demo_seed_gate`, `banned-terms`, `i18n:check` (`2749/2749`), `lint:i18n` (`0`), `test:claims` (`0`).
- **Phase 4 (`fix(admin): T-01..T-09 tenant guard 404 isolation, BedReports single truth, age formatting, warnings & toast cleanup`):** Added `BedReport` model & `bedService.js` (single source for `/admin/overview`, `/admin/beds`, and `searchService.updateBedCapacity`); locked `/admin/platform/overview` to `super_admin` (`403`), enforced `404` on foreign query/param/body IDs across doctors, appointments, beds, leaves, audits, slots, and referrals; added `422 INVALID_BED_COUNTS` validation, `AuditLog` `BED_REPORT_RECORDED` diffs, dynamic age formatter (`4 min`, `3 h`, `2 d 3 h`), stale banner (`demo:age-beds` integration), wired low-bed threshold warnings (`icuWarningThreshold`, `generalWarningBelowPct`), derived `DepartmentManagementView` doctor counts without hardcoded beds, committed `useAdminWorkspaceState` post-server-commit, and auto-cleared `AdminConsolePage` toast banner on navigation (`phase4_tenant_beds.test.js`, `module2_search`, `phase3_privacy_payload`, `banned-terms` `11/11`, `i18n:check` `2752/2752`, `lint:i18n` `0`).
