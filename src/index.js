import express from 'express';
import dotenv from 'dotenv';
import cors from 'cors';
import 'express-async-errors';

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

// Import middleware
import errorHandler from './middleware/errorHandler.js';

const app = express();
const PORT = process.env.PORT;

// Middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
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

app.get('/', (req, res) => {
  res.send('Welcome to Qatalyst API Backend!');
});

app.use(errorHandler);
 
app.listen(PORT, () => {
  console.log(`✓ Server running on http://localhost:${PORT}`);
});
