import type { Nt } from '@nexttodo/plugin';

// apply() returns no batch ID. Only offer undo when the host identifies a new,
// single-task deletion by this plugin. Never guess from the last edit alone.
type HistoryHost = Pick<Nt, 'context' | 'history'>;
export async function deletionMarker(host: HistoryHost) {
  if (!host.context.plugin || !host.history || !host.context.user) return;
  try {
    const [last] = await host.history({plugin:host.context.plugin, limit:1});
    return last?.batch ?? 0;
  } catch { return; } // Offline and scoped installations may have no history access.
}

export async function deletionToUndo(host: HistoryHost, id: string, before?: number) {
  if (before === undefined) return;
  try {
    const {plugin, user} = host.context;
    const [latest] = await host.history({plugin, limit:1});
    if (!latest || latest.batch <= before || latest.head.task !== id || latest.plugin !== plugin) return;
    const [detail] = await host.history({batch:latest.batch});
    if (detail?.id === latest.id && detail.batch === latest.batch && detail.plugin === plugin && detail.user === user &&
        !detail.undone && detail.undoes === null && detail.head.task === id &&
        detail.items?.length === 1 && detail.items[0].change === 'deleted') return detail.batch;
  } catch { return; }
}

// Only the non-button part of the header is a handle. Keep scrolling native in
// the list, and bind the gesture to this sheet so a refresh cancels the drag.
export function bindTrayPull(tray: HTMLElement, dismiss: () => void) {
  const header = tray.querySelector('header')!;
  let start: PointerEvent | undefined;
  function reset() {
    start = undefined;
    tray.classList.remove('pulling');
    tray.style.removeProperty('--pull');
  }
  header.onpointerdown = e => {
    if (!e.isPrimary || e.button !== 0 || (e.target as Element).closest('button')) return reset();
    header.setPointerCapture(e.pointerId);
    start = e;
  };
  header.onpointermove = e => {
    if (!start || e.pointerId !== start.pointerId) return;
    const dx = Math.abs(e.clientX - start.clientX), dy = e.clientY - start.clientY;
    if (dx > 10 && dx > dy) return reset();
    if (dy > 6) tray.classList.add('pulling');
    tray.style.setProperty('--pull', `${Math.max(0, dy)}px`);
  };
  header.onpointerup = e => {
    if (!start || e.pointerId !== start.pointerId) return;
    const dy = e.clientY - start.clientY, dx = Math.abs(e.clientX - start.clientX);
    reset();
    if (dy >= 58 && dy > dx) dismiss();
  };
  header.onpointercancel = header.onlostpointercapture = reset;
}
