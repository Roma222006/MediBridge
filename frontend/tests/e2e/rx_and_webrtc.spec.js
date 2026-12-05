import { test, expect, chromium } from '@playwright/test';
import { execFileSync } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const backendDir = path.resolve(__dirname, '../../../backend');
const seedEnv = {
  ...process.env,
  DEMO_MODE: 'true',
  MONGODB_URI: 'mongodb://127.0.0.1:27017/medibridge_e2e_demo'
};

function reseedDemo(withReset = false) {
  const args = withReset ? ['src/seeds/seedDemoData.js', '--reset'] : ['src/seeds/seedDemoData.js'];
  execFileSync('node', args, { cwd: backendDir, env: seedEnv, stdio: 'inherit' });
  execFileSync('node', ['src/seeds/seedSuperAdminData.js'], { cwd: backendDir, env: seedEnv, stdio: 'inherit' });
}

async function signInPage(page, baseURL, email, password) {
  await page.goto(`${baseURL}/login`);
  await expect(page.locator('#login-email')).toBeVisible({ timeout: 15_000 });
  await page.fill('#login-email', email);
  await page.fill('#login-password', password);
  await page.click('form button[type="submit"]');
  await page.waitForURL((url) => !url.pathname.endsWith('/login'), { timeout: 20_000 });
}

const RTC_TRACKER_INIT_SCRIPT = () => {
  window.__rtcTracker = { pcs: [], tracks: [], callsEndEmitCount: 0 };
  const OrigPC = window.RTCPeerConnection;
  if (OrigPC) {
    window.RTCPeerConnection = function (...args) {
      const pc = new OrigPC(...args);
      window.__rtcTracker.pcs.push(pc);
      const origClose = pc.close.bind(pc);
      pc.__closeCallCount = 0;
      pc.close = function () {
        pc.__closeCallCount += 1;
        return origClose();
      };
      return pc;
    };
    window.RTCPeerConnection.prototype = OrigPC.prototype;
  }
  if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
    const origGum = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async function (constraints) {
      const stream = await origGum(constraints);
      stream.getTracks().forEach((t) => window.__rtcTracker.tracks.push(t));
      return stream;
    };
  }
};

