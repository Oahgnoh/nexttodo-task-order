import { refreshCard } from './card';

// Foreground boards also relay pin changes: not every host sends `data` to
// background frames. The card writer already coalesces overlapping reads.
const update = () => refreshCard();
for (const event of ['task.created', 'task.updated', 'task.completed', 'task.deleted', 'changed', 'context', 'data'] as const) {
  nt.on(event, update);
}
// Android can start the background just for this event. Return the write
// promise directly. Older 1.6 hosts use the normal startup and minute checks.
try { nt.on('card.refresh', update); } catch { /* Optional since API 1.7. */ }
void update();
window.setInterval(update, 60_000);
