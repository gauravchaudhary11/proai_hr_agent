import { AppError } from './AppError.js';

// Records what the server really does, while it does it. Nothing is added for show.
export function createTimeline(events, send) {
  function add(name, status, detail = '') {
    const event = { id: events.length + 1, name, status, detail, at: new Date() };
    events.push(event);
    send(event);
    return event;
  }

  return {
    note: (name, detail, status = 'done') => add(name, status, detail),

    // Shows "running", does the work, then shows the result or the failure.
    async step(name, work, describe = () => '') {
      const event = add(name, 'running');
      const started = Date.now();
      try {
        const result = await work();
        Object.assign(event, { status: 'done', detail: describe(result) });
        return result;
      } catch (err) {
        Object.assign(event, { status: 'failed', detail: err instanceof AppError || err.isSafe ? err.message : 'Unexpected error' });
        throw err;
      } finally {
        event.ms = Date.now() - started;
        send(event);
      }
    }
  };
}
