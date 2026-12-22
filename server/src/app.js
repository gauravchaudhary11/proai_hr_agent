import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import helmet from 'helmet';
import { config } from './config.js';
import { ROLES } from './constants.js';
import { requireAuth, requireRole } from './middleware/auth.js';
import { errorHandler, notFound } from './middleware/errorHandler.js';
import authRoutes from './routes/authRoutes.js';
import commandRoutes from './routes/commandRoutes.js';
import cronRoutes from './routes/cronRoutes.js';
import dashboardRoutes from './routes/dashboardRoutes.js';
import employeeRoutes from './routes/employeeRoutes.js';
import historyRoutes from './routes/historyRoutes.js';
import notificationRoutes from './routes/notificationRoutes.js';
import recommendationRoutes from './routes/recommendationRoutes.js';
import replyRoutes from './routes/replyRoutes.js';
import scanRoutes from './routes/scanRoutes.js';
import taskRoutes from './routes/taskRoutes.js';

const app = express();
if (config.isProduction) app.set('trust proxy', 1); // the hosting service sits in front of this server
app.use(helmet());
app.use(express.json({ limit: '50kb' }));

app.get('/api/health', (req, res) => res.json({ ok: true }));
app.use('/api/auth', authRoutes);
app.use('/api/cron', cronRoutes); // protected by CRON_SECRET

// Any signed-in user
app.use('/api/notifications', requireAuth, notificationRoutes);

// HR only
const hrOnly = [requireAuth, requireRole(ROLES.HR)];
app.use('/api/dashboard', hrOnly, dashboardRoutes);
app.use('/api/scan', hrOnly, scanRoutes);
app.use('/api/employees', hrOnly, employeeRoutes);
app.use('/api/tasks', hrOnly, taskRoutes);
app.use('/api/recommendations', hrOnly, recommendationRoutes);
app.use('/api/commands', hrOnly, commandRoutes);
app.use('/api/replies', hrOnly, replyRoutes);
app.use('/api/history', hrOnly, historyRoutes);

// After "npm run build" in client, this server also serves the website.
const website = fileURLToPath(new URL('../../client/dist', import.meta.url));
if (existsSync(website)) {
  app.use(express.static(website));
  app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/api')) return next();
    res.sendFile('index.html', { root: website });
  });
}

// Express 5 sends errors from async controllers here, so controllers do not need try/catch.
app.use(notFound);
app.use(errorHandler);

export default app;
