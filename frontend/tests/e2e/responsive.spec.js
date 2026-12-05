import { test, expect } from '@playwright/test';
import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const backendDir = path.resolve(__dirname, '../../../backend');
const screenshotDir = path.resolve(__dirname, '../../../docs/responsive');

const VIEWPORTS = [
  { name: 'desktop-1440', width: 1440, height: 900 },
  { name: 'laptop-1024', width: 1024, height: 900 },
  { name: 'tablet-768', width: 768, height: 1024 },
  { name: 'mobile-390', width: 390, height: 844 },
  { name: 'mobile-360', width: 360, height: 800 },
  { name: 'mobile-320', width: 320, height: 640 }
];

async function signIn(page, email, password) {
  await page.goto('/login');
  await expect(page.locator('form input[type="email"]')).toBeVisible({ timeout: 15_000 });
  await page.fill('form input[type="email"]', email);
  await page.fill('form input[type="password"]', password);
  await page.click('form button[type="submit"]');
  await page.waitForURL((url) => !url.pathname.endsWith('/login'), { timeout: 20_000 });
  await page.waitForTimeout(300);
}

async function signOut(page) {
  const logoutBtn = page.locator('header button:has(svg.lucide-log-out):visible').first();
  await expect(logoutBtn).toBeVisible({ timeout: 15_000 });
  await logoutBtn.click();
  await page.waitForURL((url) => url.pathname.endsWith('/login'), { timeout: 15_000 });
  await expect(page.locator('form input[type="email"]')).toBeVisible({ timeout: 15_000 });
}

async function assertNoHorizontalOverflow(page, label) {
  const dims = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth
  }));
  expect(
    dims.scrollWidth,
    `Horizontal overflow at ${label}: scrollWidth=${dims.scrollWidth} > innerWidth=${dims.innerWidth}`
  ).toBeLessThanOrEqual(dims.innerWidth + 1);
}

async function assertMobileTapTargets(page, label) {
  const offenders = await page.evaluate(() => {
    const selectors = [
      'header button.header-menu-btn',
      'header button.header-notification-btn',
      'main button.btn',
      'main .tab-btn',
      'main input:not([type="checkbox"]):not([type="radio"])',
      'main select'
    ];
    const seen = new Set();
    const bad = [];
    for (const sel of selectors) {
      for (const el of document.querySelectorAll(sel)) {
        if (seen.has(el)) continue;
        seen.add(el);
        const style = window.getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden') continue;
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) continue;
        if (rect.height < 43) {
          bad.push({
            tag: el.tagName,
            cls: String(el.className || ''),
            text: String(el.textContent || '').trim().slice(0, 30),
            height: Math.round(rect.height)
          });
        }
      }
    }
    return bad;
  });
  expect(offenders, `Undersized touch targets at ${label}: ${JSON.stringify(offenders)}`).toEqual([]);
}

