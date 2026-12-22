import History from '../models/History.js';

export function addHistory(actor, event, detail) {
  return History.create({ actor, event, detail });
}
