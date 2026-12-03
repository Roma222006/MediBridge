# MediBridge — Demonstration Accounts Guide (`DEMO_MODE=true`)

> **Security Rule:** Demo credentials, quick-login helpers, and the demo switcher UI are enabled **only** when `DEMO_MODE=true` is configured in the environment. No production credentials are stored in source code.

## Seed & Credential Provisioning
Run the idempotent seeder in a demo environment (never on a non-demo DB):

```powershell
$env:DEMO_MODE = "true"
$env:MONGODB_URI = "mongodb://127.0.0.1:27017/medibridge"
npm.cmd --prefix backend run seed
npm.cmd --prefix backend run seed:integrity
```

Optional environment overrides (defaults printed once by the seed script during seeding):
- `DEMO_SUPERADMIN_PASSWORD` (default dev seed: printed by `seedDemoData.js`)
- `DEMO_ADMIN_PASSWORD` (default dev seed: printed by `seedDemoData.js`)
- `DEMO_DOCTOR_PASSWORD` (default dev seed: printed by `seedDemoData.js`)
- `DEMO_PATIENT_PASSWORD` (default dev seed: printed by `seedDemoData.js`)

## Seeded Accounts by Portal Role (All Synthetic)

| Role | Name / Scope | Email | Seeded Data Included |
| :--- | :--- | :--- | :--- |
| **Super Admin** | Platform Governance (All Hospitals) | `superadmin@medibridge.org` | Pending/Under-Review/Rejected/Suspended hospitals, incidents, roles, system settings, audit logs |
| **Hospital Admin** | KMCH Coimbatore (`hosp_kmch`) | `admin.kmch@medibridge.org` | Beds, slots, services, pending doctor verifications, doctor leave events, intake referrals |
| **Hospital Admin** | PSG Medical (`hosp_psg`) | `admin.psg@medibridge.org` | Isolated PSG beds, doctors, services (no cross-tenant KMCH access) |
| **Hospital Admin** | Pollachi GH (`hosp_pollachi`) | `admin.pollachi@medibridge.org` | Rural hub doctors, stale telemetry state, outgoing referrals |
| **Doctor (City)** | Dr. M. Revathi (Cardiology, KMCH) | `dr.revathi@medibridge.org` | Schedule, teleconsult appointments, suggested reassignment target, 24h consented vault record |
| **Doctor (Leave)** | Dr. K. Sundaram (Cardiology, KMCH) | `dr.sundaram@medibridge.org` | Active leave tomorrow (`LV-...-DEMO`), 2 affected appointments, completed consultations |
| **Doctor (Rural)** | Dr. P. Arumugam (General Med, Pollachi GH) | `dr.arumugam@medibridge.org` | Rural consultations and cross-hospital referrals |
| **Doctor (Unverified)** | Dr. B. Priya Dharshini (SUBMITTED) | `dr.priya.unverified@medibridge.org` | Used to verify `403 DOCTOR_NOT_VERIFIED` safeguards |
| **Patient (Lead)** | Roma R (`self`, `Rengadurai K` parent, `Ananya R` child) | `roma.patient@medibridge.org` | Reassignment pending appointment, today teleconsult, health vault PDFs, active 24h consent |
| **Patient (Peer 1)** | Ragavi R | `ragavi.patient@medibridge.org` | Isolated account for Scenario 1 last-slot race & tenant isolation verification |
| **Patient (Peer 2)** | Rithika KP | `rithika.patient@medibridge.org` | Second patient impacted by `Dr. K. Sundaram` leave cascade |
| **Additional Seeded Patients** | `13` more accounts (`karthik.patient@medibridge.org`, `anitha.patient@medibridge.org`, ...) | See `seedDemoData.js` | Historical (`COMPLETED`, `NO_SHOW`, `CANCELLED`) & upcoming appointments |
| **Emergency Guest** | Zero-auth emergency access | `/emergency` (no login) | Live + offline cached 108/112 emergency hospital triage list |

## MFA / Dev Mode Note
- Admin accounts use signed JWT + `tokenVersion` revocation without separate OTP MFA in local demo mode. When `DEMO_MODE` is not `'true'`, `GET /api/v1/auth/demo-config` returns `{ demoMode: false }` and hides demo account switchers in the UI.
