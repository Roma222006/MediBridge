const authService = require('../services/authService');
const { isDemoModeEnabled } = require('../utils/demoGuard');

class AuthController {
  async getDemoConfig(req, res) {
    const demoMode = isDemoModeEnabled();
    if (!demoMode) {
      return res.json({
        success: true,
        data: { demoMode: false, accounts: [] }
      });
    }
    res.json({
      success: true,
      data: {
        demoMode: true,
        accounts: [
          { role: 'patient', label: 'Patient (Lead: Roma R)', email: 'roma.patient@medibridge.org' },
          { role: 'patient', label: 'Patient (Peer: Ragavi R)', email: 'ragavi.patient@medibridge.org' },
          { role: 'doctor', label: 'Doctor (City: Dr. M. Revathi)', email: 'dr.revathi@medibridge.org' },
          { role: 'doctor', label: 'Doctor (Rural: Dr. P. Arumugam)', email: 'dr.arumugam@medibridge.org' },
          { role: 'hospital_admin', label: 'Hospital Admin (KMCH)', email: 'admin.kmch@medibridge.org' },
          { role: 'super_admin', label: 'Super Admin', email: 'superadmin@medibridge.org' }
        ]
      }
    });
  }

  async demoLogin(req, res, next) {
    try {
      const { email, role } = req.body || {};
      const result = await authService.demoLogin({
        email,
        role,
        ipAddress: req.ip,
        userAgent: req.headers['user-agent']
      });
      res.json({
        success: true,
        data: result
      });
    } catch (err) {
      next(err);
    }
  }
  async register(req, res, next) {
    try {
      const { email, phone, password, role, hospitalId, fullName, ...extra } = req.body;
      if (!email || !phone || !password) {
        return res.status(400).json({
          success: false,
          error: { code: 'MISSING_FIELDS', message: 'Email, phone, and password are required.' }
        });
      }

      const result = await authService.register({
        email,
        phone,
        password,
        role,
        hospitalId,
        fullName,
        ...extra
      });

      res.status(201).json({
        success: true,
        data: result
      });
    } catch (err) {
      next(err);
    }
  }

  async login(req, res, next) {
    try {
      const { email, password, mfaCode } = req.body;
      if (!email || !password) {
        return res.status(400).json({
          success: false,
          error: { code: 'MISSING_FIELDS', message: 'Email and password are required.' }
        });
      }

      const result = await authService.login({
        email,
        password,
        mfaCode,
        ipAddress: req.ip,
        userAgent: req.headers['user-agent']
      });

      res.json({
        success: true,
        data: result
      });
    } catch (err) {
      next(err);
    }
  }

  async refreshToken(req, res, next) {
    try {
      const { refreshToken } = req.body;
      const tokens = await authService.rotateRefreshToken(refreshToken);
      res.json({
        success: true,
        data: tokens
      });
    } catch (err) {
      next(err);
    }
  }

  async logout(req, res, next) {
    try {
      const { refreshToken } = req.body;
      await authService.logout(refreshToken);
      res.json({
        success: true,
        message: 'Logged out successfully.'
      });
    } catch (err) {
      next(err);
    }
  }

  async revokeAllSessions(req, res, next) {
    try {
      await authService.revokeAllSessions(req.user._id);
      res.json({
        success: true,
        message: 'All active sessions have been invalidated.'
      });
    } catch (err) {
      next(err);
    }
  }

  async getMe(req, res, next) {
    try {
      const user = await authService.getMe(req.user._id);
      res.json({
        success: true,
        data: user
      });
    } catch (err) {
      next(err);
    }
  }

  async updatePreferredLanguage(req, res, next) {
    try {
      const result = await authService.updatePreferredLanguage(req.user._id, req.body?.preferredLanguage);
      res.json({
        success: true,
        data: result
      });
    } catch (err) {
      next(err);
    }
  }
}

module.exports = new AuthController();
