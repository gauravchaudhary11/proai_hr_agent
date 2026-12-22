import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const envPath = fileURLToPath(new URL('../.env', import.meta.url));
if (existsSync(envPath)) process.loadEnvFile(envPath);
const env = process.env;
const isProduction = env.NODE_ENV === 'production';

function requireSecret(name) {
  if (!env[name] || env[name].length < 32) throw new Error(`${name} is missing or shorter than 32 characters. See .env.example.`);
}
requireSecret('JWT_SECRET');
if (env.CRON_SECRET) requireSecret('CRON_SECRET');
if (isProduction && !env.MONGODB_URI) throw new Error('MONGODB_URI is missing.');

export const config = {
  isProduction,
  port: Number(env.PORT) || 5080,
  mongoUri: env.MONGODB_URI || 'mongodb://127.0.0.1:27017/peoplepilot_demo',
  // Used in links inside emails. Render sets RENDER_EXTERNAL_URL by itself.
  appUrl: (env.APP_URL || env.RENDER_EXTERNAL_URL || 'http://localhost:5175').replace(/\/$/, ''),
  jwtSecret: env.JWT_SECRET,
  demoPassword: env.DEMO_PASSWORD || '',
  scanCron: env.SCAN_CRON || '',
  cronSecret: env.CRON_SECRET || '',
  timeZone: 'Asia/Kolkata',
  gemini: { apiKey: env.GEMINI_API_KEY || '', model: env.GEMINI_MODEL || 'gemini-3.5-flash-lite', timeoutMs: 30_000 },
  email: { apiKey: env.BREVO_API_KEY || '', from: env.EMAIL_FROM || '', fromName: env.EMAIL_FROM_NAME || 'HR Team' }
};
