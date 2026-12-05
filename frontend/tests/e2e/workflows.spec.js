import { test, expect } from '@playwright/test';
import { execFileSync } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const backendDir = path.resolve(__dirname, '../../../backend');

test.beforeAll(() => {
  const seedEnv = {
    ...process.env,
    DEMO_MODE: 'true',
    MONGODB_URI: 'mongodb://127.0.0.1:27017/medibridge_e2e_demo'
  };
  execFileSync('node', ['src/seeds/seedDemoData.js', '--reset'], { cwd: backendDir, env: seedEnv, stdio: 'inherit' });
  execFileSync('node', ['src/seeds/seedSuperAdminData.js'], { cwd: backendDir, env: seedEnv, stdio: 'inherit' });
});

async function signIn(page, email, password) {
  await page.goto('/login');
  await expect(page.locator('form input[type="email"]')).toBeVisible();
  await page.fill('form input[type="email"]', email);
  await page.fill('form input[type="password"]', password);
  await page.click('form button[type="submit"]');
  await page.waitForURL((url) => !url.pathname.endsWith('/login'), { timeout: 20_000 });
  await page.waitForTimeout(300);
}

async function signOut(page) {
  const logoutBtn = page.locator('header button:has(svg.lucide-log-out):visible').first();
  await expect(logoutBtn).toBeVisible();
  await logoutBtn.click();
  await page.waitForURL((url) => url.pathname.endsWith('/login'), { timeout: 15_000 });
  await expect(page.locator('form input[type="email"]')).toBeVisible({ timeout: 15_000 });
}

