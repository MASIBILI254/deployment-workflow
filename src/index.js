import express from 'express';
import dotenv from 'dotenv';
import cors from 'cors';
import 'express-async-errors';
import helmet from 'helmet';

dotenv.config();
 //Import routes
import authRoutes from './routes/auth.js';
import userRoutes from './routes/users.js';
import organizationRoutes from './routes/organizations.js';
import branchRoutes from './routes/branches.js';
import staffRoutes from './routes/staff.js';
import deviceRoutes from './routes/devices.js';
import queueRoutes from './routes/queue.js';
import servicesRoutes from './routes/services.js';
import ticketsRoutes from './routes/tickets.js';
import analyticsRoutes from './routes/analytics.js';
import auditLogRoutes from './routes/auditLogs.js';
import notificationsRoutes from './routes/notifications.js';
import billingRoutes from './routes/billing.js';
import settingsRoutes from './routes/settings.js';
import counterRoutes from './routes/counter.js';
import creditsRoutes from './routes/credits.js';
import passesRoutes from './routes/passes.js';
import transactionRoutes from './routes/transactions.js';
import { handleFlutterwaveWebhook } from './services/webhookHandler.js';
import Sentry from './config/sentry.js';

// Import middleware
import errorHandler from './middleware/errorHandler.js';
import {securityMiddleware} from './middleware/securitymiddleware.js';

const app = express();
const PORT = process.env.PORT;

// Middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Sentry request handler - captures request data and context
if (process.env.SENTRY_DSN) {
  app.use(Sentry.Handlers.requestHandler());
}

// Rate limiting
app.use(securityMiddleware);
// CORS configuration 
app.use(cors({
  origin: '*',
  methods: ['GET', 'POST', 'PUT', 'DELETE'],
  allowedHeaders: ['Content-Type', 'Authorization']
}));




// API Routes

app.use('/auth', authRoutes);
app.use('/users', userRoutes);
app.use('/organizations', organizationRoutes);
app.use('/branches', branchRoutes);
app.use('/staff', staffRoutes);
app.use('/api/devices', deviceRoutes);
app.use('/queue', queueRoutes);
app.use('/services', servicesRoutes);
app.use('/counters', counterRoutes);
app.use('/tickets', ticketsRoutes);
app.use('/analytics', analyticsRoutes);
app.use('/api/audit-logs', auditLogRoutes);
app.use('/api/notifications', notificationsRoutes);
app.use('/billing', billingRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/credits', creditsRoutes);
app.use('/api/passes', passesRoutes);
app.use('/api/transactions', transactionRoutes);

// Webhook endpoint (no auth - verified by signature)
app.post('/api/webhooks/flutterwave', express.raw({ type: '*/*' }), handleFlutterwaveWebhook);

app.get('/api/health', (req, res) => {
  res.status(200).json({
    status: 'ok',
    environment: process.env.NODE_ENV || 'development',
    sentryEnabled: !!process.env.SENTRY_DSN,
    timestamp: new Date().toISOString(),
      uptime: process.uptime(),
  });
});

app.get('/', (req, res) => {
  res.send('Welcome to Qatalyst API Backend!');
});

// Test endpoint to verify Sentry is capturing errors
app.get('/debug/sentry-test', (req, res) => {
  const sentryEnabled = !!process.env.SENTRY_DSN;

  if (sentryEnabled && Sentry && typeof Sentry.captureException === 'function') {
    try {
      throw new Error('Sentry test error - verify this appears in your Sentry dashboard');
    } catch (err) {
      Sentry.captureException(err);
    }
  }

  if (sentryEnabled && Sentry && typeof Sentry.captureMessage === 'function') {
    Sentry.captureMessage('Sentry test message from /debug/sentry-test', 'info');
  }

  res.status(200).json({ ok: true, sentryEnabled, message: 'Test event sent to Sentry if enabled' });
});

// Sentry error handler - processes errors and prepares them for Sentry
if (process.env.SENTRY_DSN) {
  app.use(Sentry.Handlers.errorHandler());
}

app.use(errorHandler);
 
app.listen(PORT, () => {
  console.log(`✓ Server running on http://localhost:${PORT}`);
});