test.describe.serial('Section 9: Multi-Viewport Responsive & Accessibility Verification', () => {
  let consoleErrors = [];
  let pageErrors = [];

  test.beforeAll(() => {
    fs.mkdirSync(screenshotDir, { recursive: true });
    const seedEnv = {
      ...process.env,
      DEMO_MODE: 'true',
      MONGODB_URI: 'mongodb://127.0.0.1:27017/medibridge_e2e_demo'
    };
    execFileSync('node', ['src/seeds/seedDemoData.js', '--reset'], { cwd: backendDir, env: seedEnv, stdio: 'inherit' });
    execFileSync('node', ['src/seeds/seedSuperAdminData.js'], { cwd: backendDir, env: seedEnv, stdio: 'inherit' });
  });

  test('R1. Patient Portal responsive layout across desktop, tablet and mobile viewports', async ({ page }) => {
    consoleErrors = [];
    pageErrors = [];
    page.on('console', (m) => {
      if (m.type() === 'error') consoleErrors.push(m.text());
    });
    page.on('pageerror', (e) => pageErrors.push(e.message));

    await signIn(page, 'roma.patient@medibridge.org', 'PatientPass123!');

    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      for (const route of ['/discover', '/patient-dashboard', '/emergency']) {
        await page.goto(route);
        await page.waitForTimeout(250);
        await assertNoHorizontalOverflow(page, `patient ${route} @ ${vp.name}`);
        if (vp.width <= 768 && vp.width >= 360 && route === '/patient-dashboard') {
          await assertMobileTapTargets(page, `patient ${route} @ ${vp.name}`);
        }
      }
      if (vp.width === 1440) {
        await page.goto('/patient-dashboard');
        await page.waitForTimeout(250);
        await page.screenshot({ path: path.join(screenshotDir, 'patient-desktop-1440.png'), fullPage: false });
      }
      if (vp.width === 390) {
        await page.goto('/patient-dashboard');
        await page.waitForTimeout(250);
        await page.screenshot({ path: path.join(screenshotDir, 'patient-mobile-390.png'), fullPage: false });
      }
    }

    expect(pageErrors).toEqual([]);
    expect(consoleErrors.filter((e) => !e.includes('favicon'))).toEqual([]);
    await signOut(page);
  });

  test('R2. Doctor Portal responsive layout across desktop, tablet and mobile viewports', async ({ page }) => {
    consoleErrors = [];
    pageErrors = [];
    page.on('console', (m) => {
      if (m.type() === 'error') consoleErrors.push(m.text());
    });
    page.on('pageerror', (e) => pageErrors.push(e.message));

    await signIn(page, 'dr.revathi@medibridge.org', 'DoctorPass123!');

    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto('/doctor-portal');
      await page.waitForTimeout(250);
      await assertNoHorizontalOverflow(page, `doctor @ ${vp.name}`);
      if (vp.width <= 768 && vp.width >= 360) {
        await assertMobileTapTargets(page, `doctor @ ${vp.name}`);
      }
      if (vp.width === 1440) {
        await page.screenshot({ path: path.join(screenshotDir, 'doctor-desktop-1440.png'), fullPage: false });
      }
      if (vp.width === 390) {
        await page.screenshot({ path: path.join(screenshotDir, 'doctor-mobile-390.png'), fullPage: false });
      }
    }

    expect(pageErrors).toEqual([]);
    expect(consoleErrors.filter((e) => !e.includes('favicon'))).toEqual([]);
    await signOut(page);
  });

  test('R3. Hospital Admin Portal responsive layout, accessible drawer Escape/focus return & screenshots', async ({ page }) => {
    consoleErrors = [];
    pageErrors = [];
    page.on('console', (m) => {
      if (m.type() === 'error') consoleErrors.push(m.text());
    });
    page.on('pageerror', (e) => pageErrors.push(e.message));

    await signIn(page, 'admin.kmch@medibridge.org', 'AdminPass123!');

    const adminRoutes = [
      '/admin-console',
      '/admin-console?tab=doctors',
      '/admin-console?tab=departments',
      '/admin-console?tab=leave-management',
      '/admin-console?tab=appointments',
      '/admin-console?tab=beds'
    ];

    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      for (const route of adminRoutes) {
        await page.goto(route);
        await page.waitForTimeout(250);
        await assertNoHorizontalOverflow(page, `admin ${route} @ ${vp.name}`);
        if (vp.width <= 768 && vp.width >= 360 && route === '/admin-console') {
          await assertMobileTapTargets(page, `admin ${route} @ ${vp.name}`);
        }
      }
    }

    // Accessible mobile drawer open -> Escape closes -> focus returns to toggle button
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/admin-console');
    await page.waitForTimeout(250);
    const menuBtn = page.locator('button.header-menu-btn');
    await expect(menuBtn).toBeVisible();
    await menuBtn.focus();
    await menuBtn.click();
    await expect(page.locator('aside.sidebar.open')).toBeVisible();
    await page.waitForTimeout(100);
    await page.keyboard.press('Escape');
    await expect(page.locator('aside.sidebar.open')).toHaveCount(0);
    await page.waitForTimeout(100);
    const activeIsMenuBtn = await page.evaluate(() => document.activeElement?.classList.contains('header-menu-btn'));
    expect(activeIsMenuBtn).toBe(true);

    // Desktop & Mobile Admin Screenshots
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/admin-console');
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(screenshotDir, 'admin-dashboard-1440.png'), fullPage: false });

    await page.goto('/admin-console?tab=departments');
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(screenshotDir, 'admin-departments-1440.png'), fullPage: false });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/admin-console');
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(screenshotDir, 'admin-dashboard-390.png'), fullPage: false });

    await page.goto('/admin-console?tab=doctors');
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(screenshotDir, 'admin-doctors-390.png'), fullPage: false });

    await page.goto('/admin-console?tab=leave-management');
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(screenshotDir, 'admin-leaves-390.png'), fullPage: false });

    expect(pageErrors).toEqual([]);
    expect(consoleErrors.filter((e) => !e.includes('favicon'))).toEqual([]);
    await signOut(page);
  });

  test('R4. Super-Admin Portal responsive layout across desktop and mobile viewports', async ({ page }) => {
    consoleErrors = [];
    pageErrors = [];
    page.on('console', (m) => {
      if (m.type() === 'error') consoleErrors.push(m.text());
    });
    page.on('pageerror', (e) => pageErrors.push(e.message));

    await signIn(page, 'superadmin@medibridge.org', 'SuperAdmin123!');

    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto('/admin-console?tab=platform');
      await page.waitForTimeout(250);
      await assertNoHorizontalOverflow(page, `superadmin @ ${vp.name}`);
      if (vp.width <= 768 && vp.width >= 360) {
        await assertMobileTapTargets(page, `superadmin @ ${vp.name}`);
      }
      if (vp.width === 1440) {
        await page.screenshot({ path: path.join(screenshotDir, 'superadmin-1440.png'), fullPage: false });
      }
      if (vp.width === 390) {
        await page.screenshot({ path: path.join(screenshotDir, 'superadmin-390.png'), fullPage: false });
      }
    }

    expect(pageErrors).toEqual([]);
    expect(consoleErrors.filter((e) => !e.includes('favicon'))).toEqual([]);
    await signOut(page);
  });
});
