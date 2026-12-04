function errorHandler(err, req, res, next) {
  // Log concise sanitized error summary without leaking request PII or tokens
  if (process.env.NODE_ENV !== 'test') {
    console.error(`[Error] [${req.id || 'NO_ID'}] ${err.code || err.name || 'ERROR'}: ${err.message}`);
  }

  // Handle Mongoose CastError / ValidationError
  if (err.name === 'ValidationError') {
    return res.status(400).json({
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid input data',
        details: Object.values(err.errors).map((e) => e.message)
      }
    });
  }

  if (err.name === 'CastError') {
    return res.status(400).json({
      success: false,
      error: {
        code: 'INVALID_ID_FORMAT',
        message: `Invalid format for identifier: ${err.path}`
      }
    });
  }

  if (err.name === 'MulterError') {
    const isTooLarge = err.code === 'LIMIT_FILE_SIZE';
    return res.status(400).json({
      success: false,
      error: {
        code: isTooLarge ? 'FILE_TOO_LARGE' : 'UPLOAD_VALIDATION_ERROR',
        message: isTooLarge
          ? 'Uploaded file exceeds the 10 MB maximum size limit.'
          : (err.message || 'Invalid file upload request.')
      }
    });
  }

  // Handle MongoDB duplicate key error
  if (err.code === 11000) {
    const field = Object.keys(err.keyValue || {})[0] || 'field';
    return res.status(409).json({
      success: false,
      error: {
        code: 'DUPLICATE_RESOURCE',
        message: `A record with this ${field} already exists.`
      }
    });
  }

  const statusCode = err.statusCode || 500;
  const code = err.code || (statusCode === 500 ? 'INTERNAL_SERVER_ERROR' : 'APPLICATION_ERROR');
  const message = err.message || 'An unexpected error occurred';

  res.status(statusCode).json({
    success: false,
    error: {
      code,
      message,
      ...(err.details ? { details: err.details } : {}),
      ...(process.env.NODE_ENV === 'development' ? { stack: err.stack } : {})
    }
  });
}

module.exports = errorHandler;
