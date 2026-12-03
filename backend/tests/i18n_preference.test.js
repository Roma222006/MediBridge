const request = require('supertest');
const jwt = require('jsonwebtoken');
const config = require('../src/config');
const app = require('../src/app');
const User = require('../src/models/User');
const AuthService = require('../src/services/authService');

describe('Phase 2: User preferredLanguage & Runtime Translation Removal', () => {
  it('defaults User.preferredLanguage to null for new/legacy accounts so guest device choice applies on first login', () => {
    const user = new User({
      email: 'legacy@example.com',
      phone: '+919876543210',
      password: 'HashedPassword123!'
    });
    expect(user.preferredLanguage).toBeNull();
  });

  it('validates all 6 allowed languages (en, ta, hi, te, kn, ml) and rejects unsupported codes (fr, de, es)', () => {
    for (const code of ['en', 'ta', 'hi', 'te', 'kn', 'ml']) {
      const user = new User({
        email: `valid_${code}@example.com`,
        phone: '+919876543210',
        password: 'Password123!',
        preferredLanguage: code
      });
      expect(user.validateSync()).toBeUndefined();
    }

    for (const bad of ['fr', 'de', 'es']) {
      const invalidUser = new User({
        email: `bad_${bad}@example.com`,
        phone: '+919876543210',
        password: 'Password123!',
        preferredLanguage: bad
      });
      expect(invalidUser.validateSync()).toBeDefined();
    }
  });

  it('does NOT embed preferredLanguage in generated access JWT claims', async () => {
    const fakeUser = {
      _id: '507f1f77bcf86cd799439019',
      role: 'patient',
      hospitalId: null,
      tokenVersion: 0,
      preferredLanguage: 'ta'
    };
    const RefreshToken = require('../src/models/RefreshToken');
    const createSpy = jest.spyOn(RefreshToken, 'create').mockResolvedValue({});

    const tokens = await AuthService.generateTokens(fakeUser);
    const decoded = jwt.verify(tokens.accessToken, config.jwt.accessSecret);
    expect(decoded.preferredLanguage).toBeUndefined();
    expect(decoded.userId).toBe(fakeUser._id);

    createSpy.mockRestore();
  });

  it('rejects unauthenticated PATCH /api/v1/auth/preferred-language with 401 and allows authenticated updates', async () => {
    const unauth = await request(app)
      .patch('/api/v1/auth/preferred-language')
      .send({ preferredLanguage: 'ta' });
    expect(unauth.status).toBe(401);

    const fakeId = '507f1f77bcf86cd799439012';
    const findUserSpy = jest.spyOn(User, 'findById').mockResolvedValue({
      _id: fakeId,
      role: 'patient',
      isActive: true,
      tokenVersion: 0,
      accountStatus: 'ACTIVE',
      preferredLanguage: null
    });
    const updateSpy = jest.spyOn(User, 'findByIdAndUpdate').mockReturnValue({
      select: jest.fn().mockResolvedValue({ _id: fakeId, preferredLanguage: 'hi' })
    });

    const token = jwt.sign(
      { userId: fakeId, role: 'patient', tokenVersion: 0 },
      config.jwt.accessSecret,
      { expiresIn: '5m' }
    );

    const okRes = await request(app)
      .patch('/api/v1/auth/preferred-language')
      .set('Authorization', `Bearer ${token}`)
      .send({ preferredLanguage: 'hi' });
    expect(okRes.status).toBe(200);
    expect(okRes.body.data.preferredLanguage).toBe('hi');

    const badRes = await request(app)
      .patch('/api/v1/auth/preferred-language')
      .set('Authorization', `Bearer ${token}`)
      .send({ preferredLanguage: 'es' });
    expect(badRes.status).toBe(400);
    expect(badRes.body.error.code).toBe('INVALID_LANGUAGE');

    findUserSpy.mockRestore();
    updateSpy.mockRestore();
  });

  it('confirms runtime translation endpoint /api/v1/translate is removed (404)', async () => {
    const res = await request(app)
      .post('/api/v1/translate')
      .send({ text: 'Hello', targetLanguage: 'ta' });
    expect(res.status).toBe(404);
  });
});

