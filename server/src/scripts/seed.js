import mongoose from 'mongoose';
import { config } from '../config.js';
import { seed, seedOldReminders } from './seedData.js';

await mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 5000 });
// Seeding erases data, so it refuses to touch a database with any other name.
if (config.isProduction || !mongoose.connection.name.startsWith('peoplepilot_demo')) {
  throw new Error(`Refusing to erase "${mongoose.connection.name}". The database name must start with peoplepilot_demo, and it never runs in production.`);
}
await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
const result = await seed();
const reminders = await seedOldReminders();
console.log(`Seeded ${result.employees} employees, ${result.tasks} tasks and ${reminders} old reminders. Sign in as: ${result.users.join(', ')}`);
await mongoose.disconnect();
