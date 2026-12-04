const fs = require('fs');
const path = require('path');
const express = require('express');
const request = require('supertest');
const requestLogger = require('../src/middlewares/requestLogger');
const errorHandler = require('../src/middlewares/errorHandler');

function walkFiles(dir, exts) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full, exts));
    } else if (exts.some((ext) => entry.name.endsWith(ext))) {
      results.push(full);
    }
  }
  return results;
}

describe('Phase 7 Gate: Data Consistency & Zero PII in Logs/URLs/Errors', () => {
  test('frontend and seed source contain zero inconsistent Dr. Sundar M, fabricated KMCH UHID, or Race Course PII strings', () => {
    const frontendSrc = path.resolve(__dirname, '../../frontend/src');
    const seedFile = path.resolve(__dirname, '../src/seeds/seedDemoData.js');
    const files = [...walkFiles(frontendSrc, ['.js', '.jsx']), seedFile];

    const forbiddenPatterns = [
      { label: 'Dr. Sundar M', regex: /Dr\.?\s+Sundar M\b/i },
      { label: 'UHID: KMCH-', regex: /UHID:\s*KMCH-/i },
      { label: 'KMCH- Patient ID template', regex: />KMCH-\$\{/ },
      { label: 'Hardcoded Race Course address', regex: /42\/1 Race Course Road/i },
      { label: 'Hardcoded Star Health policy #SH-884192', regex: /#SH-884192/i }
    ];

    const violations = [];
    for (const file of files) {
      const text = fs.readFileSync(file, 'utf8');
      for (const { label, regex } of forbiddenPatterns) {
        if (regex.test(text)) {
          violations.push(`${path.basename(file)}: matched ${label}`);
        }
      }
    }
    expect(violations).toEqual([]);
  });

  test('requestLogger strips query tokens/PII from logged URLs and omits client IP from structured logs', async () => {
    const prevEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'development';
    const logged = [];
    const logSpy = jest.spyOn(console, 'log').mockImplementation((msg) => logged.push(String(msg)));

    try {
      const miniApp = express();
      miniApp.use(requestLogger);
      miniApp.get('/api/v1/vault/files/download', (req, res) => res.json({ ok: true }));

      await request(miniApp).get('/api/v1/vault/files/download?token=SECRET_JWT_123&email=patient@pii.org');
      expect(logged.length).toBe(1);
      const parsed = JSON.parse(logged[0]);
      expect(parsed.path).toBe('/api/v1/vault/files/download');
      expect(logged[0]).not.toContain('SECRET_JWT_123');
      expect(logged[0]).not.toContain('patient@pii.org');
      expect(parsed.ip).toBeUndefined();
    } finally {
      logSpy.mockRestore();
      process.env.NODE_ENV = prevEnv;
    }
  });

  test('errorHandler omits stack traces outside development and does not echo request PII', async () => {
    const prevEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

    try {
      const miniApp = express();
      miniApp.get('/boom', (_req, _res, next) => {
        const e = new Error('Unexpected database query error');
        e.statusCode = 500;
        next(e);
      });
      miniApp.use(errorHandler);

      const res = await request(miniApp).get('/boom');
      expect(res.status).toBe(500);
      expect(res.body.error.stack).toBeUndefined();
      expect(JSON.stringify(res.body)).not.toContain('authorization');
    } finally {
      errSpy.mockRestore();
      process.env.NODE_ENV = prevEnv;
    }
  });
});
