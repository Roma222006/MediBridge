import { test, expect } from '@playwright/test';
import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const screenshotDir = path.resolve(__dirname, '../../../docs/i18n');
const backendDir = path.resolve(__dirname, '../../../backend');

fs.mkdirSync(screenshotDir, { recursive: true });

test.beforeAll(() => {
  const seedEnv = {
    ...process.env,
    DEMO_MODE: 'true',
    MONGODB_URI: 'mongodb://127.0.0.1:27017/medibridge_e2e_demo'
  };
  execFileSync('node', ['src/seeds/seedDemoData.js'], { cwd: backendDir, env: seedEnv, stdio: 'inherit' });
  execFileSync('node', ['src/seeds/seedSuperAdminData.js'], { cwd: backendDir, env: seedEnv, stdio: 'inherit' });
});

const RAW_KEY_PATTERN =
  /\b(common|auth|errors|validation|status|patient|appointments|vault|doctor|hospitalAdmin|admin|superAdmin|emergency|notifications|settings|legal)\.[a-zA-Z0-9_]+\.[a-zA-Z0-9_]+/;

async function selectLanguage(page, langCode) {
  const selector = page.locator('[data-testid="language-selector"]:visible').first();
  await expect(selector).toBeVisible();
  await selector.selectOption(langCode);
  await expect(page.locator('html')).toHaveAttribute('lang', langCode);
}

async function assertCleanI18nPage(page, contextLabel, { checkViewports = false } = {}) {
  await page.waitForTimeout(300);

  const missingKeys = await page.evaluate(() => window.__MEDIBRIDGE_MISSING_I18N_KEYS__ || []);
  expect(missingKeys, `${contextLabel}: unexpected missing i18n keys: ${JSON.stringify(missingKeys)}`).toEqual([]);

  const bodyText = await page.evaluate(() => document.body?.innerText || '');
  const rawMatch = bodyText.match(RAW_KEY_PATTERN);
  expect(rawMatch, `${contextLabel}: raw i18n key rendered in UI: ${rawMatch?.[0]}`).toBeNull();
  expect(bodyText).not.toContain('[MISSING:');

  if (checkViewports) {
    for (const width of [1280, 768, 360]) {
      await page.setViewportSize({ width, height: width === 360 ? 780 : 900 });
      await page.waitForTimeout(150);
      const overflow = await page.evaluate(() => {
        const doc = document.documentElement;
        const vw = window.innerWidth;
        const offenders = [...document.querySelectorAll('*')]
          .map((el) => {
            const r = el.getBoundingClientRect();
            return { tag: el.tagName, cls: el.className, right: Math.round(r.right), txt: (el.innerText || '').slice(0, 30) };
          })
          .filter((x) => x.right > vw + 1)
          .slice(0, 5);
        return {
          scrollWidth: doc.scrollWidth,
          innerWidth: vw,
          offenders
        };
      });
      expect(
        overflow.scrollWidth,
        `${contextLabel} at ${width}px has horizontal overflow (${overflow.scrollWidth} > ${overflow.innerWidth}): ${JSON.stringify(overflow.offenders)}`
      ).toBeLessThanOrEqual(overflow.innerWidth + 2);
    }
    await page.setViewportSize({ width: 1280, height: 900 });
  }
}

async function signIn(page, email, password) {
  await page.goto('/login');
  await expect(page.locator('form input[type="email"]')).toBeVisible();
  await page.fill('form input[type="email"]', email);
  await page.fill('form input[type="password"]', password);
  await page.click('form button[type="submit"]');
  await page.waitForURL((url) => !url.pathname.endsWith('/login'), { timeout: 20_000 });
  await page.waitForTimeout(400);
}

async function signOut(page) {
  const logoutBtn = page.locator('header button:has(svg.lucide-log-out):visible').first();
  await expect(logoutBtn).toBeVisible();
  await logoutBtn.click();
  await page.waitForURL((url) => url.pathname.endsWith('/login'), { timeout: 15_000 });
  await expect(page.locator('form input[type="email"]')).toBeVisible({ timeout: 15_000 });
}

