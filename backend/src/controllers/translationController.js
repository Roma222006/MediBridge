const translationService = require('../services/translationService');

class TranslationController {
  getLanguages(req, res) {
    res.json({
      success: true,
      data: {
        defaultLanguage: 'en',
        bhashiniConfigured: translationService.isConfigured(),
        languages: translationService.getSupportedLanguages()
      }
    });
  }

  async translate(req, res, next) {
    try {
      const { text, sourceLanguage = 'en', targetLanguage, context = 'general' } = req.body || {};
      const result = await translationService.translateText({
        text,
        sourceLanguage,
        targetLanguage,
        context
      });

      res.json({
        success: true,
        data: result
      });
    } catch (err) {
      next(err);
    }
  }

  async translateBatch(req, res, next) {
    try {
      const { items, sourceLanguage = 'en', targetLanguage, context = 'general' } = req.body || {};
      const result = await translationService.translateBatch({
        items,
        sourceLanguage,
        targetLanguage,
        context
      });

      res.json({
        success: true,
        data: result
      });
    } catch (err) {
      next(err);
    }
  }
}

module.exports = new TranslationController();
