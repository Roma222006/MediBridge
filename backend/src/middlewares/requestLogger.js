const { v4: uuidv4 } = require('uuid');

function requestLogger(req, res, next) {
  const requestId = req.headers['x-request-id'] || uuidv4();
  req.id = requestId;
  res.setHeader('X-Request-Id', requestId);
  req.startTime = Date.now();

  res.on('finish', () => {
    const duration = Date.now() - req.startTime;
    // Log structured message strictly omitting query tokens, emails, phones, or auth payloads
    const safePath = String(req.path || (req.originalUrl || '').split('?')[0] || '/');
    if (process.env.NODE_ENV !== 'test') {
      console.log(
        JSON.stringify({
          time: new Date().toISOString(),
          requestId,
          method: req.method,
          path: safePath,
          status: res.statusCode,
          durationMs: duration
        })
      );
    }
  });

  next();
}

module.exports = requestLogger;
