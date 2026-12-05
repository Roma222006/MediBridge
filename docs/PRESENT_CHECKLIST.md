# MediBridge Final Round - Presentation Readiness Checklist

## 1. Environment & Database Pre-Flight (30 Minutes Before Demo)
- Reset and reseed the designated demo database (`medibridge_demo`):
  ```powershell
  $env:DEMO_MODE="true"; node backend/src/seeds/seedDemoData.js --reset
  $env:DEMO_MODE="true"; node backend/src/seeds/seedSuperAdminData.js
  ```
- Verify seed integrity against `medibridge_demo`:
  ```powershell
  $env:DEMO_MODE="true"; node backend/src/seeds/verifySeedIntegrity.js
  ```
  Confirm `passed: true` and `errorCount: 0`.
- Verify live server health & warm backend cold start (`https://medibridge-ten-delta.vercel.app/health`).
- Verify `DEMO_MODE=true` is active ONLY against the `_demo`-suffixed database and never combined with `NODE_ENV=production` in production deployments.

## 2. Login Screen & 4-Role Sign-In Check (10 Minutes Before Demo)
- Open `https://medibridge-ten-delta.vercel.app/login` in a fresh Incognito/private window at `100%` browser zoom.
- Confirm:
  - Flat Pale Rose background, left-aligned single white login card (`420px`), `MediBridge` brand & subtitle unclipped.
  - Compact info banner reads `"Demonstration environment. All accounts and records are synthetic."`
  - Demo panel reads `"Demo accounts (synthetic data)"` with 4 role buttons (`Patient`, `Doctor`, `Hospital admin`, `Super-admin`) and muted MFA note below `"Super-admin"`.
  - No `"bypass"`, `"DEMO_MODE"`, or `"DEMO_LOGIN_SUCCESS"` strings appear anywhere on screen.
- Click through and verify all 4 roles on the live URL (`Patient -> Logout -> Doctor -> Logout -> Hospital Admin -> Logout -> Super-Admin -> Logout`), checking that `"Demonstration environment"` appears cleanly in the authenticated header.
- Keep a clean pre-recorded screen video backup of the complete 4-portal walkthrough ready offline in case venue Wi-Fi drops.

## 3. Live Demo Sequence & Proof Points
1. **Patient Portal (`/patient-dashboard` & `/discover`)**:
   - Proof Point 1: Atomic appointment booking across verified hospitals and instant Patient/Admin/Doctor synchronization (`Appointments` & `Health Vault`).
2. **Hospital Admin Portal (`/admin-console`)**:
   - Proof Point 2: Shared single-source-of-truth KPI metrics matching `Doctor Verification` (`Stage 1 Employment Confirmation`), `Departments`, `Leave & Cover`, and `Live Beds`.
3. **Doctor Portal (`/doctor-portal`)**:
   - Proof Point 3: Consent-gated Health Vault access (`Shared with me`), clinical consultation transition (`CONFIRMED -> IN_CONSULTATION -> COMPLETED`), and inter-hospital referral dispatch.
4. **Super-Admin Portal (`/admin-console?tab=platform`)**:
   - Proof Point 4: Multi-stage Medical Council Registration verification (`Stage 2`), append-only hash-verified Audit Logs, and strict tenant/role boundaries.
