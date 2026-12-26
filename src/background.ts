import { refreshCard } from './card';

// `data` is foreground-only. The card writer coalesces overlapping events;
// short background timers can be throttled by the host.
const update = () => refreshCard();
for (const event of ['task.created', 'task.updated', 'task.completed', 'task.deleted', 'changed', 'context'] as const) {
  nt.on(event, update);
}
// Android can start the background just for this event. Return the write
// promise directly. Older 1.6 hosts use the normal startup and minute checks.
try { nt.on('card.refresh', update); } catch { /* Optional since API 1.7. */ }
void update();
window.setInterval(update, 60_000);
