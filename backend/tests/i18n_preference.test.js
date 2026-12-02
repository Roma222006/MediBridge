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

  it('validates allowed languages (en, ta, hi) and rejects unsupported codes (fr, te, etc.)', () => {
    for (const code of ['en', 'ta', 'hi']) {
      const user = new User({
        email: `valid_${code}@example.com`,
        phone: '+919876543210',
        password: 'Password123!',
        preferredLanguage: code
      });
      expect(user.validateSync()).toBeUndefined();
    }

    for (const bad of ['fr', 'de', 'te']) {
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
      .send({ preferredLanguage: 'te' });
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
