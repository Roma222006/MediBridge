import { defineConfig } from '@playwright/test';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const backendDir = path.resolve(__dirname, '../backend');

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 90_000,
  expect: {
    timeout: 15_000
  },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:5055',
    channel: 'chrome',
    headless: true,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure'
  },
  webServer: {
    command: 'node src/server.js',
    cwd: backendDir,
    url: 'http://127.0.0.1:5055/health',
    reuseExistingServer: false,
    timeout: 45_000,
    env: {
      ...process.env,
      PORT: '5055',
      MONGODB_URI: 'mongodb://127.0.0.1:27017/medibridge_e2e_demo',
      NODE_ENV: 'development',
      DEMO_MODE: 'true',
      RATE_LIMIT_MAX: '2000'
    }
  }
});
