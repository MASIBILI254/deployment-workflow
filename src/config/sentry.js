import * as Sentry from '@sentry/node';

const sentryDsn = process.env.SENTRY_DSN;

if (sentryDsn) {
  Sentry.init({
    dsn: sentryDsn,
    environment: process.env.SENTRY_ENVIRONMENT || process.env.NODE_ENV || 'development',
    tracesSampleRate: process.env.NODE_ENV === 'production' ? 0.2 : 1.0,
    profilesSampleRate: process.env.NODE_ENV === 'production' ? 0.1 : 1.0,
    sendDefaultPii: false,
    attachStacktrace: true,
    integrations: [
      Sentry.httpIntegration(),
      Sentry.expressIntegration({ request: true, serverName: false }),
    ],
  });
  console.log('✓ Sentry initialized with DSN:');
} else {
  console.log('ℹ Sentry is disabled: set SENTRY_DSN in .env to enable error reporting.');
}

export default Sentry;