describe('Phase 8: Server Notification Localization & Clinical Privacy', () => {
  const notificationTemplateService = require('../src/services/notificationTemplateService');
  const Notification = require('../src/models/Notification');

  it('renders identical operational events in English, Tamil, and Hindi from stored params', () => {
    const params = {
      referenceNumber: 'MB-20261202-XY91',
      date: '2026-12-03',
      startTime: '10:30'
    };

    const en = notificationTemplateService.renderMultiChannelNotification('BOOKING_CONFIRMED', params, 'en');
    const ta = notificationTemplateService.renderMultiChannelNotification('BOOKING_CONFIRMED', params, 'ta');
    const hi = notificationTemplateService.renderMultiChannelNotification('BOOKING_CONFIRMED', params, 'hi');

    expect(en.language).toBe('en');
    expect(en.inApp.title).toContain('Appointment Confirmed');
    expect(en.sms.encoding).toBe('GSM-7');
    expect(en.sms.maxSingleSegmentChars).toBe(160);
    expect(en.sms.providerVerificationStatus).toBe('GSM_STANDARD');

    expect(ta.language).toBe('ta');
    expect(ta.inApp.title).toContain('சந்திப்பு உறுதி செய்யப்பட்டது');
    expect(ta.email.subject).toContain('MB-20261202-XY91');
    expect(ta.sms.encoding).toBe('UCS-2');
    expect(ta.sms.maxSingleSegmentChars).toBe(70);
    expect(ta.sms.providerVerificationStatus).toBe('Needs verification with the SMS provider');

    expect(hi.language).toBe('hi');
    expect(hi.inApp.title).toContain('अपॉइंटमेंट की पुष्टि हुई');
    expect(hi.sms.encoding).toBe('UCS-2');
    expect(hi.sms.providerVerificationStatus).toBe('Needs verification with the SMS provider');
  });

  it('strips medical, clinical, and sensitive fields across all notification channels', () => {
    const unsafeParams = {
      referenceNumber: 'MB-20261202-PRIV',
      date: '2026-12-04',
      startTime: '11:00',
      diagnosis: 'Acute Myocardial Infarction',
      medication: 'Clopidogrel 75mg',
      symptoms: 'Chest pain',
      clinicalNotes: 'Confidential patient chart',
      labResults: 'Troponin positive',
      abhaId: '12-3456-7890-1234'
    };

    const multi = notificationTemplateService.renderMultiChannelNotification('APPOINTMENT_NEW', unsafeParams, 'ta');
    const serialized = JSON.stringify(multi);

    expect(serialized).not.toContain('Myocardial');
    expect(serialized).not.toContain('Clopidogrel');
    expect(serialized).not.toContain('Chest pain');
    expect(serialized).not.toContain('Confidential patient chart');
    expect(serialized).not.toContain('Troponin');
    expect(serialized).not.toContain('12-3456-7890-1234');
    expect(multi.email.clinicalDetailsIncluded).toBe(false);
    expect(multi.sms.clinicalDetailsIncluded).toBe(false);
    expect(multi.push.clinicalDetailsIncluded).toBe(false);
  });

  it('localizes /api/v1/doctor/notifications in the authenticated doctor preferredLanguage', async () => {
    const fakeDoctorUserId = '507f1f77bcf86cd799439031';
    const fakeHospitalId = '507f1f77bcf86cd799439041';
    const findUserSpy = jest.spyOn(User, 'findById').mockResolvedValue({
      _id: fakeDoctorUserId,
      role: 'doctor',
      hospitalId: fakeHospitalId,
      isActive: true,
      tokenVersion: 0,
      accountStatus: 'ACTIVE',
      preferredLanguage: 'ta'
    });

    const mockChain = {
      sort: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      populate: jest.fn().mockReturnThis(),
      lean: jest.fn().mockResolvedValue([
        {
          _id: '507f1f77bcf86cd799439099',
          type: 'APPOINTMENT_NEW',
          title: 'Appointment Confirmed (MB-20261202-TEST)',
          message: 'Your appointment MB-20261202-TEST on 2026-12-05 at 09:00 is confirmed.',
          params: {
            referenceNumber: 'MB-20261202-TEST',
            date: '2026-12-05',
            startTime: '09:00'
          },
          isRead: false
        }
      ])
    };
    const notifSpy = jest.spyOn(Notification, 'find').mockReturnValue(mockChain);

    const token = jwt.sign(
      { userId: fakeDoctorUserId, role: 'doctor', tokenVersion: 0 },
      config.jwt.accessSecret,
      { expiresIn: '5m' }
    );

    const res = await request(app)
      .get('/api/v1/doctor/notifications')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0].localizedLanguage).toBe('ta');
    expect(res.body.data[0].localizedTitle).toContain('சந்திப்பு உறுதி செய்யப்பட்டது');
    expect(res.body.data[0].title).toContain('MB-20261202-TEST');

    findUserSpy.mockRestore();
    notifSpy.mockRestore();
  });
});
