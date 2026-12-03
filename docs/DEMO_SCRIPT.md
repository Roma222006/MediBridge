# MediBridge — Scripted Demonstration Scenarios

All demonstration records are synthetic (`isDemo: true`), use fictional doctor/hospital registration identifiers (`Demo, not verified`), and use IST dates computed relative to seed execution time.

> **Precondition:** Start with a seeded demo DB (`$env:DEMO_MODE="true"; node backend/src/seeds/seedDemoData.js`).

---

## Scenario 1: Last-Slot Atomic Race Condition Between Two Patients
- **Entities Seeded:** Tomorrow `11:30–12:00` slot (`seedKey: slot_race_revathi`) with `Dr. M. Revathi` (`Cardiology`) at **Kovai Medical Center & Hospital (KMCH)**.
- **Step-by-step Walkthrough:**
  1. Log in as **Roma R** (`roma.patient@medibridge.org`) in Browser Window A and **Ragavi R** (`ragavi.patient@medibridge.org`) in Browser Window B.
  2. Both navigate to `/discover` -> **KMCH** -> `Dr. M. Revathi` -> tomorrow's `11:30` slot.
  3. Trigger booking confirmation concurrently: one patient receives `201 Created` (`CONFIRMED`, `MB-YYYYMMDD-...`) and the second receives `409 Conflict (SLOT_TAKEN)` with zero orphan appointments in MongoDB.

## Scenario 2: Doctor Leave Cascade Affecting Two Patients
- **Entities Seeded:** `DoctorLeave` (`leave_sundaram_demo`) for `Dr. K. Sundaram` tomorrow, blocking slots `09:30` and `10:00`, affecting **Rengadurai K (Father)** (`appt_leave_1`) and **Rithika KP** (`appt_leave_2`), both in `REASSIGNMENT_PENDING`. Peer replacement slot `10:30` with `Dr. M. Revathi` (`slot_revathi_suggested`) is suggested.
- **Step-by-step Walkthrough:**
  1. Log in as **Roma R** -> `/patient-dashboard` -> Pending Reassignment banner shows `Dr. K. Sundaram` leave reason and suggested `Dr. M. Revathi` slot.
  2. Resolve via `POST /api/v1/reassignments/:appointmentId/resolve` (Suggested Doctor or Same Doctor Future Date `nextWeekStr`). The new slot is reserved **before** the old slot is released; status moves to `CONFIRMED`.

## Scenario 3: Rural-to-City Referral Lifecycle (`Consult -> Completed`)
- **Entities Seeded:** Referrals in all `11` supported statuses (`SENT`, `RECEIVED`, `UNDER_REVIEW`, `ACCEPTED`, `PATIENT_NOTIFIED`, `ARRIVED`, `COMPLETED`, `REJECTED` with 3 alternative verified hospitals, `WITHDRAWN`, `EXPIRED`, `TRANSFERRED`). Includes `REF-...-DEMO` (`Pollachi GH -> KMCH`, Cardiology, `ACCEPTED`) and a full `COMPLETED` journey (`sentToReceivedMinutes: 120`, `arrivalToCompletionMinutes: 60`) linked to an initial consultation.
- **Step-by-step Walkthrough:**
  1. Log in as `dr.arumugam@medibridge.org` (Pollachi GH) -> dispatch referral to KMCH Cardiology -> `/referrals`.
  2. Receiving hospital admin (`admin.kmch@medibridge.org`) receives & reviews -> accepts -> patient confirms arrival (`PATIENT_NOTIFIED`) -> `ARRIVED` -> `COMPLETED`.

## Scenario 4: 24-Hour Ephemeral Vault Consent & Instant Revocation
- **Entities Seeded:** Synthetic PDF `Cardiac MRI Contrast Assessment (Synthetic)` owned by Roma for `Rengadurai K (Father)` (`vault_roma_father_mri`), with active 24h `ConsentArtifact` (`consent_roma_father_24h`) granted to `Dr. M. Revathi`.
- **Step-by-step Walkthrough:**
  1. Log in as `dr.revathi@medibridge.org` -> Health Vault tab -> views consented record with dynamic watermark and `VIEW_METADATA` audit log entry.
  2. Log in as `roma.patient@medibridge.org` -> Health Vault tab -> click **Revoke Access** -> Doctor's subsequent access or download returns `403 CONSENT_REQUIRED_OR_REVOKED`, and real-time `consent_revoked` socket event closes active viewer.

## Scenario 5: MRI Specialty Search Across Three Distinct Hospital States
- **Entities Seeded:** Query `specialty=Radiology` / `serviceQuery=MRI`:
  1. **Kovai Medical Center & Hospital (KMCH):** 3T MRI (`Rs. 6,500`), **2 open slots today (`14:00`, `15:00`)**, fresh telemetry (`< 10m`).
  2. **PSG Institute of Medical Sciences & Research:** 1.5T MRI (`Rs. 4,800`), **0 available slots** (`No open MRI slots today` state — UI does not fabricate fake slots).
  3. **Kongu District Headquarters Government Hospital (Pollachi):** 1.5T MRI Screening (`Rs. 2,200`), **stale availability (> 3.5 hours old)** clearly badged on card and detail view.
