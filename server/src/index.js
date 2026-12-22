import mongoose from 'mongoose';
import app from './app.js';
import { config } from './config.js';
import { isEmailConnected } from './services/emailService.js';
import { isGeminiConnected } from './services/geminiService.js';
import { startScheduler } from './services/schedulerService.js';

try {
  await mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 10_000 });
} catch (err) {
  console.error(`MongoDB connection failed: ${err.message}`);
  console.error('Check MONGODB_URI (special characters in the password must be encoded, @ is %40) and Network Access in Atlas.');
  process.exit(1);
}
// The unique indexes prevent duplicate reminders, so they must exist before the first request.
await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
startScheduler();

const host = config.isProduction ? '0.0.0.0' : '127.0.0.1';
const server = app.listen(config.port, host, (err) => {
  if (err) throw err;
  console.log(`API: http://localhost:${config.port}/api/health`);
  console.log(`Gemini: ${isGeminiConnected() ? config.gemini.model : 'NOT connected'}`);
  console.log(`Email: ${isEmailConnected() ? 'connected' : 'NOT connected'}`);
  console.log(`Automatic scan: ${config.scanCron || (config.cronSecret ? 'started from outside' : 'off')}`);
});

// Hosting services send SIGTERM before a restart. Finish the running requests first.
process.on('SIGTERM', () => server.close(async () => {
  await mongoose.disconnect();
  process.exit(0);
}));
