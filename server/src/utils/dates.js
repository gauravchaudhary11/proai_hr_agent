import { config } from '../config.js';

// Deadlines are stored as YYYY-MM-DD text, so time zones cannot change the day.
const ONE_DAY = 24 * 60 * 60 * 1000;

export function dayOf(time) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: config.timeZone }).format(time);
}

export const today = () => dayOf(new Date());

export function addDays(day, count) {
  return new Date(Date.parse(day) + count * ONE_DAY).toISOString().slice(0, 10);
}

export function daysBetween(from, to) {
  return Math.round((Date.parse(to) - Date.parse(from)) / ONE_DAY);
}

export function daysAgo(count) {
  return new Date(Date.now() - count * ONE_DAY);
}

export function isValidDay(day) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(day))) return false;
  return addDays(day, 0) === day; // rejects days that do not exist, like 2026-02-30
}

export function longDate(day) {
  return new Date(day).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
}
