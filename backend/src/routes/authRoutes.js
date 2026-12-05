const express = require('express');
const rateLimit = require('express-rate-limit');
const router = express.Router();
const authController = require('../controllers/authController');
const authMiddleware = require('../middlewares/authMiddleware');

const demoLoginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.DEMO_RATE_LIMIT_MAX || (process.env.NODE_ENV === 'test' ? 100 : 30)),
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: {
      code: 'TOO_MANY_REQUESTS',
      message: 'Too many demo login attempts. Please wait and retry.'
    }
  }
});

router.get('/demo-config', (req, res) => authController.getDemoConfig(req, res));
router.post('/demo-login', demoLoginLimiter, (req, res, next) => authController.demoLogin(req, res, next));
router.post('/register', (req, res, next) => authController.register(req, res, next));
router.post('/login', (req, res, next) => authController.login(req, res, next));
router.post('/refresh-token', (req, res, next) => authController.refreshToken(req, res, next));
router.post('/logout', (req, res, next) => authController.logout(req, res, next));

// Protected routes
router.use(authMiddleware);
router.get('/me', (req, res, next) => authController.getMe(req, res, next));
router.patch('/preferred-language', (req, res, next) => authController.updatePreferredLanguage(req, res, next));
router.post('/revoke-all-sessions', (req, res, next) => authController.revokeAllSessions(req, res, next));

module.exports = router;