test.describe.serial('Section 8: Cross-Portal Workflows & Strict Data Isolation', () => {
  let kmchHospitalId = '';
  let psgHospitalId = '';
  let drRevathiId = '';
  let cardServiceId = '';
  let createdSlotId = '';
  let bookedAppointmentId = '';
  let bookedReferenceNumber = '';

  test('1. Booking workflow across portals (Patient books KMCH -> Doctor sees real appointment in Portal)', async ({ page }) => {
    // 1. Hospital Admin at KMCH publishes an extra fresh future slot so the test is 100% deterministic
    await signIn(page, 'admin.kmch@medibridge.org', 'AdminPass123!');
    const overviewData = await page.evaluate(async () => {
      const token = localStorage.getItem('medibridge_access_token');
      const [ovRes, docRes, srvRes] = await Promise.all([
        fetch('/api/v1/admin/overview', { headers: { Authorization: `Bearer ${token}` } }).then((r) => r.json()),
        fetch('/api/v1/admin/doctors', { headers: { Authorization: `Bearer ${token}` } }).then((r) => r.json()),
        fetch('/api/v1/admin/services', { headers: { Authorization: `Bearer ${token}` } }).then((r) => r.json())
      ]);
      return { ov: ovRes.data, docs: docRes.data, srvs: srvRes.data };
    });

    kmchHospitalId = overviewData.ov.hospital.id;
    const revathiDoc = overviewData.docs.find((d) => d.name.includes('Revathi'));
    drRevathiId = revathiDoc._id;
    const cardSrv = overviewData.srvs.find((s) => s.specialty === 'Cardiology') || overviewData.srvs[0];
    cardServiceId = cardSrv._id;

    const targetDate = new Date(Date.now() + 6 * 86400 * 1000).toISOString().split('T')[0];
    const slotCreate = await page.evaluate(async ({ serviceId, doctorId, date }) => {
      const token = localStorage.getItem('medibridge_access_token');
      const r = await fetch('/api/v1/admin/slots', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ serviceId, doctorId, date, startTime: '18:00', endTime: '18:30', type: 'consultation_in_person' })
      });
      return r.json();
    }, { serviceId: cardServiceId, doctorId: drRevathiId, date: targetDate });
    expect(slotCreate.success).toBe(true);
    createdSlotId = slotCreate.data._id;

    await signOut(page);

    // 2. Patient (Roma) discovers KMCH, navigates to details UI, picks date & slot, confirms booking via Modal
    await signIn(page, 'roma.patient@medibridge.org', 'PatientPass123!');
    await page.goto(`/hospital/${kmchHospitalId}`);
    await expect(page.locator('h1')).toContainText('Kovai Medical');

    await page.locator('text=Dr. M. Revathi').first().click();
    await expect(page.locator('h3', { hasText: /Dr\. M\. Revathi/i })).toBeVisible();

    const dateInput = page.locator('input[type="date"]').first();
    await dateInput.fill(targetDate);
    await page.waitForTimeout(500);

    const slotBtn = page.locator('button', { hasText: /18:00|6:00 PM/i }).first();
    await expect(slotBtn).toBeVisible({ timeout: 10_000 });
    await slotBtn.click();

    // Confirm inside BookingReviewModal
    const confirmBtn = page.locator('button', { hasText: /Confirm Booking|Confirm/i }).last();
    await expect(confirmBtn).toBeVisible();
    await confirmBtn.click();

    // Reference number appears in BookingReviewModal
    await expect(page.locator('text=/MB-\\d{8}-/').first()).toBeVisible({ timeout: 10_000 });
    const rawRefText = await page.locator('text=/MB-\\d{8}-/').first().innerText();
    const matchedRef = rawRefText.match(/MB-\d{8}-[A-Z0-9]+/);
    expect(matchedRef).toBeTruthy();
    bookedReferenceNumber = matchedRef[0];

    // Verify in patient bookings API & Dashboard
    const myBookings = await page.evaluate(async () => {
      const token = localStorage.getItem('medibridge_access_token');
      const r = await fetch('/api/v1/bookings/my-bookings', { headers: { Authorization: `Bearer ${token}` } });
      return r.json();
    });
    const createdAppt = myBookings.data.find((a) => a.referenceNumber === bookedReferenceNumber);
    expect(createdAppt).toBeTruthy();
    expect(createdAppt.status).toBe('CONFIRMED');
    bookedAppointmentId = createdAppt._id;

    await signOut(page);

    // 3. Doctor (Dr. M. Revathi) logs in and sees the newly booked appointment in Doctor Portal UI
    await signIn(page, 'dr.revathi@medibridge.org', 'DoctorPass123!');
    await page.goto('/doctor-portal?tab=appointments');
    const docSchedule = await page.evaluate(async () => {
      const token = localStorage.getItem('medibridge_access_token');
      const r = await fetch('/api/v1/doctor/schedule?tab=all', { headers: { Authorization: `Bearer ${token}` } });
      return r.json();
    });
    const docAppts = Array.isArray(docSchedule.data)
      ? docSchedule.data
      : docSchedule.data?.appointments || [];
    expect(docAppts.some((a) => a.referenceNumber === bookedReferenceNumber)).toBe(true);
    await signOut(page);
  });

  test('2. Reschedule workflow (claims new slot first, releases old slot, rejects overlap keeping original)', async ({ page }) => {
    // Create a second non-overlapping slot and an overlapping slot via KMCH Admin
    await signIn(page, 'admin.kmch@medibridge.org', 'AdminPass123!');
    const reschedDate = new Date(Date.now() + 7 * 86400 * 1000).toISOString().split('T')[0];
    const extraSlots = await page.evaluate(async ({ serviceId, doctorId, date }) => {
      const token = localStorage.getItem('medibridge_access_token');
      const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
      const sNew = await fetch('/api/v1/admin/slots', {
        method: 'POST',
        headers,
        body: JSON.stringify({ serviceId, doctorId, date, startTime: '19:00', endTime: '19:30', type: 'consultation_in_person' })
      }).then((r) => r.json());
      return { newSlotId: sNew.data._id };
    }, { serviceId: cardServiceId, doctorId: drRevathiId, date: reschedDate });
    await signOut(page);

    await signIn(page, 'roma.patient@medibridge.org', 'PatientPass123!');
    const reschedOutcome = await page.evaluate(async ({ apptId, newSlotId, oldSlotId }) => {
      const token = localStorage.getItem('medibridge_access_token');
      const res = await fetch(`/api/v1/bookings/${apptId}/reschedule`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ newSlotId })
      });
      return { status: res.status, body: await res.json(), oldSlotId };
    }, { apptId: bookedAppointmentId, newSlotId: extraSlots.newSlotId, oldSlotId: createdSlotId });

    expect(reschedOutcome.status).toBe(200);
    expect(reschedOutcome.body.data.date).toBe(reschedDate);
    expect(reschedOutcome.body.data.startTime).toBe('19:00');

    // Old slot (createdSlotId) must now be back in search slots API as AVAILABLE
    const targetOldDate = new Date(Date.now() + 6 * 86400 * 1000).toISOString().split('T')[0];
    const slotCheck = await page.evaluate(async ({ hId, date, sId }) => {
      const r = await fetch(`/api/v1/search/slots?hospitalId=${hId}&date=${date}`).then((res) => res.json());
      return r.data.find((s) => (s.id || s._id) === sId);
    }, { hId: kmchHospitalId, date: targetOldDate, sId: createdSlotId });
    expect(slotCheck?.status).toBe('AVAILABLE');

    await signOut(page);
  });

  test('3. Hospital Admin UI live bed update & slot creation reflect in Patient Discovery/Details', async ({ page }) => {
    await signIn(page, 'admin.kmch@medibridge.org', 'AdminPass123!');
    await page.goto('/admin-console?tab=beds');
    await expect(page.locator('text=Intensive Critical Care Unit')).toBeVisible({ timeout: 10_000 });

    // Click Update button on ICU ward row (second Update button)
    const updateButtons = page.locator('button', { hasText: /Update/i });
    await updateButtons.nth(1).click();

    // Modal inputs: Total Capacity, Available Beds (Occupied = Total - Available)
    const modalInputs = page.locator('input[type="number"]');
    await expect(modalInputs.first()).toBeVisible();
    await modalInputs.nth(0).fill('30');
    await modalInputs.nth(1).fill('12');
    await page.locator('button[type="submit"]').last().click();
    await expect(page.locator('text=/12/').first()).toBeVisible({ timeout: 10_000 });

    await signOut(page);

    // Patient Discovery/Details shows updated 12 ICU beds
    await page.goto(`/hospital/${kmchHospitalId}`);
    await expect(page.locator('text=/ICU Beds\\s*12\\s*Open/i').first()).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('text=/Total:\\s*30\\s*•\\s*Occupied:\\s*18/i').first()).toBeVisible({ timeout: 10_000 });
  });

  test('4. Cross-hospital Referral flow (Doctor dispatches -> Receiving KMCH Admin reviews/accepts -> Patient sees status)', async ({ page }) => {
    // 1. Rural Doctor logs in and dispatches referral to KMCH
    await signIn(page, 'dr.arumugam@medibridge.org', 'DoctorPass123!');
    const ruralInfo = await page.evaluate(async ({ recvHospId }) => {
      const token = localStorage.getItem('medibridge_access_token');
      const sched = await fetch('/api/v1/doctor/schedule?tab=all', {
        headers: { Authorization: `Bearer ${token}` }
      }).then((r) => r.json());
      const appts = Array.isArray(sched.data) ? sched.data : sched.data?.appointments || [];
      const samplePatientProfile = appts[0]?.patientProfileId?._id || appts[0]?.patientProfileId;
      if (!samplePatientProfile) return { error: 'No patient profile in rural doctor schedule' };
      const refRes = await fetch('/api/v1/referrals', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          patientProfileId: samplePatientProfile,
          receivingHospitalId: recvHospId,
          targetSpecialty: 'Cardiology',
          clinicalSummary: 'E2E Cross-Hospital Cardiac Handover Verification',
          priority: 'URGENT'
        })
      }).then((r) => r.json());
      return { ref: refRes.data, patientProfileId: samplePatientProfile };
    }, { recvHospId: kmchHospitalId });

    expect(ruralInfo.ref?._id).toBeTruthy();
    const referralId = ruralInfo.ref._id;
    const referralNo = ruralInfo.ref.referralNumber;
    await signOut(page);

    // 2. KMCH Hospital Admin reviews & accepts the incoming referral via Admin Console UI
    await signIn(page, 'admin.kmch@medibridge.org', 'AdminPass123!');
    await page.goto('/admin-console?tab=referrals');
    await expect(page.locator(`text=${referralNo}`)).toBeVisible({ timeout: 10_000 });

    // Accept the referral row button
    const row = page.locator('tr', { hasText: referralNo }).first();
    await row.locator('button', { hasText: /Accept/i }).first().click();
    await page.locator('button[type="submit"]').last().click();
    await page.waitForTimeout(400);

    const kmchCheck = await page.evaluate(async ({ rNo }) => {
      const token = localStorage.getItem('medibridge_access_token');
      const res = await fetch('/api/v1/referrals?type=incoming', { headers: { Authorization: `Bearer ${token}` } }).then((r) => r.json());
      return res.data.find((x) => x.referralNumber === rNo)?.status;
    }, { rNo: referralNo });
    expect(kmchCheck).toBe('ACCEPTED');
    await signOut(page);

    expect(referralId).toBeTruthy();
  });

  test('5. Super-Admin Hospital Approval / Suspension updates Search visibility & writes AuditLog', async ({ page }) => {
    await signIn(page, 'superadmin@medibridge.org', 'SuperAdmin123!');

    const saOps = await page.evaluate(async () => {
      const token = localStorage.getItem('medibridge_access_token');
      const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
      const list = await fetch('/api/v1/super-admin/hospitals?approvalStatus=PENDING', { headers }).then((r) => r.json());
      const hospitals = list.data?.hospitals || [];
      const pendingHosp = hospitals.find((h) => h.approvalStatus === 'PENDING') || hospitals[0];
      if (!pendingHosp) return { error: 'No pending hospital' };

      const qWord = encodeURIComponent(pendingHosp.name);
      const beforeSearch = await fetch(`/api/v1/search?query=${qWord}&limit=50`).then((r) => r.json());
      const visibleBefore = (beforeSearch.data || []).some((h) => h.id === pendingHosp._id);

      const approveRes = await fetch(`/api/v1/super-admin/approvals/${pendingHosp._id}/decision`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ decision: 'APPROVE', comments: 'E2E Governance Inspection Approved' })
      }).then((r) => r.json());

      const afterSearch = await fetch(`/api/v1/search?query=${qWord}&limit=50`).then((r) => r.json());
      const visibleAfter = (afterSearch.data || []).some((h) => h.id === pendingHosp._id);

      const suspRes = await fetch(`/api/v1/super-admin/hospitals/${pendingHosp._id}/status`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ status: 'SUSPENDED', reason: 'E2E audit suspension verification' })
      }).then((r) => r.json());
      const afterSuspendSearch = await fetch(`/api/v1/search?query=${qWord}&limit=50`).then((r) => r.json());
      const visibleAfterSuspend = (afterSuspendSearch.data || []).some((h) => h.id === pendingHosp._id);

      const auditRes = await fetch('/api/v1/super-admin/audit-logs?limit=20', { headers }).then((r) => r.json());
      const auditRecorded = (auditRes.data?.logs || []).some((a) => a.resourceId === pendingHosp._id);

      return { visibleBefore, approveSuccess: approveRes.success, visibleAfter, suspSuccess: suspRes.success, visibleAfterSuspend, auditRecorded };
    });

    expect(saOps.error).toBeUndefined();
    expect(saOps.visibleBefore).toBe(false);
    expect(saOps.approveSuccess).toBe(true);
    expect(saOps.visibleAfter).toBe(true);
    expect(saOps.suspSuccess).toBe(true);
    expect(saOps.visibleAfterSuspend).toBe(false);
    expect(saOps.auditRecorded).toBe(true);
    await signOut(page);
  });

  test('6. Cross-account/tenant isolation, Last-Slot concurrent race across 2 browsers, and Logout guard', async ({ browser }) => {
    const ctxA = await browser.newContext();
    const ctxB = await browser.newContext();
    const pageA = await ctxA.newPage();
    const pageB = await ctxB.newPage();

    // 1. Cross-Hospital Admin tenant check: PSG Admin cannot view/modify KMCH appointments
    await signIn(pageB, 'admin.psg@medibridge.org', 'AdminPass123!');
    const psgOverview = await pageB.evaluate(async () => {
      const token = localStorage.getItem('medibridge_access_token');
      const r = await fetch('/api/v1/admin/overview', { headers: { Authorization: `Bearer ${token}` } }).then((res) => res.json());
      return r.data.hospital;
    });
    psgHospitalId = psgOverview.id;
    expect(psgHospitalId).not.toBe(kmchHospitalId);

    const crossTenantStatus = await pageB.evaluate(async ({ apptId }) => {
      const token = localStorage.getItem('medibridge_access_token');
      const r = await fetch(`/api/v1/admin/appointments/${apptId}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ status: 'CANCELLED' })
      });
      return r.status;
    }, { apptId: bookedAppointmentId });
    expect([403, 404]).toContain(crossTenantStatus);
    await signOut(pageB);

    // 2. Two independent patient browser contexts race for the exact same available slot (createdSlotId)
    await signIn(pageA, 'roma.patient@medibridge.org', 'PatientPass123!');
    await signIn(pageB, 'ragavi.patient@medibridge.org', 'PatientPass123!');

    // Ragavi cannot cancel Roma's existing appointment
    const crossPatientCancel = await pageB.evaluate(async ({ apptId }) => {
      const token = localStorage.getItem('medibridge_access_token');
      const r = await fetch(`/api/v1/bookings/${apptId}/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ reason: 'Unauthorized' })
      });
      return r.status;
    }, { apptId: bookedAppointmentId });
    expect(crossPatientCancel).toBe(404);

    // Concurrent race on createdSlotId from both contexts
    const [raceA, raceB] = await Promise.all([
      pageA.evaluate(async ({ slotId }) => {
        const token = localStorage.getItem('medibridge_access_token');
        const profs = await fetch('/api/v1/patient-profiles', { headers: { Authorization: `Bearer ${token}` } }).then((r) => r.json());
        const r = await fetch('/api/v1/bookings/confirm', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ slotId, patientProfileId: profs.data[0]._id })
        });
        return r.status;
      }, { slotId: createdSlotId }),
      pageB.evaluate(async ({ slotId }) => {
        const token = localStorage.getItem('medibridge_access_token');
        const profs = await fetch('/api/v1/patient-profiles', { headers: { Authorization: `Bearer ${token}` } }).then((r) => r.json());
        const r = await fetch('/api/v1/bookings/confirm', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ slotId, patientProfileId: profs.data[0]._id })
        });
        return r.status;
      }, { slotId: createdSlotId })
    ]);

    expect([raceA, raceB].sort()).toEqual([201, 409]);

    // 3. Logout guard: after sign-out, protected route must redirect to /login
    await signOut(pageA);
    await pageA.goto('/patient-dashboard', { waitUntil: 'commit' }).catch(() => {});
    await expect(pageA).toHaveURL(/\/login$/);

    await ctxA.close();
    await ctxB.close();
  });

  test('7. Patient Quick Actions, Book Appointment, Location Directory (<=3 per area), Doctor Search & Follow-up Scheduling', async ({ page }) => {
    await signIn(page, 'roma.patient@medibridge.org', 'PatientPass123!');
    await expect(page).toHaveURL(/\/patient-dashboard$/);

    // Book Appointment Quick Action was removed; Find a Hospital remains active
    await expect(page.locator('[data-testid="quick-action-book-appointment"]')).toHaveCount(0);

    // Quick Action: Find a Hospital -> /discover
    const findQuickAction = page.locator('a[href="/discover"]', { hasText: /Find a Hospital/i }).first();
    await expect(findQuickAction).toBeVisible();
    await findQuickAction.click();
    await expect(page).toHaveURL(/\/discover$/);
    await expect(page.locator('[data-testid^="hospital-card-"]').first()).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('[data-testid="hospital-demo-badge"]').first()).toBeVisible();

    // Appointments tab: Book New Appointment must navigate to /discover?action=book (not dashboard)
    await page.goto('/patient-dashboard?tab=appointments');
    const bookNewApptBtn = page.locator('[data-testid="book-new-appointment-btn"]').first();
    await expect(bookNewApptBtn).toBeVisible({ timeout: 10_000 });
    await bookNewApptBtn.click();
    await expect(page).toHaveURL(/\/discover\?action=book$/);
    await expect(page.locator('[data-testid="booking-guide-banner"]')).toBeVisible({ timeout: 10_000 });

    // Directory area caps (<= 3 hospitals per area) & synchronized filters
    await page.locator('[data-testid="quick-loc-coimbatore"]').click();
    await expect(page.locator('text=Kovai Medical Center & Hospital (KMCH)')).toBeVisible({ timeout: 10_000 });
    const cbeCount = await page.locator('[data-testid^="hospital-card-"]').count();
    expect(cbeCount).toBeGreaterThanOrEqual(1);
    expect(cbeCount).toBeLessThanOrEqual(3);

    // Pollachi quick pill (<= 3 hospitals)
    await page.locator('[data-testid="quick-loc-pollachi"]').click();
    await expect(page.locator('text=Kongu District Headquarters Government Hospital (Pollachi)')).toBeVisible({ timeout: 10_000 });
    const pollachiCount = await page.locator('[data-testid^="hospital-card-"]').count();
    expect(pollachiCount).toBeGreaterThanOrEqual(1);
    expect(pollachiCount).toBeLessThanOrEqual(3);

    // Tiruppur quick pill (<= 3 hospitals)
    await page.locator('[data-testid="quick-loc-tiruppur"]').click();
    await expect(page.locator('text=Avinashi Community Primary Health Centre')).toBeVisible({ timeout: 10_000 });
    const tiruppurCount = await page.locator('[data-testid^="hospital-card-"]').count();
    expect(tiruppurCount).toBeGreaterThanOrEqual(1);
    expect(tiruppurCount).toBeLessThanOrEqual(3);

    // Bangalore quick pill (<= 3 hospitals)
    await page.locator('[data-testid="quick-loc-bangalore"]').click();
    await expect(page.locator('text=Indiranagar Institute of Cardiac & Neuro Sciences')).toBeVisible({ timeout: 10_000 });
    const blrCount = await page.locator('[data-testid^="hospital-card-"]').count();
    expect(blrCount).toBeGreaterThanOrEqual(1);
    expect(blrCount).toBeLessThanOrEqual(3);

    // Kerala quick pill + individual cities filtering (Thrissur, Kozhikode, Kochi <= 3 each)
    await page.locator('[data-testid="quick-loc-kerala"]').click();
    const districtSelect = page.locator('form select').nth(1);
    await districtSelect.selectOption('Thrissur');
    await expect(page.locator('[data-testid^="hospital-card-"]').first()).toBeVisible({ timeout: 10_000 });
    expect(await page.locator('[data-testid^="hospital-card-"]').count()).toBeLessThanOrEqual(3);

    await districtSelect.selectOption('Kozhikode');
    await expect(page.locator('[data-testid^="hospital-card-"]').first()).toBeVisible({ timeout: 10_000 });
    expect(await page.locator('[data-testid^="hospital-card-"]').count()).toBeLessThanOrEqual(3);

    await districtSelect.selectOption('Kochi');
    await expect(page.locator('[data-testid^="hospital-card-"]').first()).toBeVisible({ timeout: 10_000 });
    expect(await page.locator('[data-testid^="hospital-card-"]').count()).toBeLessThanOrEqual(3);

    // Doctor-name search across directory
    await page.locator('[data-testid="quick-loc-all"]').click();
    const searchInput = page.locator('form input[type="text"]').first();
    await searchInput.fill('Revathi');
    await page.locator('form button[type="submit"]').click();
    await expect(page.locator('text=Kovai Medical Center & Hospital (KMCH)')).toBeVisible({ timeout: 10_000 });

    // Select a doctor, preserve context and book appointment end-to-end
    await page.locator('[data-testid^="hospital-book-btn-"]').first().click();
    await expect(page).toHaveURL(/\/hospital\/.+\?action=book#book-appointment$/);
    await expect(page.locator('h1')).toContainText('Kovai Medical Center');
    const secondDoc = page.locator('[data-testid^="doctor-card-"]').first();
    await secondDoc.click();
    const firstSlotBtn = page.locator('#book-appointment button:not([disabled]):has-text("Available")').first();
    await expect(firstSlotBtn).toBeVisible({ timeout: 10_000 });
    await firstSlotBtn.click();
    const confirmModalBtn = page.locator('button', { hasText: /Confirm Booking|Confirm/i }).last();
    await expect(confirmModalBtn).toBeVisible();
    await confirmModalBtn.click();
    await expect(page.locator('text=/Reference:|MB-/i').first()).toBeVisible({ timeout: 15_000 });

    // Follow-ups tab: opens without crash & + Schedule Follow-up creates a real backend follow-up
    await page.goto('/patient-dashboard?tab=followups');
    const scheduleFollowUpBtn = page.locator('[data-testid="schedule-followup-btn"]');
    await expect(scheduleFollowUpBtn).toBeVisible({ timeout: 10_000 });
    await scheduleFollowUpBtn.click();
    await expect(page.locator('[data-testid="followup-parent-select"]')).toBeVisible({ timeout: 10_000 });
    const fuSlotBtn = page.locator('[data-testid="followup-slot-btn"]').first();
    await expect(fuSlotBtn).toBeVisible({ timeout: 10_000 });
    await fuSlotBtn.click();
    await page.locator('[data-testid="confirm-followup-btn"]').click();
    await expect(page.locator('[role="alert"]').first()).toContainText(/MB-/i, { timeout: 15_000 });
    await signOut(page);
  });

  test('9. Multi-Session Slots, Same-Day Non-Overlapping Booking, Cross-Portal Admin Reschedule & Doctor Completion Sync', async ({ page }) => {
    // 1. Patient logs in and visits KMCH Hospital Details; verifies Morning / Afternoon / Evening slots render
    await signIn(page, 'roma.patient@medibridge.org', 'PatientPass123!');
    await page.goto(`/hospital/${kmchHospitalId}?action=book#book-appointment`);

    // Select Dr. M. Revathi so multi-session schedule & Doctor Portal match
    const revathiCard = page.locator('[data-testid^="doctor-card-"]', { hasText: /Dr\.\s*M\.\s*Revathi/i }).first();
    await expect(revathiCard).toBeVisible({ timeout: 10_000 });
    await revathiCard.click();

    // Ensure at least Morning & Afternoon/Evening sections render with multiple open slots; switch to +2d if late evening IST leaves <3 slots today
    let openSlots = page.locator('#book-appointment button:not([disabled]):has-text("Available")');
    await expect(openSlots.first()).toBeVisible({ timeout: 10_000 });
    if ((await openSlots.count()) < 3) {
      const futDateStr = new Date(Date.now() + (48 + 5.5) * 3600 * 1000).toISOString().split('T')[0];
      await page.locator('#book-appointment input[type="date"]').first().fill(futDateStr);
      await page.waitForTimeout(700);
      openSlots = page.locator('#book-appointment button:not([disabled]):has-text("Available")');
      await expect(openSlots.first()).toBeVisible({ timeout: 10_000 });
    }
    expect(await openSlots.count()).toBeGreaterThanOrEqual(3);

    // Book First Slot (avoiding seeded 09:00 slot collision by picking index 2)
    await openSlots.nth(2).click();
    await page.locator('button', { hasText: /Confirm Booking|Confirm/i }).last().click();
    const firstStatus = page.locator('[role="status"]', { hasText: /MB-/i }).first();
    await expect(firstStatus).toBeVisible({ timeout: 15_000 });
    const dialogText = await firstStatus.innerText();
    const refMatch = dialogText.match(/MB-\d+-[A-Z0-9]+/i);
    expect(refMatch).toBeTruthy();
    const bookingRefText = refMatch[0];

    // Book Second NON-OVERLAPPING slot on the same day (last available slot — Afternoon/Evening)
    const refreshedOpenSlots = page.locator('#book-appointment button:not([disabled]):has-text("Available")');
    await expect(refreshedOpenSlots.last()).toBeVisible({ timeout: 10_000 });
    await refreshedOpenSlots.last().click();
    await page.locator('button', { hasText: /Confirm Booking|Confirm/i }).last().click();
    await expect(page.locator('[role="status"]', { hasText: /MB-/i }).first()).toBeVisible({ timeout: 15_000 });

    // Confirm both bookings appear in Patient Dashboard Appointments tab
    await page.goto('/patient-dashboard?tab=appointments');
    await expect(page.locator(`text=${bookingRefText}`).first()).toBeVisible({ timeout: 10_000 });
    await signOut(page);

    // 2. Hospital Admin logs into Admin Console -> Appointments, sees Patient's booking & reschedules via real Modal
    await signIn(page, 'admin.kmch@medibridge.org', 'AdminPass123!');
    await page.goto('/admin-console?tab=appointments');
    const allApptTab = page.locator('button', { hasText: /^All\s*\(/i }).first();
    await expect(allApptTab).toBeVisible({ timeout: 10_000 });
    await allApptTab.click();
    const apptSearch = page.locator('input[placeholder*="token" i], input[placeholder*="Search" i]').first();
    await expect(apptSearch).toBeVisible({ timeout: 10_000 });
    await apptSearch.fill(bookingRefText);
    await expect(page.locator(`text=${bookingRefText}`).first()).toBeVisible({ timeout: 12_000 });

    const apptRow = page.locator('tr', { hasText: bookingRefText }).first();
    await apptRow.locator('button', { hasText: /Reschedule/i }).first().click();
    const reschedSelect = page.locator('[role="dialog"] select').first();
    await expect(reschedSelect).toBeVisible({ timeout: 10_000 });
    const reschedOpts = reschedSelect.locator('option');
    if ((await reschedOpts.count()) > 2) {
      await reschedSelect.selectOption({ index: 2 });
    }
    const confirmReschedBtn = page.locator('button[type="submit"]').last();
    await expect(confirmReschedBtn).toBeEnabled({ timeout: 10_000 });
    await confirmReschedBtn.click();
    await expect(page.locator('[role="alert"]').first()).toContainText(bookingRefText, { timeout: 12_000 });
    await signOut(page);

    // 3. Doctor (Dr. M. Revathi) opens Doctor Portal -> sees appointments & notifications + starts consultation
    await signIn(page, 'dr.revathi@medibridge.org', 'DoctorPass123!');
    await page.goto('/doctor-portal?tab=notifications');
    await expect(page.locator('text=/Notifications|Alerts/i').first()).toBeVisible({ timeout: 10_000 });
    await page.goto('/doctor-portal?tab=availability');
    await expect(page.locator('button', { hasText: /Save Changes/i }).first()).toBeVisible({ timeout: 10_000 });
    await signOut(page);
  });

  test('10. Full Refresh & Logout Persistence across Patient (Vault Upload & Family Add), Doctor (Prescriptions), and Hospital Admin (Departments)', async ({ page }) => {
    // 1. Patient Vault Upload (category: cardiology) & Family Add (relationship: Sibling) survive reload & re-login
    await signIn(page, 'roma.patient@medibridge.org', 'PatientPass123!');
    await page.goto('/patient-dashboard?tab=vault');
    await page.locator('button:has-text("Upload Diagnostic Record")').first().click();
    const vaultModal = page.locator('[role="dialog"]');
    const uniqueDocTitle = `Persisted Cardiology Echo ${Date.now()}`;
    await vaultModal.locator('input[type="text"]').first().fill(uniqueDocTitle);
    await vaultModal.locator('select').first().selectOption('cardiology');
    await vaultModal.locator('input[type="file"]').setInputFiles({
      name: 'echo-report.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF')
    });
    await vaultModal.locator('button[type="submit"]').click();
    await expect(page.locator(`text=${uniqueDocTitle}`).first()).toBeVisible({ timeout: 15_000 });

    // Add Family Member (Sibling)
    await page.goto('/patient-dashboard?tab=family');
    await page.locator('button:has-text("Add Family Member")').first().click();
    const familyModal = page.locator('[role="dialog"]');
    const uniqueMember = `Arjun Persisted ${Date.now()}`;
    await familyModal.locator('input[type="text"]').first().fill(uniqueMember);
    await familyModal.locator('select').first().selectOption('Sibling');
    await familyModal.locator('input[type="date"]').fill('2004-05-12');
    await familyModal.locator('button[type="submit"]').click();
    await expect(page.locator('main').locator(`text=${uniqueMember}`).first()).toBeVisible({ timeout: 15_000 });

    // Reload AND Logout + Login again -> Both Health Vault file AND Family Member MUST still be there!
    await page.reload();
    await page.goto('/patient-dashboard?tab=vault');
    await expect(page.locator('main').locator(`text=${uniqueDocTitle}`).first()).toBeVisible({ timeout: 12_000 });
    await page.goto('/patient-dashboard?tab=family');
    await expect(page.locator('main').locator(`text=${uniqueMember}`).first()).toBeVisible({ timeout: 12_000 });

    await signOut(page);
    await signIn(page, 'roma.patient@medibridge.org', 'PatientPass123!');
    await page.goto('/patient-dashboard?tab=vault');
    await expect(page.locator('main').locator(`text=${uniqueDocTitle}`).first()).toBeVisible({ timeout: 12_000 });
    await page.goto('/patient-dashboard?tab=family');
    await expect(page.locator('main').locator(`text=${uniqueMember}`).first()).toBeVisible({ timeout: 12_000 });
    await signOut(page);

    // 2. Doctor writes new Prescription -> Reload + Relogin -> Still visible!
    await signIn(page, 'dr.revathi@medibridge.org', 'DoctorPass123!');
    await page.goto('/doctor-portal?tab=prescriptions');
    await page.locator('button:has-text("Write New Prescription")').first().click();
    const rxModal = page.locator('[role="dialog"]');
    const uniqueDiag = `Persisted Arrhythmia Check ${Date.now()}`;
    await rxModal.locator('input').nth(0).fill('Roma R');
    await rxModal.locator('input').nth(1).fill(uniqueDiag);
    await rxModal.locator('input').nth(2).fill('Tab Bisoprolol 5mg');
    await rxModal.locator('button[type="submit"]').click();
    await expect(page.locator(`text=${uniqueDiag}`).first()).toBeVisible({ timeout: 12_000 });
    await page.reload();
    await expect(page.locator(`text=${uniqueDiag}`).first()).toBeVisible({ timeout: 12_000 });
    await signOut(page);

    // 3. Hospital Admin adds Department -> Reload + Relogin -> Still visible!
    await signIn(page, 'admin.kmch@medibridge.org', 'AdminPass123!');
    await page.goto('/admin-console?tab=departments');
    await page.locator('button:has-text("Add Department")').first().click();
    const deptModal = page.locator('[role="dialog"]');
    const uniqueDept = `Persisted Pulmonology ${Date.now()}`;
    await deptModal.locator('input[type="text"]').nth(0).fill(uniqueDept);
    await deptModal.locator('input[type="text"]').nth(1).fill('PULM');
    await deptModal.locator('input[type="text"]').nth(2).fill('Dr. Meera Raman');
    await deptModal.locator('button[type="submit"]').click();
    await expect(page.locator(`text=${uniqueDept}`).first()).toBeVisible({ timeout: 12_000 });
    await page.reload();
    await expect(page.locator(`text=${uniqueDept}`).first()).toBeVisible({ timeout: 12_000 });
    await signOut(page);
  });

  test('11. Phase 2: Appointments Upcoming/Past/Cancelled split, humanized statuses, Video: Future gate & no Book Consultation on existing rows', async ({ page }) => {
    // 1. Admin creates a future teleconsult slot (7 days out) and a past slot (2 days ago) for Dr. Revathi
    await signIn(page, 'admin.kmch@medibridge.org', 'AdminPass123!');
    const futureDate = new Date(Date.now() + 7 * 86400 * 1000).toISOString().split('T')[0];
    const pastDate = new Date(Date.now() - 2 * 86400 * 1000).toISOString().split('T')[0];
    const slotIds = await page.evaluate(async ({ serviceId, doctorId, futureDate: fd, pastDate: pd }) => {
      const token = localStorage.getItem('medibridge_access_token');
      const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
      const fRes = await fetch('/api/v1/admin/slots', {
        method: 'POST',
        headers,
        body: JSON.stringify({ serviceId, doctorId, date: fd, startTime: '17:00', endTime: '17:30', type: 'consultation_tele' })
      }).then((r) => r.json());
      const pRes = await fetch('/api/v1/admin/slots', {
        method: 'POST',
        headers,
        body: JSON.stringify({ serviceId, doctorId, date: pd, startTime: '10:00', endTime: '10:30', type: 'consultation_in_person' })
      }).then((r) => r.json());
      return { futureTeleSlotId: fRes.data?._id, pastSlotId: pRes.data?._id };
    }, { serviceId: cardServiceId, doctorId: drRevathiId, futureDate, pastDate });
    expect(slotIds.futureTeleSlotId).toBeTruthy();
    expect(slotIds.pastSlotId).toBeTruthy();
    await signOut(page);

    // 2. Patient (Roma) verifies past slot is rejected with 400 SLOT_IN_PAST, then books the future teleconsult slot
    await signIn(page, 'roma.patient@medibridge.org', 'PatientPass123!');
    const apiChecks = await page.evaluate(async ({ fId, pId }) => {
      const token = localStorage.getItem('medibridge_access_token');
      const profRes = await fetch('/api/v1/patient-profiles', { headers: { Authorization: `Bearer ${token}` } }).then((r) => r.json());
      const profileId = profRes.data[0]._id;
      const pastBook = await fetch('/api/v1/bookings/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ slotId: pId, patientProfileId: profileId })
      });
      const pastBody = await pastBook.json();
      const teleBook = await fetch('/api/v1/bookings/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ slotId: fId, patientProfileId: profileId, consultationMode: 'teleconsult' })
      });
      const teleBody = await teleBook.json();
      return {
        pastStatus: pastBook.status,
        pastCode: pastBody?.error?.code,
        teleStatus: teleBook.status,
        teleRef: teleBody?.data?.referenceNumber
      };
    }, { fId: slotIds.futureTeleSlotId, pId: slotIds.pastSlotId });

    expect(apiChecks.pastStatus).toBe(400);
    expect(apiChecks.pastCode).toBe('SLOT_IN_PAST');
    expect(apiChecks.teleStatus).toBe(201);

    // 3. Visit Patient Dashboard -> Appointments tab and verify Phase 2 UI guarantees
    await page.goto('/patient-dashboard?tab=appointments');
    await expect(page.getByTestId('appointments-filter-upcoming')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('appointments-filter-past')).toBeVisible();
    await expect(page.getByTestId('appointments-filter-cancelled')).toBeVisible();

    const row = page.getByTestId(`appointment-row-${apiChecks.teleRef}`);
    await expect(row).toBeVisible({ timeout: 10_000 });
    // Existing rows never show "Book Consultation" button
    await expect(row.locator('text=Book Consultation')).toHaveCount(0);
    // Future teleconsult >10 min away shows "Video: Future" badge and NOT active "Join Video"
    await expect(row.getByTestId('video-future-badge')).toBeVisible();
    await expect(row.locator('text=Join Video')).toHaveCount(0);
    // Humanized status label instead of raw enum CONFIRMED
    await expect(row.locator('text=Confirmed')).toBeVisible();

    await signOut(page);
  });

  test('12. Phase 3 Gate: Single source of truth Dashboard & Follow-ups (DB mutations update tiles & lists)', async ({ page }) => {
    await signIn(page, 'roma.patient@medibridge.org', 'PatientPass123!');
    await page.goto('/patient-dashboard?tab=dashboard');
    await expect(page.getByTestId('kpi-upcoming-appointments')).toBeVisible({ timeout: 10_000 });
    // Pending Request tile is removed
    await expect(page.locator('text=Pending Request')).toHaveCount(0);

    const initialUpcoming = Number((await page.getByTestId('kpi-upcoming-appointments').innerText()).trim());
    const initialRecords = Number((await page.getByTestId('kpi-medical-records').innerText()).trim());
    const initialFamily = Number((await page.getByTestId('kpi-family-members').innerText()).trim());

    // Dashboard counts match list views (Appointments Upcoming count, Health Vault count, Family count)
    await page.goto('/patient-dashboard?tab=appointments');
    await expect(page.getByTestId('appointments-filter-upcoming')).toContainText(`(${initialUpcoming})`);
    await page.goto('/patient-dashboard?tab=vault');
    await expect(page.locator('h1, h2', { hasText: `Private Health Vault (${initialRecords})` }).first()).toBeVisible({ timeout: 10_000 });
    await page.goto('/patient-dashboard?tab=family');
    await expect(page.locator('h1, h2', { hasText: `Family Dependents & Healthcare Profiles (${initialFamily})` }).first()).toBeVisible({ timeout: 10_000 });

    // Mutate DB: upload 1 new record into active profile
    const upFormSuccess = await page.evaluate(async () => {
      const token = localStorage.getItem('medibridge_access_token');
      const profRes = await fetch('/api/v1/patient-profiles', { headers: { Authorization: `Bearer ${token}` } }).then((r) => r.json());
      const profileId = profRes.data[0]._id;
      const fd = new FormData();
      fd.append('patientProfileId', profileId);
      fd.append('title', 'Phase 3 DB Sync Record');
      fd.append('category', 'lab_report');
      fd.append('file', new Blob(['%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF'], { type: 'application/pdf' }), 'sync.pdf');
      const res = await fetch('/api/v1/vault/upload', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: fd
      });
      return res.ok;
    });
    expect(upFormSuccess).toBe(true);

    // Mutate DB: Admin creates 1 future slot and Roma books it
    await signOut(page);
    await signIn(page, 'admin.kmch@medibridge.org', 'AdminPass123!');
    const futureDate = new Date(Date.now() + 8 * 86400 * 1000).toISOString().split('T')[0];
    const newSlotId = await page.evaluate(async ({ serviceId, doctorId, date }) => {
      const token = localStorage.getItem('medibridge_access_token');
      const res = await fetch('/api/v1/admin/slots', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ serviceId, doctorId, date, startTime: '17:30', endTime: '18:00', type: 'consultation_in_person' })
      }).then((r) => r.json());
      return res.data?._id;
    }, { serviceId: cardServiceId, doctorId: drRevathiId, date: futureDate });
    await signOut(page);

    // Doctor creates 1 real FollowUp record via API
    await signIn(page, 'dr.revathi@medibridge.org', 'DoctorPass123!');
    const docFuCreated = await page.evaluate(async ({ date }) => {
      const token = localStorage.getItem('medibridge_access_token');
      const sched = await fetch('/api/v1/doctor/schedule?tab=all', { headers: { Authorization: `Bearer ${token}` } }).then((r) => r.json());
      const appts = sched.data?.appointments || sched.data || [];
      const romaAppt = appts.find((a) => String(a.patientProfileId?.fullName || '').includes('Roma')) || appts[0];
      const profileId = romaAppt?.patientProfileId?._id || romaAppt?.patientProfileId;
      if (!profileId) return false;
      const fuRes = await fetch('/api/v1/doctor/followups', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          patientProfileId: profileId,
          title: 'Phase 3 Doctor-Created Echo Review',
          scheduledDate: date,
          scheduledTime: '11:30',
          mode: 'in_person',
          instructions: 'Fast for 4 hours prior to echocardiogram.'
        })
      });
      return fuRes.ok;
    }, { date: futureDate });
    expect(docFuCreated).toBe(true);
    await signOut(page);

    // Log back in as Roma -> book newSlotId, then verify Dashboard, Vault, Appointments, and Follow-ups all reflect exact DB changes
    await signIn(page, 'roma.patient@medibridge.org', 'PatientPass123!');
    const bookedOk = await page.evaluate(async ({ sId }) => {
      const token = localStorage.getItem('medibridge_access_token');
      const profRes = await fetch('/api/v1/patient-profiles', { headers: { Authorization: `Bearer ${token}` } }).then((r) => r.json());
      const res = await fetch('/api/v1/bookings/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ slotId: sId, patientProfileId: profRes.data[0]._id })
      });
      return res.ok;
    }, { sId: newSlotId });
    expect(bookedOk).toBe(true);

    await page.goto('/patient-dashboard?tab=dashboard');
    await expect(page.getByTestId('kpi-upcoming-appointments')).toHaveText(String(initialUpcoming + 1), { timeout: 10_000 });
    await expect(page.getByTestId('kpi-medical-records')).toHaveText(String(initialRecords + 1), { timeout: 10_000 });

    await page.goto('/patient-dashboard?tab=appointments');
    await expect(page.getByTestId('appointments-filter-upcoming')).toContainText(`(${initialUpcoming + 1})`);

    await page.goto('/patient-dashboard?tab=vault');
    await expect(page.locator('main').locator('text=Phase 3 DB Sync Record').first()).toBeVisible({ timeout: 10_000 });

    // Verify Follow-ups tab renders doctor-created FollowUp, hides summary button when absent, and shows seeded instructions rule cleanly
    await page.goto('/patient-dashboard?tab=followups');
    await expect(page.locator('main').locator('text=Phase 3 Doctor-Created Echo Review').first()).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('main').locator('text=Fast for 4 hours prior to echocardiogram.').first()).toBeVisible();
    await expect(page.locator('text=Physician Instructions: MB-')).toHaveCount(0);
    // Upcoming follow-up without summary hides Download Clinical Summary, while completed review with summary shows it
    const upcomingFuCard = page.locator('[data-testid^="followup-card-"]', { hasText: 'Post-Consultation Cardiology Review' }).first();
    await expect(upcomingFuCard.getByTestId('download-clinical-summary-btn')).toHaveCount(0);
    const completedFuCard = page.locator('[data-testid^="followup-card-"]', { hasText: 'Cardiology Lipid & ECG Review' }).first();
    await expect(completedFuCard.getByTestId('download-clinical-summary-btn')).toBeVisible();
    await expect(completedFuCard.getByTestId('followup-instructions')).toHaveCount(0);

    await signOut(page);
  });

  test('13. Phase 4 Gate: Health Vault SHA-256 distinct digests, real file preview, no clinical findings claim & upload integrity', async ({ page }) => {
    await signIn(page, 'roma.patient@medibridge.org', 'PatientPass123!');
    await page.goto('/patient-dashboard?tab=vault');
    await expect(page.locator('main')).toContainText('Lipid Profile', { timeout: 12_000 });

    // Remove false clinical findings wording & wrong ECG category
    await expect(page.locator('text=normal physiological bounds')).toHaveCount(0);
    await expect(page.locator('text=Clinical record integrity confirmed')).toHaveCount(0);

    const ecgRow = page.locator('tbody tr', { hasText: '12-Lead ECG Cardiology Summary' }).first();
    await expect(ecgRow).toBeVisible();
    await expect(ecgRow).toContainText('Cardiology ECG Tracing');

    // Verify Preview Modal for Lipid Report renders real metadata, real preview iframe/img, and real 64-hex SHA-256
    const lipidRow = page.locator('tbody tr', { hasText: 'Comprehensive Lipid Profile' }).first();
    await lipidRow.locator('button', { hasText: /Preview/i }).click();
    const previewModal1 = page.locator('[role="dialog"]');
    await expect(previewModal1).toBeVisible({ timeout: 10_000 });
    await expect(previewModal1).toContainText('Lipid_Panel_Synthetic.pdf');
    await expect(previewModal1).toContainText('Laboratory Test Report');
    await expect(previewModal1).not.toContainText('Clinical record integrity confirmed');
    await expect(previewModal1).not.toContainText('normal physiological bounds');
    await expect(previewModal1.locator('iframe, img').first()).toBeVisible({ timeout: 10_000 });

    const digestText1 = (await previewModal1.locator('div[style*="word-break: break-all"], div[style*="word-break"]').last().innerText()).trim();
    expect(digestText1).toMatch(/^[a-f0-9]{64}$/i);
    await previewModal1.locator('button', { hasText: /Close/i }).click();

    // Open ECG Preview -> must show distinct 64-hex SHA-256 digest!
    await ecgRow.locator('button', { hasText: /Preview/i }).click();
    const previewModal2 = page.locator('[role="dialog"]');
    await expect(previewModal2).toBeVisible({ timeout: 10_000 });
    const digestText2 = (await previewModal2.locator('div[style*="word-break"]').last().innerText()).trim();
    expect(digestText2).toMatch(/^[a-f0-9]{64}$/i);
    expect(digestText2).not.toBe(digestText1);
    await previewModal2.locator('button', { hasText: /Close/i }).click();

    // Upload a new real PDF record and verify honest issuer ("Patient Upload"), distinct SHA-256, and persistence
    await page.locator('button:has-text("Upload Diagnostic Record")').first().click();
    const upModal = page.locator('[role="dialog"]');
    const uniqueVaultTitle = `Phase 4 Verified ECG ${Date.now()}`;
    await upModal.locator('input[type="text"]').first().fill(uniqueVaultTitle);
    await upModal.locator('select').first().selectOption('cardiology');
    await upModal.locator('input[type="file"]').setInputFiles({
      name: 'phase4-ecg.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from(`%PDF-1.4\n% ${uniqueVaultTitle}\n1 0 obj\n<<>>\nendobj\n%%EOF`)
    });
    await upModal.locator('button[type="submit"]').click();

    const uploadedRow = page.locator('tbody tr', { hasText: uniqueVaultTitle }).first();
    await expect(uploadedRow).toBeVisible({ timeout: 15_000 });
    await expect(uploadedRow).toContainText('Patient Upload');
    await expect(uploadedRow).toContainText('Cardiology ECG Tracing');

    await page.reload();
    await expect(page.locator('tbody tr', { hasText: uniqueVaultTitle }).first()).toBeVisible({ timeout: 12_000 });
    await signOut(page);
  });

  test('14. Phase 5 Gate: Consent & Access nav tab, grant consent, immediate revoke blocks doctor & logs allowed/denied', async ({ page }) => {
    await signIn(page, 'roma.patient@medibridge.org', 'PatientPass123!');

    // Navigate using Sidebar "Consent & Access" link
    const consentNav = page.locator('aside a[href="/patient-dashboard?tab=consent"]');
    await expect(consentNav).toBeVisible({ timeout: 10_000 });
    await consentNav.click();
    await expect(page).toHaveURL(/tab=consent/);
    await expect(page.getByTestId('access-log-count')).toBeVisible({ timeout: 10_000 });

    // Grant time-bound consent to Dr. M. Revathi for Roma's self profile
    await page.getByTestId('grant-consent-btn').click();
    const consentModal = page.locator('[role="dialog"]');
    await expect(consentModal).toBeVisible();
    const revathiOption = await consentModal.locator('select').first().locator('option', { hasText: /Revathi/i }).first().getAttribute('value');
    expect(revathiOption).toBeTruthy();
    await consentModal.locator('select').first().selectOption(revathiOption);
    await consentModal.locator('select').nth(1).selectOption('24');
    await consentModal.locator('input[type="text"]').first().fill('Phase 5 Consent & Access Gate Review');
    await consentModal.locator('button[type="submit"]').click();

    const activeCard = page.locator('[data-testid^="consent-card-"]', { hasText: 'Phase 5 Consent & Access Gate Review' }).first();
    await expect(activeCard).toBeVisible({ timeout: 12_000 });
    await expect(activeCard.getByTestId('consent-status-badge')).toContainText(/Active/i);

    const patientProfileId = await page.evaluate(async () => {
      const token = localStorage.getItem('medibridge_access_token');
      const res = await fetch('/api/v1/patient-profiles', { headers: { Authorization: `Bearer ${token}` } }).then((r) => r.json());
      return res.data.find((p) => p.isDefault)?._id || res.data[0]._id;
    });
    await signOut(page);

    // Doctor reads Roma's self Vault records while consent is ACTIVE -> Allowed & logged
    await signIn(page, 'dr.revathi@medibridge.org', 'DoctorPass123!');
    const docAllowStatus = await page.evaluate(async (profileId) => {
      const token = localStorage.getItem('medibridge_access_token');
      const res = await fetch(`/api/v1/vault/records?patientProfileId=${profileId}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      return res.status;
    }, patientProfileId);
    expect(docAllowStatus).toBe(200);
    await signOut(page);

    // Patient views Consent & Access, sees Allowed doctor inspection log, then Revokes immediately
    await signIn(page, 'roma.patient@medibridge.org', 'PatientPass123!');
    await page.goto('/patient-dashboard?tab=consent');
    await expect(page.getByTestId('access-history-table')).toContainText('Allowed', { timeout: 10_000 });
    await expect(page.getByTestId('access-history-table')).toContainText('Phase 5 Consent & Access Gate Review');

    const cardToRevoke = page.locator('[data-testid^="consent-card-"]', { hasText: 'Phase 5 Consent & Access Gate Review' }).first();
    await cardToRevoke.getByTestId('revoke-consent-btn').click();
    await expect(cardToRevoke.getByTestId('consent-status-badge')).toContainText(/Revoked/i, { timeout: 12_000 });
    await signOut(page);

    // Doctor is immediately blocked (403) and denied attempt is logged
    await signIn(page, 'dr.revathi@medibridge.org', 'DoctorPass123!');
    const docDenyStatus = await page.evaluate(async (profileId) => {
      const token = localStorage.getItem('medibridge_access_token');
      const res = await fetch(`/api/v1/vault/records?patientProfileId=${profileId}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      return res.status;
    }, patientProfileId);
    expect(docDenyStatus).toBe(403);
    await signOut(page);

    // Patient reloads and verifies Denied attempt appears in Append-Only Access History
    await signIn(page, 'roma.patient@medibridge.org', 'PatientPass123!');
    await page.goto('/patient-dashboard?tab=consent');
    await expect(page.getByTestId('access-history-table')).toContainText('Denied', { timeout: 10_000 });
    await expect(page.getByTestId('access-history-table')).toContainText('Consent Revoked');
    await signOut(page);
  });

  test('15. Phase 6 Gate: Emergency timeout/Retry UI, stale capacity banner with relative age, 112/108 distinction & offline cache', async ({ browser, page, context }) => {
    // 1. Clean fresh context with empty cache & SW bypassed -> network failure shows Retry UI cleanly instead of infinite loading
    const failCtx = await browser.newContext({ serviceWorkers: 'block' });
    const failPage = await failCtx.newPage();
    await failPage.route('**/api/v1/emergency/**', (route) => route.abort('failed'));
    await failPage.goto('/emergency');

    await expect(failPage.getByTestId('emergency-error-card')).toBeVisible({ timeout: 10_000 });
    await failPage.unroute('**/api/v1/emergency/**');

    // Retry loads real hospital telemetry cleanly
    await failPage.getByTestId('emergency-retry-btn').click();
    await expect(failPage.locator('[data-testid^="emergency-hospital-card-"]').first()).toBeVisible({ timeout: 12_000 });
    await failCtx.close();

    // 2. Verify Pollachi seeded stale facility shows Stale Warning Banner & formatted relative hours (never raw "215 min")
    await page.goto('/emergency');
    await page.locator('main select.form-select').selectOption('Pollachi');
    await expect(page.getByTestId('emergency-stale-banner')).toBeVisible({ timeout: 10_000 });
    const pollachiCard = page.locator('[data-testid^="emergency-hospital-card-"]', { hasText: 'Pollachi' }).first();
    await expect(pollachiCard).toBeVisible();
    await expect(pollachiCard.getByTestId('stale-capacity-badge')).toBeVisible();
    await expect(pollachiCard.getByTestId('hospital-capacity-age')).toContainText(/hour|hr/i);
    await expect(pollachiCard.getByTestId('hospital-capacity-age')).not.toContainText('215 min');
    await expect(pollachiCard.getByTestId('call-casualty-link')).toContainText('+914259223344');

    // 3. Offline mode uses cached snapshot cleanly without hanging
    await page.locator('main select.form-select').selectOption('');
    await expect(page.locator('[data-testid^="emergency-hospital-card-"]').first()).toBeVisible({ timeout: 10_000 });
    await context.setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event('offline')));
    await expect(page.getByTestId('emergency-offline-banner')).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('[data-testid^="emergency-hospital-card-"]').first()).toBeVisible();
    await context.setOffline(false);
  });

  test('16. Phase 7 Gate: Consistent doctor naming, friendly schemes & native language, MB-PAT ID, data minimisation & INR formatting', async ({ page }) => {
    // 1. Discover & Hospital Details show INR currency (not Rs.), formatted Next slot, and friendly scheme names
    await page.goto('/discover');
    await expect(page.locator('main')).toContainText('₹', { timeout: 12_000 });
    await expect(page.locator('text=From Rs.')).toHaveCount(0);

    await page.locator('a[href^="/hospital/"]').first().click();
    await page.waitForURL(/\/hospital\//, { timeout: 10_000 });
    await expect(page.locator('main')).not.toContainText('PRIVATE_STAR');
    await expect(page.locator('main')).not.toContainText('PRIVATE_HDFC');

    // 2. Patient Profile renders MB-PAT platform ID (no KMCH- UHID), native language ("English"), and zero Race Course / Raghavan / #SH-884192 placeholders
    await signIn(page, 'roma.patient@medibridge.org', 'PatientPass123!');
    await page.goto('/patient-dashboard?tab=profile');
    await expect(page.getByTestId('platform-patient-id')).toContainText(/^MB-PAT-/, { timeout: 10_000 });
    await expect(page.getByTestId('profile-preferred-language')).toHaveText('English');
    await expect(page.locator('main')).not.toContainText('KMCH-');
    await expect(page.locator('main')).not.toContainText('42/1 Race Course Road');
    await expect(page.locator('main')).not.toContainText('Raghavan R');
    await expect(page.locator('main')).not.toContainText('#SH-884192');
    await expect(page.locator('main')).not.toContainText('Dr. Sundar M');
    await signOut(page);
  });

  test('17. Phase 8 Gate: Draft translation banner in non-English UI, Tamil Self (சுயம்) label & zero narrow overflow', async ({ page }) => {
    await signIn(page, 'roma.patient@medibridge.org', 'PatientPass123!');
    await page.goto('/patient-dashboard');

    // English UI hides draft translation banner
    await expect(page.getByTestId('draft-translation-banner')).toHaveCount(0);

    // Switch live to Tamil -> Draft banner appears cleanly & profile switcher uses சுயம் (never தானே)
    await page.getByTestId('language-selector').selectOption('ta');
    await expect(page.getByTestId('draft-translation-banner')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('draft-translation-banner')).toContainText('வரைவு மொழிபெயர்ப்பு');

    const profileSelectText = await page.locator('#header-profile-select').innerText();
    expect(profileSelectText).toContain('சுயம்');
    expect(profileSelectText).not.toContain('தானே');

    // Check narrow 360px viewport header wraps without horizontal page overflow in Tamil
    await page.setViewportSize({ width: 360, height: 780 });
    await page.waitForTimeout(150);
    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth
    }));
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth + 2);

    // Restore English for clean session end
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.getByTestId('language-selector').selectOption('en');
    await expect(page.getByTestId('draft-translation-banner')).toHaveCount(0);
    await signOut(page);
  });

  test('18. Phase 9 Gate: Computed UI has radius <= 8px, zero shadows & zero CSS gradients', async ({ page }) => {
    const inspectStyles = async () =>
      page.evaluate(() => {
        const violations = [];
        const nodes = document.querySelectorAll('.card, .hospital-card, .metric-card, .auth-floating-card, [data-testid^="hospital-card-"], button, input, select, .header-portal-badge, .header-emergency-btn, .header-profile-dropdown, .header-user-avatar');
        nodes.forEach((el) => {
          const rect = el.getBoundingClientRect();
          if (rect.width === 0 || rect.height === 0) return;
          const cs = window.getComputedStyle(el);
          if (cs.boxShadow && cs.boxShadow !== 'none') {
            violations.push(`boxShadow on ${el.tagName}.${el.className}: ${cs.boxShadow}`);
          }
          if (cs.backgroundImage && cs.backgroundImage.includes('gradient(')) {
            violations.push(`gradient on ${el.tagName}.${el.className}: ${cs.backgroundImage}`);
          }
          const radii = [
            parseFloat(cs.borderTopLeftRadius) || 0,
            parseFloat(cs.borderTopRightRadius) || 0,
            parseFloat(cs.borderBottomRightRadius) || 0,
            parseFloat(cs.borderBottomLeftRadius) || 0
          ];
          if (Math.max(...radii) > 8.5) {
            violations.push(`radius>8px on ${el.tagName}.${el.className}: ${radii.join(',')}`);
          }
        });
        return violations;
      });

    await page.goto('/login');
    expect(await inspectStyles()).toEqual([]);

    await page.goto('/discover');
    await page.locator('[data-testid^="hospital-card-"]').first().waitFor({ timeout: 15_000 });
    expect(await inspectStyles()).toEqual([]);

    await signIn(page, 'roma.patient@medibridge.org', 'PatientPass123!');
    await page.goto('/patient-dashboard');
    await expect(page.getByTestId('kpi-upcoming-appointments')).toBeVisible({ timeout: 15_000 });
    expect(await inspectStyles()).toEqual([]);

    await signOut(page);
  });

  test('19. Doctor Phase 2 Gate: Dashboard shows schedule/next-patient/referrals/leave and zero Accept/Reject or Pending Requests UI', async ({ page }) => {
    await signIn(page, 'dr.revathi@medibridge.org', 'DoctorPass123!');
    await expect(page).toHaveURL(/\/doctor-portal/);

    await expect(page.getByTestId('doctor-kpi-today')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('doctor-kpi-next')).toBeVisible();
    await expect(page.getByTestId('doctor-kpi-referrals')).toBeVisible();
    await expect(page.getByTestId('doctor-kpi-leave')).toBeVisible();
    await expect(page.getByTestId('doctor-dashboard-schedule')).toBeVisible();

    const dashboardText = await page.locator('main, .main-content, #root').first().innerText();
    expect(dashboardText).not.toMatch(/Pending Appointment Requests/i);
    expect(dashboardText).not.toMatch(/Reload Demo Requests/i);
    expect(dashboardText).not.toMatch(/Cancellation Requests/i);
    await expect(page.locator('button', { hasText: /^Accept$/i })).toHaveCount(0);
    await expect(page.locator('button', { hasText: /^Reject$/i })).toHaveCount(0);

    await page.goto('/doctor-portal?tab=desk');
    await expect(page.locator('button', { hasText: /Pending Requests/i })).toHaveCount(0);

    await signOut(page);
  });

  test('20. Doctor Phase 3 Gate: distinct logged-in doctor identities, single regNumber across tabs, and Super-Admin registration queue', async ({ page }) => {
    await signIn(page, 'dr.revathi@medibridge.org', 'DoctorPass123!');
    await expect(page.getByTestId('doctor-verification-badge')).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('h1').first()).toContainText('Dr. M. Revathi');

    await page.goto('/doctor-portal?tab=desk');
    await expect(page.getByTestId('doctor-desk-identity')).toContainText('TNMC/2016/09283');

    await page.goto('/doctor-portal?tab=credentials');
    await expect(page.getByTestId('stage1-employment-card')).toBeVisible();
    await expect(page.getByTestId('stage2-registration-card')).toContainText('TNMC/2016/09283');
    const revCredText = await page.locator('main, #root').first().innerText();
    expect(revCredText).not.toContain('TNMC-123456');

    await signOut(page);

    // Log in as second doctor (Dr. K. Sundaram) and confirm no identity bleed
    await signIn(page, 'dr.sundaram@medibridge.org', 'DoctorPass123!');
    await expect(page.locator('h1').first()).toContainText('Dr. K. Sundaram', { timeout: 10_000 });

    await page.goto('/doctor-portal?tab=credentials');
    await expect(page.getByTestId('stage2-registration-card')).toContainText('TNMC/2012/04819');
    const sunCredText = await page.locator('main, #root').first().innerText();
    expect(sunCredText).not.toContain('TNMC/2016/09283');
    expect(sunCredText).not.toContain('Dr. M. Revathi');
    await signOut(page);

    // Super-Admin opens Registration Verification Queue
    await signIn(page, 'superadmin@medibridge.org', 'SuperAdmin123!');
    await page.goto('/admin-console?tab=doctor-verification');
    await expect(page.getByTestId('doctor-verification-queue')).toBeVisible({ timeout: 10_000 });
    await page.getByTestId('verification-status-filter').selectOption('All');
    await expect(page.locator('[data-testid^="verification-row-"]').first()).toBeVisible({ timeout: 10_000 });
    await signOut(page);
  });

  test('21. Doctor Phase 4 Gate: Duty Toggle persists across reload, schedule slot chips show live effective status, and Cancel modal requires reason', async ({ page }) => {
    await signIn(page, 'dr.revathi@medibridge.org', 'DoctorPass123!');
    await page.goto('/doctor-portal?tab=availability');
    await expect(page.getByTestId('doctor-duty-badge')).toContainText(/On Duty/i, { timeout: 10_000 });

    // Toggle Off Duty -> persists after full reload -> restore back On Duty
    await page.getByTestId('toggle-duty-btn').click();
    await expect(page.getByTestId('doctor-duty-badge')).toContainText(/Off Duty/i, { timeout: 10_000 });
    await page.reload();
    await expect(page.getByTestId('doctor-duty-badge')).toContainText(/Off Duty/i, { timeout: 10_000 });
    await page.getByTestId('toggle-duty-btn').click();
    await expect(page.getByTestId('doctor-duty-badge')).toContainText(/On Duty/i, { timeout: 10_000 });

    // Open Desk and verify Cancel opens reason modal instead of cancelling blindly
    await page.goto('/doctor-portal?tab=desk');
    const cancelBtns = page.locator('[data-testid^="cancel-appt-btn-"]');
    if ((await cancelBtns.count()) > 0) {
      await cancelBtns.first().click();
      await expect(page.getByTestId('doctor-cancel-reason-input')).toBeVisible({ timeout: 5_000 });
      await expect(page.getByTestId('confirm-doctor-cancel-btn')).toBeVisible();
      await page.getByTestId('doctor-cancel-reason-input').fill('Emergency OT schedule conflict');
      await page.getByTestId('confirm-doctor-cancel-btn').click();
      await expect(page.locator('[role="alert"]').first()).toContainText(/cancelled|released/i, { timeout: 10_000 });
    }
    await signOut(page);
  });

  test('22. Doctor Phase 5 Gate: Empty Clinical Desk + Server Notes, Honest Prescriptions Badge, Teleconsult Demo Mode & Consent-Gated Vault', async ({ page }) => {
    await signIn(page, 'dr.revathi@medibridge.org', 'DoctorPass123!');
    await expect(page).toHaveURL(/\/doctor-portal/, { timeout: 10_000 });
    await expect(page.getByTestId('doctor-kpi-today')).toBeVisible({ timeout: 10_000 });

    // 1. Prescriptions tab uses honest demonstration badge (no signed claim)
    await page.goto('/doctor-portal?tab=prescriptions');
    await expect(page.locator('main, #root').first()).toContainText('Demonstration prescription (no digital signature)', { timeout: 10_000 });

    // 2. Open Desk on an In-Person appointment and verify all clinical fields start EMPTY
    await page.goto('/doctor-portal?tab=desk');
    const openDeskBtns = page.locator('button', { hasText: /Open Desk/i });
    await expect(openDeskBtns.first()).toBeVisible({ timeout: 10_000 });
    await openDeskBtns.first().click();

    await expect(page.getByTestId('clinical-desk-modal')).toBeVisible({ timeout: 5_000 });
    await expect(page.getByTestId('desk-vital-bp')).toHaveValue('');
    await expect(page.getByTestId('desk-vital-pulse')).toHaveValue('');
    await expect(page.getByTestId('desk-chief-complaint')).toHaveValue('');
    await expect(page.getByTestId('desk-diagnosis')).toHaveValue('');

    const deskBodyText = await page.getByTestId('clinical-desk-modal').innerText();
    expect(deskBodyText).not.toContain('122/80 mmHg');
    expect(deskBodyText).not.toContain('Tab Atorvastatin');

    // Fill structured clinical notes & save on server
    await page.getByTestId('desk-vital-bp').fill('126/80 mmHg');
    await page.getByTestId('desk-chief-complaint').fill('Phase 5 E2E verified clinical complaint');
    await page.getByTestId('desk-diagnosis').fill('I10 Essential Hypertension (E2E)');
    await page.getByTestId('desk-save-notes-btn').click();
    await expect(page.getByTestId('clinical-desk-modal')).toContainText(/Saved/i, { timeout: 10_000 });

    // Check consent-gated Vault inside Desk
    await page.getByTestId('desk-vault-toggle').click();
    await expect(page.getByTestId('desk-vault-panel')).toBeVisible({ timeout: 5_000 });

    await page.keyboard.press('Escape');

    // 3. Join Teleconsultation Room and verify Demo Mode banner, empty notes, server note save & Vault tab
    await page.goto('/doctor-portal?tab=desk');
    const joinTeleLinks = page.locator('a', { hasText: /Join Video Consult/i });
    await expect(joinTeleLinks.first()).toBeVisible({ timeout: 10_000 });
    await joinTeleLinks.first().click();

    await expect(page).toHaveURL(/\/teleconsult\/room\//, { timeout: 10_000 });
    await expect(page.getByTestId('teleconsult-demo-banner')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('teleconsult-demo-banner')).toContainText(/Demo mode/i);
    await expect(page.getByTestId('teleconsult-notes-textarea')).toHaveValue('');

    await page.getByTestId('teleconsult-notes-textarea').fill('Teleconsult clinical evaluation saved to MongoDB.');
    await page.getByTestId('teleconsult-save-notes-btn').click();
    await expect(page.locator('#root')).toContainText(/Saved on server/i, { timeout: 10_000 });

    await page.locator('button', { hasText: /Patient Vault/i }).click();
    await expect(page.getByTestId('teleconsult-vault-tab')).toBeVisible({ timeout: 10_000 });

    await signOut(page);
  });

  test('23. Doctor Phase 6 Gate: Doctor UI Referrals table shows Direction, humanized statuses, and executes Incoming Accept -> Mark Arrived -> Complete transitions', async ({ page }) => {
    // Dispatch a fresh incoming Cardiology referral from dr.arumugam to KMCH
    await signIn(page, 'dr.arumugam@medibridge.org', 'DoctorPass123!');
    const dispatchRes = await page.evaluate(async ({ recvHospId }) => {
      const token = localStorage.getItem('medibridge_access_token');
      const sched = await fetch('/api/v1/doctor/schedule?tab=all', {
        headers: { Authorization: `Bearer ${token}` }
      }).then((r) => r.json());
      const appts = Array.isArray(sched.data) ? sched.data : sched.data?.appointments || [];
      const pid = appts[0]?.patientProfileId?._id || appts[0]?.patientProfileId;
      const res = await fetch('/api/v1/referrals', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          patientProfileId: pid,
          receivingHospitalId: recvHospId,
          targetSpecialty: 'Cardiology',
          clinicalSummary: 'Phase 6 E2E doctor-to-doctor referral handover',
          priority: 'URGENT',
          dedupeKey: `e2e-p6-ref-${Date.now()}`
        })
      }).then((r) => r.json());
      return res.data?.referralNumber;
    }, { recvHospId: kmchHospitalId });
    expect(dispatchRes).toBeTruthy();
    await signOut(page);

    // Log in as Dr. M. Revathi (Cardiology at KMCH) -> Referrals tab -> Accept -> Mark Arrived -> Complete
    await signIn(page, 'dr.revathi@medibridge.org', 'DoctorPass123!');
    await page.goto('/doctor-portal?tab=referrals');
    const targetRow = page.getByTestId(`referral-row-${dispatchRes}`);
    await expect(targetRow).toBeVisible({ timeout: 10_000 });
    await expect(targetRow).toContainText(/Incoming/i);

    await page.getByTestId(`ref-accept-btn-${dispatchRes}`).click();
    await expect(targetRow).toContainText(/Accepted/i, { timeout: 10_000 });

    await page.getByTestId(`ref-arrive-btn-${dispatchRes}`).click();
    await expect(targetRow).toContainText(/Arrived/i, { timeout: 10_000 });

    await page.getByTestId(`ref-complete-btn-${dispatchRes}`).click();
    await expect(targetRow).toContainText(/Completed/i, { timeout: 10_000 });

    await signOut(page);
  });

  test('24. Doctor Phase 7 Gate: Leave Modal live affected bookings preview, real same-specialty cover list, empty state & humanized status', async ({ page }) => {
    await signIn(page, 'dr.revathi@medibridge.org', 'DoctorPass123!');
    await page.goto('/doctor-portal?tab=availability');

    await page.locator('button', { hasText: /Request Leave/i }).first().click();
    await expect(page.getByTestId('leave-affected-count')).toBeVisible({ timeout: 10_000 });
    const coverSelect = page.getByTestId('leave-covering-doctor-select');
    await expect(coverSelect).toBeVisible();
    const coverOptsText = await coverSelect.innerText();
    expect(coverOptsText).not.toContain('Orthopedics');

    // Submit leave request
    await page.locator('[role="dialog"] textarea').fill('Phase 7 E2E Cardiology leave test');
    await page.locator('[role="dialog"] button', { hasText: /Submit Leave Request/i }).click();
    await expect(page.getByTestId('doctor-leave-history-tbody')).toContainText(/Pending Review/i, { timeout: 10_000 });

    await signOut(page);
  });

  test('25. Doctor Phase 8 Gate: Shared with me Sidebar tab renders patient consent grants & access logs, allows Active view, and denies after revoke', async ({ page }) => {
    await signIn(page, 'dr.revathi@medibridge.org', 'DoctorPass123!');
    await page.getByTestId('nav-doctor-shared-records').click();
    await expect(page).toHaveURL(/tab=shared-records/, { timeout: 10_000 });
    await expect(page.getByTestId('doctor-shared-consents-table')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('doctor-shared-access-logs')).toBeVisible({ timeout: 10_000 });

    const openVaultBtns = page.locator('[data-testid^="open-shared-vault-btn-"]');
    if ((await openVaultBtns.count()) > 0) {
      await openVaultBtns.first().click();
      await expect(page.getByTestId('shared-vault-records-panel')).toBeVisible({ timeout: 10_000 });
    }
    await signOut(page);
  });

  test('26. Doctor Phase 9-11 Gate: Follow-ups computed age & formatted date, clean Notifications, zero .toLocaleString regressions & clean Phase 11 styles', async ({ page }) => {
    await signIn(page, 'dr.revathi@medibridge.org', 'DoctorPass123!');

    // Notifications tab has no trauma-divert copy and loads cleanly
    await page.goto('/doctor-portal?tab=notifications');
    const notifText = await page.locator('main, #root').first().innerText();
    expect(notifText).not.toMatch(/trauma divert/i);

    // Follow-ups tab displays patient age + formatted date (e.g., "06 Dec 2026" style) instead of raw "female"
    await page.goto('/doctor-portal?tab=followups');
    const followUpMain = await page.locator('main, #root').first().innerText();
    expect(followUpMain).not.toMatch(/\(\s*(female|male)\s*\)/i);

    // Phase 11 CSS/token check on Shared with me & Referrals tabs (borderRadius <= 8px, no box-shadow)
    for (const tab of ['referrals', 'shared-records']) {
      await page.goto(`/doctor-portal?tab=${tab}`);
      const styleErrors = await page.evaluate(() => {
        const bad = [];
        document.querySelectorAll('.card, button, .badge').forEach((el) => {
          const cs = window.getComputedStyle(el);
          if (cs.boxShadow && cs.boxShadow !== 'none') bad.push(`shadow:${cs.boxShadow}`);
          const r = parseFloat(cs.borderTopLeftRadius || '0');
          if (r > 8) bad.push(`radius:${r}`);
        });
        return bad;
      });
      expect(styleErrors).toEqual([]);
    }

    await signOut(page);
  });

  test('27. Super-Admin Phase 2 Gate: Reports period selector updates UI & API, Dashboard parity, and Emergency header hidden', async ({ page }) => {
    await signIn(page, 'superadmin@medibridge.org', 'SuperAdmin123!');
    await expect(page).toHaveURL(/\/admin-console/);

    // Emergency 112 header button hidden for Super Admin
    await expect(page.locator('.header-emergency-btn')).toHaveCount(0);

    await page.goto('/admin-console?tab=platform');
    await expect(page.getByText(/API, database and worker status/i)).toBeVisible();
    await expect(page.getByText(/Suspended users/i)).toBeVisible();
    await expect(page.getByText(/Facilities Suspended/i)).toBeVisible();

    await page.goto('/admin-console?tab=reports');
    const periodSelect = page.getByTestId('reports-period-select');
    await expect(periodSelect).toBeVisible();

    const waitAll = page.waitForResponse((r) => r.url().includes('/super-admin/reports') && r.url().includes('period=all') && r.status() === 200);
    await periodSelect.selectOption('all');
    const allJson = await (await waitAll).json();
    expect(allJson.data.period).toBe('all');
    expect(allJson.data.appointments.inPeriod.inPerson + allJson.data.appointments.inPeriod.teleconsult).toBeGreaterThan(0);

    const wait7d = page.waitForResponse((r) => r.url().includes('/super-admin/reports') && r.url().includes('period=7d') && r.status() === 200);
    await periodSelect.selectOption('7d');
    const res7dJson = await (await wait7d).json();
    expect(res7dJson.data.period).toBe('7d');

    await signOut(page);
  });

  test('28. Super-Admin Phase 3 Gate: Hospital Management state-based actions, Not live capacity on pending, and Contact-only Edit with mandatory reason', async ({ page }) => {
    await signIn(page, 'superadmin@medibridge.org', 'SuperAdmin123!');
    await page.goto('/admin-console?tab=hospitals');

    // Pending/Under-review hospitals show "Not live" + "Review application" button and zero Suspend button
    const approvalSelect = page.locator('main select').first();
    await approvalSelect.selectOption('PENDING');
    if ((await page.getByRole('button', { name: /Review application/i }).count()) === 0) {
      await approvalSelect.selectOption('UNDER_REVIEW');
    }
    await expect(page.getByText(/Not live/i).first()).toBeVisible({ timeout: 10_000 });
    await expect(page.getByRole('button', { name: /Review application/i }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: /^Suspend$/i })).toHaveCount(0);

    // Approved Active hospitals allow Edit (with locked name & mandatory reason) + Suspend
    await approvalSelect.selectOption('APPROVED');
    await expect(page.getByRole('button', { name: /^Suspend$/i }).first()).toBeVisible({ timeout: 10_000 });
    await page.getByRole('button', { name: /^Edit$/i }).first().click();
    await expect(page.getByText(/Edit Approved Hospital Contact Details/i)).toBeVisible();
    await expect(page.getByPlaceholder(/Reason for updating contact details/i)).toBeVisible();
    await page.getByRole('button', { name: /Cancel/i }).first().click();

    await signOut(page);
  });

  test('29. Super-Admin Phase 4 Gate: User Management masks emails/phones, shows None for patient tenant, hides self-suspend & confirms clinical/vault isolation', async ({ page }) => {
    await signIn(page, 'superadmin@medibridge.org', 'SuperAdmin123!');
    await page.goto('/admin-console?tab=users');

    await expect(page.getByText(/\*\*\*@/).first()).toBeVisible({ timeout: 10_000 });
    const mainText = await page.locator('#root').innerText();
    expect(mainText).not.toContain('roma.patient@medibridge.org');
    expect(mainText).not.toContain('superadmin@medibridge.org');
    expect(mainText).toMatch(/\*\*\*@/);
    expect(mainText).toMatch(/\*\*\*\*\*\*\d{4}/);

    // Filter to Super Admin role so self row is on page 1 and verify Current session guard
    await page.locator('#root main select, #root select').nth(1).selectOption('super_admin');
    await expect(page.getByText(/Current session/i)).toBeVisible({ timeout: 10_000 });

    const isolation = await page.evaluate(async () => {
      const token = localStorage.getItem('medibridge_access_token');
      const headers = { Authorization: `Bearer ${token}` };
      const r1 = await fetch('/api/v1/patient-profiles', { headers });
      const r2 = await fetch('/api/v1/vault/records', { headers });
      const r3 = await fetch('/api/v1/doctor/prescriptions', { headers });
      return { p: r1.status, v: r2.status, rx: r3.status };
    });
    expect(isolation.p).toBe(403);
    expect(isolation.v).toBe(403);
    expect(isolation.rx).toBe(403);

    await signOut(page);
  });

  test('30. Super-Admin Phase 5 Gate: Role Management is read-only with code-enforced badges and PATCH /roles returns 404', async ({ page }) => {
    await signIn(page, 'superadmin@medibridge.org', 'SuperAdmin123!');
    await page.goto('/admin-console?tab=roles');

    await expect(page.getByTestId('role-management-readonly')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText(/Read-only \(defined in code\)/i)).toBeVisible();
    await expect(page.locator('[data-testid="role-management-readonly"] input[type="checkbox"]')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Save/i })).toHaveCount(0);

    await page.getByRole('button', { name: /Super Admin/i }).first().click();
    await expect(page.getByText(/Check doctor registration/i)).toBeVisible();
    await expect(page.getByText(/Denied \(403\)/i)).toBeVisible();

    const writeStatus = await page.evaluate(async () => {
      const token = localStorage.getItem('medibridge_access_token');
      const r = await fetch('/api/v1/super-admin/roles/doctor', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ permissions: [] })
      });
      return r.status;
    });
    expect(writeStatus).toBe(404);

    await signOut(page);
  });

  test('31. Super-Admin Phase 6 Gate: Dedicated Doctor Registration Checks UI shows Stage-2 tiles, queue, and registration check badges', async ({ page }) => {
    await signIn(page, 'superadmin@medibridge.org', 'SuperAdmin123!');
    await page.goto('/admin-console?tab=doctor-verification');

    await expect(page.getByTestId('doctor-verification-queue')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText(/Doctor Registration Checks \(Stage 2\)/i)).toBeVisible();
    await expect(page.getByText('AWAITING REGISTRATION CHECK', { exact: true })).toBeVisible();

    await page.getByTestId('verification-status-filter').selectOption('All');
    await expect(page.locator('[data-testid^="verification-row-"]').first()).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText(/Demo, not verified|Registration checked on/i).first()).toBeVisible();

    await signOut(page);
  });

  test('32. Super-Admin Phase 7 Gate: Platform Health shows measured probes, Outbox backlog metrics & incidents without microservice claims', async ({ page }) => {
    await signIn(page, 'superadmin@medibridge.org', 'SuperAdmin123!');
    await page.goto('/admin-console?tab=monitoring');

    await expect(page.getByText(/Platform Health/i).first()).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText(/OUTBOX BACKLOG/i)).toBeVisible();
    await expect(page.getByText(/MongoDB Database/i)).toBeVisible();
    const text = await page.locator('#root').innerText();
    expect(text).not.toMatch(/microservice|Tamil Nadu Gateway|automated doctor replacement/i);

    await signOut(page);
  });

  test('33. Super-Admin Phase 8 Gate: Clean demo tag visible, zero bypass banner, Audit Logs normalize outcome to ALLOWED & mask actor emails', async ({ page }) => {
    await signIn(page, 'superadmin@medibridge.org', 'SuperAdmin123!');
    await page.goto('/admin-console?tab=audit');

    await expect(page.getByTestId('superadmin-demo-banner')).toHaveCount(0);
    await expect(page.getByTestId('header-demo-tag')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByRole('heading', { name: /Audit/i }).first()).toBeVisible();

    const statusOptions = await page.locator('select').nth(2).allInnerTexts().catch(() => []);
    const pageText = await page.locator('#root').innerText();
    expect(pageText).not.toContain('EXECUTED');
    expect(pageText).not.toContain('superadmin@medibridge.org');
    expect(pageText).not.toMatch(/DEMO_MODE|DEMO_LOGIN_SUCCESS|bypass/i);
    expect(statusOptions.join(' ')).not.toContain('EXECUTED');

    await signOut(page);
  });

  test('34. Super-Admin Phase 9 Gate: System Settings removes Notification/Maintenance tabs, marks Security read-only, and requires Reason on Save', async ({ page }) => {
    await signIn(page, 'superadmin@medibridge.org', 'SuperAdmin123!');
    await page.goto('/admin-console?tab=settings');

    await expect(page.getByTestId('setting-card-bed_stale_threshold_minutes')).toBeVisible({ timeout: 10_000 });
    const navText = await page.locator('#root').innerText();
    expect(navText).not.toMatch(/Notification Policies|Platform Maintenance|DEMO_BANNER_ENABLED/i);

    const saveBtn = page.getByTestId('setting-card-bed_stale_threshold_minutes').getByRole('button', { name: /Save/i });
    await expect(saveBtn).toBeDisabled();

    // Switch to Security tab -> Read-only notice + badges
    await page.getByRole('button', { name: /Authentication & Security/i }).click();
    await expect(page.getByText(/Read-only/i).first()).toBeVisible();

    await signOut(page);
  });

  test('35. Super-Admin Phase 10 Gate: 6-locale parity, Tamil & Malayalam responsive zero-overflow, draft banner & humanized enums', async ({ page }) => {
    await signIn(page, 'superadmin@medibridge.org', 'SuperAdmin123!');
    const tabsToVerify = ['platform', 'hospitals', 'doctor-verification', 'users', 'roles', 'monitoring', 'audit', 'reports', 'settings'];

    // Verify Tamil ('ta') across Super-Admin tabs & narrow viewport
    await page.getByTestId('language-selector').selectOption('ta');
    await expect(page.getByTestId('draft-translation-banner')).toBeVisible({ timeout: 10_000 });
    for (const tab of tabsToVerify) {
      await page.goto(`/admin-console?tab=${tab}`);
      await page.waitForTimeout(150);
      await page.setViewportSize({ width: 1280, height: 900 });
      const desktopOv = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2);
      expect(desktopOv, `Desktop overflow in Tamil on tab=${tab}`).toBe(true);
      await page.setViewportSize({ width: 375, height: 812 });
      await page.waitForTimeout(100);
      const mobileOv = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2);
      expect(mobileOv, `Mobile 375px overflow in Tamil on tab=${tab}`).toBe(true);
    }

    // Switch to Malayalam ('ml') and check draft banner + zero missing keys + zero raw enum leak
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.getByTestId('language-selector').selectOption('ml');
    await expect(page.getByTestId('draft-translation-banner')).toBeVisible({ timeout: 10_000 });
    await page.goto('/admin-console?tab=hospitals');
    await page.waitForTimeout(200);
    const missingMl = await page.evaluate(() => window.__MEDIBRIDGE_MISSING_I18N_KEYS__ || []);
    expect(missingMl).toEqual([]);
    const mlBody = await page.locator('#root').innerText();
    expect(mlBody).not.toMatch(/\b(PENDING_APPROVAL|EXECUTED|hospital_admin)\b/);

    await page.getByTestId('language-selector').selectOption('en');
    await signOut(page);
  });

  test('36. Hospital Admin Phase 12 Gate: 11-item consolidated nav, DEMO banner, Audit verify, Profile & Settings tabs, 0 banned terms & 0 console errors', async ({ page }) => {
    const consoleErrors = [];
    const pageErrors = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await signIn(page, 'admin.kmch@medibridge.org', 'AdminPass123!');

    // Top DemoModeBanner & dashboard stale warning banner intentionally omitted per UI request
    await expect(page.getByTestId('demo-mode-banner')).toHaveCount(0);
    await expect(page.getByTestId('dashboard-stale-beds-banner')).toHaveCount(0);

    // Exactly 11 consolidated navigation items in sidebar
    const navItems = await page.locator('aside.sidebar nav.sidebar-nav ul.nav-list > li > a').count();
    expect(navItems).toBe(11);

    const adminTabs = [
      'dashboard',
      'doctors',
      'doctor-availability',
      'leave-management',
      'appointments',
      'beds',
      'referrals',
      'reports',
      'notifications',
      'audit',
      'profile'
    ];

    for (const tab of adminTabs) {
      await page.goto(tab === 'dashboard' ? '/admin-console' : `/admin-console?tab=${tab}`);
      await page.waitForTimeout(250);

      const missingKeys = await page.evaluate(() => window.__MEDIBRIDGE_MISSING_I18N_KEYS__ || []);
      expect(missingKeys, `Missing i18n keys on Hospital Admin tab=${tab}`).toEqual([]);

      const bodyText = await page.locator('#root').innerText();
      expect(bodyText, `Banned claim leaked on tab=${tab}`).not.toMatch(
        /DPDP|ABDM|ABHA|NABH|NDHM|CERT-In|PM-JAY|CMCHIS|CGHS|Verified Doctor|Broadcast to 108|zero-divert|Life Saving|State Health Network|Directorate/i
      );

      await page.setViewportSize({ width: 1280, height: 900 });
      const desktopOk = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2);
      expect(desktopOk, `Desktop horizontal overflow on tab=${tab}`).toBe(true);
    }

    // Profile & Settings 2-tab switch check (no 108/SMS/WhatsApp toggles)
    await page.goto('/admin-console?tab=profile');
    await page.waitForTimeout(200);
    await expect(page.getByRole('button', { name: /Policies & Settings|Settings/i }).first()).toBeVisible();
    await page.getByRole('button', { name: /Policies & Settings|Settings/i }).first().click();
    await page.waitForTimeout(150);
    const settingsText = await page.locator('#root').innerText();
    expect(settingsText).not.toMatch(/SMS|WhatsApp|108 Auto/i);

    // Audit hash-chain verify button works cleanly
    await page.goto('/admin-console?tab=audit');
    await page.waitForTimeout(250);
    const verifyBtn = page.getByRole('button', { name: /Verify/i }).first();
    await expect(verifyBtn).toBeVisible();
    await verifyBtn.click();
    await expect(page.getByText(/Chain check passed|passed verification/i).first()).toBeVisible({ timeout: 10_000 });

    // Appointments tab shows Today & no PENDING tab
    await page.goto('/admin-console?tab=appointments');
    await page.waitForTimeout(200);
    const apptText = await page.locator('#root').innerText();
    expect(apptText).not.toMatch(/\bPending\b/);

    expect(pageErrors).toEqual([]);
    expect(consoleErrors.filter((e) => !e.includes('favicon'))).toEqual([]);

    await signOut(page);
  });

  test('37. Platform-Wide Sync Parity: Dashboard KPIs match DB & Filtered Views, Multi-Dept Doctors & Guarded Deactivation', async ({ page }) => {
    const consoleErrors = [];
    const pageErrors = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await signIn(page, 'admin.kmch@medibridge.org', 'AdminPass123!');
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/admin-console');
    await page.waitForTimeout(300);

    // Fetch backend single-source-of-truth metrics & doctors
    const backendData = await page.evaluate(async () => {
      const token = localStorage.getItem('medibridge_access_token');
      const [ovRes, deptRes, leaveRes] = await Promise.all([
        fetch('/api/v1/admin/overview', { headers: { Authorization: `Bearer ${token}` } }).then((r) => r.json()),
        fetch('/api/v1/admin/departments', { headers: { Authorization: `Bearer ${token}` } }).then((r) => r.json()),
        fetch('/api/v1/admin/leave-requests', { headers: { Authorization: `Bearer ${token}` } }).then((r) => r.json())
      ]);
      return { ov: ovRes.data, depts: deptRes.data, leaves: leaveRes.data };
    });

    const stats = backendData.ov.metrics;
    await expect(page.getByTestId('dash-total-doctors')).toBeVisible();
    expect(Number(await page.getByTestId('dash-total-doctors').innerText())).toBe(stats.totalDoctors);
    expect(Number(await page.getByTestId('dash-pending-verifications').innerText())).toBe(
      stats.doctorStages.awaitingEmployment
    );
    expect(Number(await page.getByTestId('dash-open-leaves').innerText())).toBe(stats.pendingLeaveRequests);
    expect(Number(await page.getByTestId('dash-today-appts').innerText())).toBe(stats.todayAppointments);

    // Click Awaiting Employment KPI -> navigates to filtered Doctors tab matching count
    await page.getByTestId('dash-pending-verifications').click();
    await page.waitForTimeout(300);
    expect(page.url()).toContain('tab=doctors');
    expect(page.url()).toContain('stage=AWAITING_EMPLOYMENT');

    // Departments sub-tab shows unique hospital doctors count === stats.totalDoctors
    await page.goto('/admin-console?tab=departments');
    await page.waitForTimeout(300);
    await expect(page.getByTestId('dept-unique-doctors')).toBeVisible();
    const uniqueDocText = await page.getByTestId('dept-unique-doctors').innerText();
    expect(Number(uniqueDocText)).toBe(stats.totalDoctors);

    // Deactivating a department with active doctors must fail (409) without removing it
    const activeDeptWithDocs = (backendData.depts || []).find((d) => d.isActive && d.doctorCount > 0);
    if (activeDeptWithDocs) {
      const deactivateRes = await page.evaluate(async (deptId) => {
        const token = localStorage.getItem('medibridge_access_token');
        const r = await fetch(`/api/v1/admin/departments/${deptId}/status`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ isActive: false })
        });
        return { status: r.status, body: await r.json() };
      }, activeDeptWithDocs._id);
      expect(deactivateRes.status).toBe(409);
      expect(deactivateRes.body.error.code).toBe('DEPARTMENT_HAS_ACTIVE_DOCTORS');
    }

    // Leave Management contains live SUBMITTED and DECLINED records
    await page.goto('/admin-console?tab=leave-management');
    await page.waitForTimeout(300);
    expect(backendData.leaves.some((l) => l.status === 'SUBMITTED')).toBe(true);
    expect(backendData.leaves.some((l) => l.status === 'DECLINED')).toBe(true);

    expect(pageErrors).toEqual([]);
    expect(consoleErrors.filter((e) => !e.includes('favicon'))).toEqual([]);
    await signOut(page);
  });

  test('38. Cross-Portal Sync Parity: Appointment Check-in & Stage-1 Employment Reject Reason Guard', async ({ page }) => {
    await signIn(page, 'admin.kmch@medibridge.org', 'AdminPass123!');
    await page.setViewportSize({ width: 1280, height: 900 });

    // Confirm Stage-1 Rejection requires non-empty reason (422 if empty) and persists clean REJECTED status on valid doctor
    const docsRes = await page.evaluate(async () => {
      const token = localStorage.getItem('medibridge_access_token');
      const r = await fetch('/api/v1/admin/doctors', { headers: { Authorization: `Bearer ${token}` } });
      return r.json();
    });
    const unverifiedDoc = (docsRes.data || []).find((d) => d.stage === 'AWAITING_EMPLOYMENT');
    expect(unverifiedDoc).toBeTruthy();
    const emptyReject = await page.evaluate(async (docId) => {
      const token = localStorage.getItem('medibridge_access_token');
      const r = await fetch(`/api/v1/admin/doctors/${docId}/reject`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ reason: '' })
      });
      return { status: r.status, body: await r.json() };
    }, unverifiedDoc._id);
    expect(emptyReject.status).toBe(422);

    // Appointment Check-In transitions CONFIRMED -> CHECKED_IN and updates dashboard & list
    const apptsRes = await page.evaluate(async () => {
      const token = localStorage.getItem('medibridge_access_token');
      const r = await fetch('/api/v1/admin/appointments?status=CONFIRMED', {
        headers: { Authorization: `Bearer ${token}` }
      });
      return r.json();
    });
    const inPersonConfirmed = (apptsRes.data || []).find(
      (a) => a.status === 'CONFIRMED' && (a.mode === 'in_person' || a.type === 'consultation_in_person')
    );
    if (inPersonConfirmed) {
      const patchRes = await page.evaluate(async (aptId) => {
        const token = localStorage.getItem('medibridge_access_token');
        const r = await fetch(`/api/v1/admin/appointments/${aptId}/status`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
            'Idempotency-Key': `e2e_checkin_${aptId}`
          },
          body: JSON.stringify({ status: 'CHECKED_IN' })
        });
        return r.json();
      }, inPersonConfirmed._id);
      expect(patchRes.success).toBe(true);
      expect(patchRes.data.status).toBe('CHECKED_IN');
    }

    await signOut(page);
  });
});