test.describe.serial('MediBridge Multilingual (i18n) End-to-End Verification', () => {
  test('1. English baseline, Tamil/Hindi live switching (no reload + form preservation), and responsive guest layout', async ({ page }) => {
    const consoleErrors = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });

    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/discover');
    await assertCleanI18nPage(page, 'Guest Search (en)', { checkViewports: true });

    // All 6 language selector labels in native script + English reference
    const options = await page.locator('[data-testid="language-selector"]:visible').first().locator('option').allTextContents();
    expect(options).toEqual([
      'English',
      'தமிழ் (Tamil)',
      'हिन्दी (Hindi)',
      'తెలుగు (Telugu)',
      'ಕನ್ನಡ (Kannada)',
      'മലയാളം (Malayalam)'
    ]);

    await page.screenshot({ path: path.join(screenshotDir, 'guest-search-en-1280.png'), fullPage: false });

    // Switch through Tamil, Hindi, Telugu, Kannada, Malayalam with clean rendering & viewport checks
    await selectLanguage(page, 'ta');
    await assertCleanI18nPage(page, 'Guest Search (ta)', { checkViewports: true });
    await page.screenshot({ path: path.join(screenshotDir, 'guest-search-ta-1280.png'), fullPage: false });

    await page.setViewportSize({ width: 360, height: 780 });
    await page.waitForTimeout(150);
    await page.screenshot({ path: path.join(screenshotDir, 'guest-search-ta-360.png'), fullPage: false });
    await page.setViewportSize({ width: 1280, height: 900 });

    await selectLanguage(page, 'hi');
    await assertCleanI18nPage(page, 'Guest Search (hi)', { checkViewports: true });
    await page.screenshot({ path: path.join(screenshotDir, 'guest-search-hi-1280.png'), fullPage: false });

    for (const langCode of ['te', 'kn', 'ml']) {
      await selectLanguage(page, langCode);
      await assertCleanI18nPage(page, `Guest Search (${langCode})`, { checkViewports: true });
    }

    // Footer authoritative English legal reference toggle while UI is in Tamil
    await selectLanguage(page, 'ta');
    const legalToggle = page.locator('footer button').first();
    await legalToggle.click();
    await expect(page.locator('footer')).toContainText('Consent & Privacy Notice');

    // Live switch preservation test on /register: typed input + no full navigation reload
    await page.goto('/register');
    await selectLanguage(page, 'en');
    await page.fill('input[type="email"]', 'patient.preserve@example.org');
    await selectLanguage(page, 'ta');
    await expect(page.locator('input[type="email"]')).toHaveValue('patient.preserve@example.org');
    const navEntriesCount = await page.evaluate(() => performance.getEntriesByType('navigation').length);
    expect(navEntriesCount).toBe(1);

    // Trigger invalid login error code in Tamil -> verify localized Tamil message rendered cleanly
    await page.goto('/login');
    await selectLanguage(page, 'ta');
    await page.fill('form input[type="email"]', 'roma.patient@medibridge.org');
    await page.fill('form input[type="password"]', 'WrongPassword999!');
    await page.click('form button[type="submit"]');
    await page.waitForTimeout(500);
    await assertCleanI18nPage(page, 'Login Invalid Credentials (ta)');

    // Filter out expected HTTP 401 console error from the invalid login test above
    const unexpectedErrors = consoleErrors.filter(
      (msg) => !msg.includes('401') && !msg.includes('Unauthorized') && !msg.includes('AxiosError')
    );
    expect(unexpectedErrors, `Console errors observed: ${JSON.stringify(unexpectedErrors)}`).toEqual([]);
  });

  test('2. Emergency Mode works offline in Tamil with cached hospitals & mobile layout', async ({ page, context }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/');
    await selectLanguage(page, 'ta');
    await page.goto('/emergency');
    await page.waitForTimeout(800);
    await assertCleanI18nPage(page, 'Emergency Mode Online (ta)', { checkViewports: true });

    await page.setViewportSize({ width: 360, height: 780 });
    await page.waitForTimeout(150);
    await page.screenshot({ path: path.join(screenshotDir, 'emergency-ta-360.png'), fullPage: false });

    // Toggle offline and confirm cached telemetry + Tamil controls + 108 call remain functional
    await context.setOffline(true);
    await page.waitForTimeout(300);
    await assertCleanI18nPage(page, 'Emergency Mode Offline (ta)');
    await expect(page.locator('a[href="tel:108"]').first()).toBeVisible();
    await page.screenshot({ path: path.join(screenshotDir, 'emergency-offline-ta.png'), fullPage: false });
    await context.setOffline(false);
  });

  test('3. Persistence across navigation, refresh, logout & multi-user account separation + JWT privacy', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/');

    // Guest sets device language to Tamil ('ta')
    await selectLanguage(page, 'ta');
    expect(await page.evaluate(() => window.localStorage.getItem('language'))).toBe('ta');

    // Login as Patient A (preferredLanguage starts null, adopts guest language 'ta')
    await signIn(page, 'roma.patient@medibridge.org', 'PatientPass123!');
    await expect(page.locator('html')).toHaveAttribute('lang', 'ta');

    // Verify JWT does NOT embed preferredLanguage claim
    const jwtHasPref = await page.evaluate(() => {
      const token = window.localStorage.getItem('medibridge_access_token');
      if (!token) return false;
      const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
      return 'preferredLanguage' in payload;
    });
    expect(jwtHasPref).toBe(false);

    // Patient A explicitly switches to Hindi ('hi') while guest device 'language' stays untouched ('ta')
    await selectLanguage(page, 'hi');
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => window.localStorage.getItem('language'))).toBe('ta');

    // Reload Patient Dashboard -> Hindi persists from Account A DB preference
    await page.reload();
    await page.waitForTimeout(500);
    await expect(page.locator('html')).toHaveAttribute('lang', 'hi');
    await assertCleanI18nPage(page, 'Patient Dashboard Reloaded (hi)');
    await page.screenshot({ path: path.join(screenshotDir, 'patient-dashboard-hi-1280.png'), fullPage: false });

    // Switch Patient A to Tamil as well and capture screenshot + responsive check
    await selectLanguage(page, 'ta');
    await page.waitForTimeout(400);
    await expect(page.locator('main')).toContainText('ரோமா');
    await expect(page.locator('main')).toContainText('சுயம்');
    await expect(page.locator('main')).toContainText(/டாக்டர்/);
    await expect(page.locator('main')).toContainText('கோவை மருத்துவ மையம்');
    await assertCleanI18nPage(page, 'Patient Dashboard (ta)', { checkViewports: true });
    await page.screenshot({ path: path.join(screenshotDir, 'patient-dashboard-ta-1280.png'), fullPage: false });

    // Verify static single-row header layout across ALL 6 languages on Patient Dashboard (1280px)
    await page.setViewportSize({ width: 1280, height: 900 });
    for (const langCode of ['en', 'hi', 'ta', 'te', 'kn', 'ml']) {
      await selectLanguage(page, langCode);
      await page.waitForTimeout(200);
      const layout = await page.evaluate(() => {
        const hdr = document.querySelector('.app-header')?.getBoundingClientRect();
        const left = document.querySelector('.header-left')?.getBoundingClientRect();
        const right = document.querySelector('.header-right')?.getBoundingClientRect();
        return {
          headerHeight: Math.round(hdr?.height || 0),
          leftTop: Math.round(left?.top || 0),
          rightTop: Math.round(right?.top || 0),
          rightHeight: Math.round(right?.height || 0),
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth
        };
      });
      expect(layout.headerHeight, `${langCode}: header must stay 64px single row`).toBeLessThanOrEqual(66);
      expect(Math.abs(layout.leftTop - layout.rightTop), `${langCode}: header-left and header-right must stay aligned on same row`).toBeLessThan(12);
      expect(layout.rightHeight, `${langCode}: header-right controls must not wrap to multiple lines`).toBeLessThanOrEqual(48);
      expect(layout.scrollWidth, `${langCode}: no horizontal overflow at 1280px`).toBeLessThanOrEqual(layout.innerWidth + 2);
    }

    // Switch back to Hindi on Patient A, then Logout -> Guest device reverts to 'ta' (not Patient A's 'hi')
    await selectLanguage(page, 'hi');
    await page.waitForTimeout(300);
    await signOut(page);
    await expect(page.locator('html')).toHaveAttribute('lang', 'ta');

    // Login as Patient B (preferredLanguage null) on guest device currently 'ta' -> Patient B does NOT inherit Patient A's 'hi'
    await signIn(page, 'ragavi.patient@medibridge.org', 'PatientPass123!');
    await expect(page.locator('html')).toHaveAttribute('lang', 'ta');
    await assertCleanI18nPage(page, 'Patient B Isolated Account (ta)');
    await signOut(page);
  });

  test('4. Doctor Portal verification in Tamil and Hindi across viewports', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/login');
    await selectLanguage(page, 'en');
    await signIn(page, 'dr.revathi@medibridge.org', 'DoctorPass123!');

    await selectLanguage(page, 'ta');
    await assertCleanI18nPage(page, 'Doctor Portal Desk (ta)', { checkViewports: true });
    await page.screenshot({ path: path.join(screenshotDir, 'doctor-portal-ta-1280.png'), fullPage: false });

    await page.goto('/doctor-portal?tab=referrals');
    await assertCleanI18nPage(page, 'Doctor Portal Referrals (ta)');

    await page.goto('/doctor-portal?tab=availability');
    await assertCleanI18nPage(page, 'Doctor Portal Availability (ta)');

    await page.goto('/doctor-portal?tab=shared-records');
    await assertCleanI18nPage(page, 'Doctor Portal Shared with me (ta)', { checkViewports: true });

    await page.goto('/doctor-portal?tab=credentials');
    await assertCleanI18nPage(page, 'Doctor Portal Credentials (ta)');

    await selectLanguage(page, 'ml');
    await expect(page.getByTestId('draft-translation-banner')).toBeVisible({ timeout: 5_000 });
    await page.goto('/doctor-portal?tab=referrals');
    await assertCleanI18nPage(page, 'Doctor Portal Referrals (ml)');

    await selectLanguage(page, 'hi');
    await assertCleanI18nPage(page, 'Doctor Portal (hi)');

    await signOut(page);
  });

  test('5. Hospital Admin & Super-Admin Portals verification in Tamil and Hindi across viewports', async ({ page }) => {
    // Hospital Admin
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/login');
    await selectLanguage(page, 'en');
    await signIn(page, 'admin.kmch@medibridge.org', 'AdminPass123!');

    await selectLanguage(page, 'ta');
    await assertCleanI18nPage(page, 'Hospital Admin Overview (ta)', { checkViewports: true });
    await page.screenshot({ path: path.join(screenshotDir, 'hospital-admin-ta-1280.png'), fullPage: false });

    await page.goto('/admin-console?tab=doctors');
    await assertCleanI18nPage(page, 'Hospital Admin Doctors (ta)');

    await page.goto('/admin-console?tab=notifications');
    await assertCleanI18nPage(page, 'Hospital Admin Notifications (ta)');

    await selectLanguage(page, 'hi');
    await assertCleanI18nPage(page, 'Hospital Admin (hi)');
    await signOut(page);

    // Super-Admin
    await page.goto('/login');
    await selectLanguage(page, 'en');
    await signIn(page, 'superadmin@medibridge.org', 'SuperAdmin123!');

    await selectLanguage(page, 'ta');
    await assertCleanI18nPage(page, 'Super-Admin Platform (ta)', { checkViewports: true });
    await page.screenshot({ path: path.join(screenshotDir, 'super-admin-ta-1280.png'), fullPage: false });

    await page.goto('/admin-console?tab=approvals');
    await assertCleanI18nPage(page, 'Super-Admin Approvals (ta)');

    await selectLanguage(page, 'hi');
    await assertCleanI18nPage(page, 'Super-Admin (hi)');
    await signOut(page);
  });
});
