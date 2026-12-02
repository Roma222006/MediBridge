const express = require('express');
const rateLimit = require('express-rate-limit');
const translationController = require('../controllers/translationController');

const router = express.Router();

const translationLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: {
      code: 'TRANSLATION_RATE_LIMITED',
      message: 'Too many translation requests from this IP. Please try again in a minute.'
    }
  }
});

router.get('/languages', (req, res) => translationController.getLanguages(req, res));
router.post('/', translationLimiter, (req, res, next) => translationController.translate(req, res, next));
router.post('/batch', translationLimiter, (req, res, next) => translationController.translateBatch(req, res, next));

module.exports = router;
