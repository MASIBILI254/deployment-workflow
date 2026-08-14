import Sentry from '../config/sentry.js';

export const errorHandler = (err, req, res, next) => {
  console.error('Error:', err);

  if (process.env.SENTRY_DSN) {
    Sentry.captureException(err, {
      tags: {
        route: req.route?.path || req.originalUrl,
        method: req.method,
      },

      user: req.user
        ? {
            id: req.user.id,
            email: req.user.email,
          }
        : undefined,

      extra: {
        query: req.query,
        params: req.params,
        // Avoid sending req.body automatically because it may contain
        // passwords, tokens, payment information, etc.
      },
    });
  }

  const status = err.status || 500;
  const message = err.message || 'Internal Server Error';

  res.status(status).json({
    error: {
      message,
      status,
      ...(process.env.NODE_ENV === 'development' && {
        stack: err.stack,
      }),
    },
  });
};

export default errorHandler;