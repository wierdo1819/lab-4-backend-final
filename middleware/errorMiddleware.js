function notFoundHandler(req, res, next) {
  if (req.originalUrl.startsWith('/api')) {
    return res.status(404).json({ message: `Route not found: ${req.method} ${req.originalUrl}` });
  }
  return next();
}

function errorHandler(err, req, res, next) {
  console.error('[error]', err);
  if (res.headersSent) {
    return next(err);
  }
  const status = err.statusCode || 500;
  return res.status(status).json({
    message: err.message || 'Internal server error',
  });
}

module.exports = {
  notFoundHandler,
  errorHandler,
};