test.describe('Doctor Prescriptions Demo Data & Two-Session WebRTC Verification', () => {
  test.beforeAll(() => {
    reseedDemo(true);
  });

  test('1. Doctor Portal Prescriptions displays idempotent synthetic demo data with search, filter, view, print & PDF while preserving real records', async ({ page, baseURL }) => {
    await signInPage(page, baseURL, 'dr.revathi@medibridge.org', 'DoctorPass123!');

    // Create a custom non-demo prescription via API to confirm re-seeding preserves real records
    const customRxNumber = `RX-REAL-${Date.now().toString().slice(-6)}`;
    const createRes = await page.evaluate(async ({ rxNum }) => {
      const token = localStorage.getItem('medibridge_access_token');
      const r = await fetch('/api/v1/doctor/prescriptions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          rxNumber: rxNum,
          patientName: 'Custom Real Patient Verification',
          date: '2026-12-05',
          followUpDate: '2026-12-19',
          diagnosis: 'Real Non-Demo Follow-up Check',
          instructions: 'Continue baseline therapy',
          medications: [{ name: 'Tab Aspirin', dose: '75mg', freq: '0-1-0', duration: '15 Days' }]
        })
      });
      return r.json();
    }, { rxNum: customRxNumber });
    expect(createRes.success).toBe(true);

    // Run idempotent seeder (without --reset): should NOT duplicate RX-2612-DEMO01..04 or overwrite customRxNumber
    reseedDemo(false);

    await page.goto(`${baseURL}/doctor-portal?tab=prescriptions`);
    await expect(page.getByTestId('rx-row-RX-2612-DEMO01')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('rx-row-RX-2612-DEMO02')).toBeVisible();
    await expect(page.getByTestId('rx-row-RX-2612-DEMO03')).toBeVisible();
    await expect(page.getByTestId('rx-row-RX-2612-DEMO04')).toBeVisible();
    await expect(page.getByTestId(`rx-row-${customRxNumber}`)).toBeVisible();

    // No duplicates
    expect(await page.getByTestId('rx-row-RX-2612-DEMO01').count()).toBe(1);

    // Synthetic demo badge distinguishes demo rows vs real row
    await expect(page.getByTestId('rx-row-RX-2612-DEMO01')).toContainText('Synthetic Demo');
    await expect(page.getByTestId('rx-row-RX-2612-DEMO01')).toContainText('MB-PAT-DEMO101');
    await expect(page.getByTestId(`rx-row-${customRxNumber}`)).not.toContainText('Synthetic Demo');

    // Search filter
    await page.getByTestId('rx-search-input').fill('Metoprolol');
    await expect(page.getByTestId('rx-row-RX-2612-DEMO02')).toBeVisible();
    await expect(page.getByTestId('rx-row-RX-2612-DEMO01')).toHaveCount(0);
    await page.getByTestId('rx-search-input').fill('');

    // Status filter
    await page.getByTestId('rx-status-filter').selectOption('Active');
    await expect(page.getByTestId('rx-row-RX-2612-DEMO02')).toBeVisible();
    await expect(page.getByTestId('rx-row-RX-2612-DEMO04')).toHaveCount(0);
    await page.getByTestId('rx-status-filter').selectOption('ALL');

    // View details modal & PDF download
    await page.getByTestId('rx-row-RX-2612-DEMO01').getByRole('button', { name: /View/i }).click();
    await expect(page.getByText(/Prescription Details/i)).toBeVisible();
    await expect(page.getByRole('button', { name: /Print/i })).toBeVisible();
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('dialog').getByRole('button', { name: /Download Prescription PDF/i }).click()
    ]);
    expect(download.suggestedFilename()).toContain('RX-2612-DEMO01');
  });

  test('2. Two-session WebRTC video consultation connects bidirectionally, stops tracks & closes PC cleanly on Doctor/Patient End Call, and supports back-to-back calls', async ({ baseURL }) => {
    test.setTimeout(120_000);
    // Re-seed clean state so appt_tele_demo is CONFIRMED
    reseedDemo(true);

    const launchArgs = [
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      '--autoplay-policy=no-user-gesture-required'
    ];
    const doctorBrowser = await chromium.launch({ channel: 'chrome', headless: true, args: launchArgs });
    const patientBrowser = await chromium.launch({ channel: 'chrome', headless: true, args: launchArgs });

    try {
      const doctorCtx = await doctorBrowser.newContext({ permissions: ['camera', 'microphone'] });
      const patientCtx = await patientBrowser.newContext({ permissions: ['camera', 'microphone'] });
      await doctorCtx.grantPermissions(['camera', 'microphone'], { origin: baseURL });
      await patientCtx.grantPermissions(['camera', 'microphone'], { origin: baseURL });

      await doctorCtx.addInitScript(RTC_TRACKER_INIT_SCRIPT);
      await patientCtx.addInitScript(RTC_TRACKER_INIT_SCRIPT);

      const doctorPage = await doctorCtx.newPage();
      const patientPage = await patientCtx.newPage();

      await signInPage(doctorPage, baseURL, 'dr.revathi@medibridge.org', 'DoctorPass123!');
      await signInPage(patientPage, baseURL, 'roma.patient@medibridge.org', 'PatientPass123!');

      // Find the pre-seeded Today Teleconsult appointment ID
      const apptId = await doctorPage.evaluate(async () => {
        const token = localStorage.getItem('medibridge_access_token');
        const res = await fetch('/api/v1/doctor/schedule?tab=all', {
          headers: { Authorization: `Bearer ${token}` }
        }).then((r) => r.json());
        const rows = Array.isArray(res.data) ? res.data : res.data?.appointments || [];
        const tele = rows.find((a) => a.type === 'consultation_tele' && ['CONFIRMED', 'IN_CONSULTATION'].includes(a.status));
        return tele?._id || tele?.id || null;
      });
      expect(apptId).toBeTruthy();

      // SESSION 1: Doctor starts call FIRST, Patient joins SECOND
      await doctorPage.goto(`${baseURL}/teleconsult/room/${apptId}`);
      await expect(doctorPage.getByTestId('teleconsult-local-video')).toBeVisible({ timeout: 15_000 });

      await patientPage.goto(`${baseURL}/teleconsult/room/${apptId}`);
      await expect(patientPage.getByTestId('teleconsult-local-video')).toBeVisible({ timeout: 15_000 });

      // Wait for WebRTC Connected state and live video + audio tracks + decoded frames on BOTH Doctor and Patient
      await expect(doctorPage.getByTestId('teleconsult-connection-state')).toHaveText(/Connected/i, { timeout: 25_000 });
      await expect(patientPage.getByTestId('teleconsult-connection-state')).toHaveText(/Connected/i, { timeout: 25_000 });

      const readMediaState = async (pg) => pg.evaluate(() => {
        const local = document.querySelector('[data-testid="teleconsult-local-video"]');
        const remote = document.querySelector('[data-testid="teleconsult-remote-video"]');
        return {
          localVideoLive: local?.srcObject?.getVideoTracks()?.some((t) => t.readyState === 'live') || false,
          localAudioLive: local?.srcObject?.getAudioTracks()?.some((t) => t.readyState === 'live') || false,
          remoteVideoLive: remote?.srcObject?.getVideoTracks()?.some((t) => t.readyState === 'live') || false,
          remoteAudioLive: remote?.srcObject?.getAudioTracks()?.some((t) => t.readyState === 'live') || false,
          remoteHasFrames: (remote?.videoWidth || 0) > 0 && (remote?.videoHeight || 0) > 0
        };
      });

      await expect.poll(async () => {
        const d = await readMediaState(doctorPage);
        return d.localVideoLive && d.localAudioLive && d.remoteVideoLive && d.remoteAudioLive && d.remoteHasFrames;
      }, { timeout: 10_000 }).toBe(true);

      await expect.poll(async () => {
        const p = await readMediaState(patientPage);
        return p.localVideoLive && p.localAudioLive && p.remoteVideoLive && p.remoteAudioLive && p.remoteHasFrames;
      }, { timeout: 10_000 }).toBe(true);

      // Network interruption check while active -> disconnected -> online restores cleanly
      await patientCtx.setOffline(true);
      await expect(patientPage.getByTestId('teleconsult-connection-state')).toHaveText(/Connection interrupted|Reconnecting/i, { timeout: 10_000 });
      await patientCtx.setOffline(false);
      await expect(patientPage.getByTestId('teleconsult-connection-state')).toHaveText(/^Connected$/i, { timeout: 15_000 });

      // Doctor clicks End Call -> BOTH Doctor and Patient must terminate media tracks, close PC, and navigate cleanly
      await doctorPage.getByTestId('end-call-btn').click();
      await expect(doctorPage).toHaveURL(/\/doctor-portal\?tab=desk/, { timeout: 15_000 });
      await expect(patientPage).toHaveURL(/\/patient-dashboard\?tab=followups/, { timeout: 15_000 });

      const postEndDoctor = await doctorPage.evaluate(() => ({
        allTracksEnded: window.__rtcTracker.tracks.every((t) => t.readyState === 'ended'),
        allPcsClosed: window.__rtcTracker.pcs.every((pc) => pc.signalingState === 'closed' && pc.__closeCallCount >= 1)
      }));
      const postEndPatient = await patientPage.evaluate(() => ({
        allTracksEnded: window.__rtcTracker.tracks.every((t) => t.readyState === 'ended'),
        allPcsClosed: window.__rtcTracker.pcs.every((pc) => pc.signalingState === 'closed' && pc.__closeCallCount >= 1)
      }));
      expect(postEndDoctor).toEqual({ allTracksEnded: true, allPcsClosed: true });
      expect(postEndPatient).toEqual({ allTracksEnded: true, allPcsClosed: true });

      // SESSION 2 (Back-to-back call WITHOUT reloading/restarting, Patient joins FIRST, Doctor joins SECOND, Patient clicks End Call twice rapidly)
      await patientPage.evaluate(() => {
        window.__rtcTracker.pcs = [];
        window.__rtcTracker.tracks = [];
      });
      await doctorPage.evaluate(() => {
        window.__rtcTracker.pcs = [];
        window.__rtcTracker.tracks = [];
      });

      await patientPage.goto(`${baseURL}/teleconsult/room/${apptId}`);
      await expect(patientPage.getByTestId('teleconsult-local-video')).toBeVisible({ timeout: 15_000 });

      await doctorPage.goto(`${baseURL}/teleconsult/room/${apptId}`);
      await expect(doctorPage.getByTestId('teleconsult-local-video')).toBeVisible({ timeout: 15_000 });

      await expect(doctorPage.getByTestId('teleconsult-connection-state')).toHaveText(/Connected/i, { timeout: 25_000 });
      await expect(patientPage.getByTestId('teleconsult-connection-state')).toHaveText(/Connected/i, { timeout: 25_000 });

      // Rapid double-click End Call on Patient side -> zero crash, both navigate away cleanly, all tracks stopped
      await patientPage.getByTestId('end-call-btn').dblclick();
      await expect(patientPage).toHaveURL(/\/patient-dashboard\?tab=followups/, { timeout: 15_000 });
      await expect(doctorPage).toHaveURL(/\/doctor-portal\?tab=desk/, { timeout: 15_000 });

      const postEndPatient2 = await patientPage.evaluate(() => ({
        allTracksEnded: window.__rtcTracker.tracks.every((t) => t.readyState === 'ended'),
        allPcsClosed: window.__rtcTracker.pcs.every((pc) => pc.signalingState === 'closed')
      }));
      const postEndDoctor2 = await doctorPage.evaluate(() => ({
        allTracksEnded: window.__rtcTracker.tracks.every((t) => t.readyState === 'ended'),
        allPcsClosed: window.__rtcTracker.pcs.every((pc) => pc.signalingState === 'closed')
      }));
      expect(postEndPatient2).toEqual({ allTracksEnded: true, allPcsClosed: true });
      expect(postEndDoctor2).toEqual({ allTracksEnded: true, allPcsClosed: true });

      await doctorCtx.close();
      await patientCtx.close();
    } finally {
      await doctorBrowser.close();
      await patientBrowser.close();
    }
  });

  test('3. WebRTC surfaces clear permission error messages when camera or microphone is denied', async ({ browser, baseURL }) => {
    const camDeniedCtx = await browser.newContext();
    await camDeniedCtx.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = async (constraints) => {
        if (constraints.video) {
          throw new DOMException('Camera permission denied', 'NotAllowedError');
        }
        return new MediaStream();
      };
    });
    const p1 = await camDeniedCtx.newPage();
    await signInPage(p1, baseURL, 'dr.revathi@medibridge.org', 'DoctorPass123!');
    const apptId = await p1.evaluate(async () => {
      const token = localStorage.getItem('medibridge_access_token');
      const res = await fetch('/api/v1/doctor/schedule?tab=all', { headers: { Authorization: `Bearer ${token}` } }).then((r) => r.json());
      const rows = Array.isArray(res.data) ? res.data : res.data?.appointments || [];
      return rows.find((a) => a.type === 'consultation_tele' && ['CONFIRMED', 'IN_CONSULTATION'].includes(a.status))?._id;
    });
    await p1.goto(`${baseURL}/teleconsult/room/${apptId}`);
    await expect(p1.getByTestId('teleconsult-media-error')).toContainText(/Camera permission denied/i, { timeout: 15_000 });
    await camDeniedCtx.close();

    const micDeniedCtx = await browser.newContext();
    await micDeniedCtx.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = async (constraints) => {
        if (constraints.audio) {
          throw new DOMException('Microphone permission denied', 'NotAllowedError');
        }
        const canvas = document.createElement('canvas');
        canvas.width = 64;
        canvas.height = 64;
        return canvas.captureStream ? canvas.captureStream(1) : new MediaStream();
      };
    });
    const p2 = await micDeniedCtx.newPage();
    await signInPage(p2, baseURL, 'roma.patient@medibridge.org', 'PatientPass123!');
    await p2.goto(`${baseURL}/teleconsult/room/${apptId}`);
    await expect(p2.getByTestId('teleconsult-media-error')).toContainText(/Microphone permission denied/i, { timeout: 15_000 });
    await micDeniedCtx.close();
  });
});
