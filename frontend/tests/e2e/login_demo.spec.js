import { test, expect } from '@playwright/test';
import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const backendDir = path.resolve(__dirname, '../../../backend');
const uiDocsDir = path.resolve(__dirname, '../../../docs/ui/login');
const distAssetsDir = path.resolve(__dirname, '../../dist/assets');

test.describe('Login Screen & Demo Mode Presentation Readiness', () => {
  test.beforeAll(() => {
    fs.mkdirSync(uiDocsDir, { recursive: true });
    const seedEnv = {
      ...process.env,
      DEMO_MODE: 'true',
      MONGODB_URI: 'mongodb://127.0.0.1:27017/medibridge_e2e_demo'
    };
    execFileSync('node', ['src/seeds/seedDemoData.js', '--reset'], { cwd: backendDir, env: seedEnv, stdio: 'inherit' });
    execFileSync('node', ['src/seeds/seedSuperAdminData.js'], { cwd: backendDir, env: seedEnv, stdio: 'inherit' });
  });

  test('renders clean Pale Rose login UI, hides internal strings, switches all 4 roles cleanly, and captures responsive viewports', async ({ page }) => {
    const consoleErrors = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/login');

    const banner = page.getByTestId('login-demo-banner');
    await expect(banner).toBeVisible();
    await expect(banner).toHaveText('Demonstration environment. All accounts and records are synthetic.');

    const panel = page.getByTestId('login-demo-panel');
    await expect(panel).toBeVisible();
    await expect(panel).toContainText('Demo accounts (synthetic data)');
    await expect(page.getByTestId('superadmin-demo-note')).toHaveText(
      'Demo accounts skip the second sign-in step. Real accounts use it.'
    );

    const domText = await page.locator('#root').innerText();
    expect(domText).not.toMatch(/\bbypass\b|DEMO_MODE|DEMO_LOGIN_SUCCESS/i);

    const hasBgImage = await page.evaluate(() => {
      const bg = getComputedStyle(document.querySelector('.login-demo-page')).backgroundImage;
      return Boolean(bg && bg !== 'none' && bg.includes('url('));
    });
    expect(hasBgImage).toBe(true);

    // Check responsive widths (1280, 768, 390, 360) with zero horizontal scroll & >=44px role buttons
    for (const width of [1280, 768, 390, 360]) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(150);

      const layoutMetrics = await page.evaluate(() => {
        const docWidth = document.documentElement.scrollWidth;
        const winWidth = window.innerWidth;
        const card = document.querySelector('.login-demo-card');
        const cardRect = card ? card.getBoundingClientRect() : null;
        const buttons = Array.from(document.querySelectorAll('.demo-role-btn'));
        const minBtnHeight = buttons.reduce((min, el) => Math.min(min, el.getBoundingClientRect().height), Infinity);
        return {
          docWidth,
          winWidth,
          cardLeft: cardRect ? cardRect.left : 0,
          cardRight: cardRect ? cardRect.right : 0,
          minBtnHeight,
          buttonCount: buttons.length
        };
      });

      expect(layoutMetrics.docWidth, `Horizontal overflow at width=${width}`).toBeLessThanOrEqual(layoutMetrics.winWidth + 1);
      expect(layoutMetrics.buttonCount).toBe(4);
      expect(layoutMetrics.minBtnHeight, `Button < 44px at width=${width}`).toBeGreaterThanOrEqual(43.5);
      expect(layoutMetrics.cardRight, `Card clipped at width=${width}`).toBeLessThanOrEqual(layoutMetrics.winWidth + 1);

      await page.screenshot({ path: path.join(uiDocsDir, `after-${width}.png`), fullPage: true });
    }

    await page.setViewportSize({ width: 1280, height: 900 });

    // Sign in with all 4 synthetic demo buttons sequentially & log out cleanly
    const roleChecks = [
      { role: 'patient', expectedUrl: /\/patient-dashboard/ },
      { role: 'doctor', expectedUrl: /\/doctor-portal/ },
      { role: 'hospital_admin', expectedUrl: /\/admin-console/ },
      { role: 'super_admin', expectedUrl: /\/admin-console\?tab=platform/ }
    ];

    for (const item of roleChecks) {
      await expect(page.getByTestId(`demo-login-${item.role}`)).toBeVisible();
      await page.getByTestId(`demo-login-${item.role}`).click();
      await expect(page).toHaveURL(item.expectedUrl, { timeout: 20_000 });
      await expect(page.getByTestId('header-demo-tag')).toBeVisible({ timeout: 10_000 });
      await expect(page.getByTestId('superadmin-demo-banner')).toHaveCount(0);

      const portalText = await page.locator('#root').innerText();
      expect(portalText).not.toMatch(/DEMO_MODE|DEMO_LOGIN_SUCCESS|MFA step is bypassed/i);

      const logoutBtn = page.locator('header button:has(svg.lucide-log-out):visible').first();
      await expect(logoutBtn).toBeVisible();
      await logoutBtn.click();
      await expect(page).toHaveURL(/\/login/, { timeout: 15_000 });
    }

    expect(consoleErrors, `Unexpected console errors: ${consoleErrors.join('; ')}`).toEqual([]);
  });

  test('hides demo banner & demo panel cleanly when /auth/demo-config returns demoMode: false', async ({ browser }) => {
    const context = await browser.newContext();
    const page = await context.newPage();

    await page.route('**/api/v1/auth/demo-config', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: { demoMode: false, roles: [] } })
      });
    });

    await page.goto('/login');
    await expect(page.locator('#login-email')).toBeVisible();
    await expect(page.getByTestId('login-demo-banner')).toHaveCount(0);
    await expect(page.getByTestId('login-demo-panel')).toHaveCount(0);
    await context.close();
  });

  test('built frontend JS assets contain zero internal bypass terms or leaked demo passwords', async () => {
    if (!fs.existsSync(distAssetsDir)) {
      test.skip(true, 'dist/assets not built yet');
      return;
    }
    const jsFiles = fs.readdirSync(distAssetsDir).filter((f) => f.endsWith('.js'));
    expect(jsFiles.length).toBeGreaterThan(0);

    for (const file of jsFiles) {
      const content = fs.readFileSync(path.join(distAssetsDir, file), 'utf8');
      expect(content, `Forbidden term in ${file}`).not.toMatch(/DEMO_LOGIN_SUCCESS|MFA step is bypassed|SuperAdmin123!|PatientPass123!|DoctorPass123!|AdminPass123!/);
    }
  });
});
