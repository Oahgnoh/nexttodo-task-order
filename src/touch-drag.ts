import { icon, quadrantIcons } from './icons';
import { quadrantNames } from './shared';
import './touch-drag.css';

type Destination = 0 | 1 | 2 | 3;
type Hooks = {
  canStart: () => boolean;
  start: (id: string) => void;
  finish: (q: Destination | null) => void;
};
type Point = { clientX: number; clientY: number };
type Press = {
  row: HTMLElement; source: string; x: number; y: number; timer: number;
  pointer?: number; touch?: number;
  label?: HTMLElement; tiles?: HTMLElement; target?: HTMLElement;
};

// Focused quadrants and the standalone Inbox have no switcher of their own.
function temporaryTiles(source: string) {
  const tiles = document.createElement('div');
  tiles.className = 'tiles touch-drag-tiles';
  tiles.setAttribute('aria-hidden', 'true');
  tiles.innerHTML = quadrantNames().slice(0, 4).map((name, q) =>
    `<button type="button" class="tile" data-q="${q}" tabindex="-1" aria-pressed="${String(q) === source}">
      <span class="glyph">${icon(quadrantIcons[q])}</span><span class="title">${name}</span>
    </button>`).join('');
  return tiles;
}

export function bindTouchDrag(root: HTMLElement, hooks: Hooks): () => void {
  let press: Press | undefined;
  let suppressClick = false;

  function finish(q: Destination | null, suppress = true) {
    const p = press;
    if (!p) return;
    press = undefined;
    clearTimeout(p.timer);
    suppressClick = suppress;
    p.row.classList.remove('touch-pressed', 'dragging');
    if (!p.label) return;
    p.label.remove();
    p.tiles?.remove();
    p.target?.classList.remove('drop-target');
    root.classList.remove('touch-drag-active');
    hooks.finish(q);
  }
  const cancel = () => finish(null);

  function paint(p: Press, x: number, y: number) {
    const label = p.label!;
    const left = Math.max(6, Math.min(innerWidth - label.offsetWidth - 6, x - label.offsetWidth / 2));
    const top = y < label.offsetHeight + 44 ? y + 28 : y - label.offsetHeight - 36;
    label.style.transform = `translate3d(${left}px,${top}px,0)`;
    label.dataset.q = p.target?.dataset.q ?? p.source;
  }

  function activate() {
    const p = press;
    if (!p || !root.contains(p.row) || !hooks.canStart()) return cancel();
    p.row.classList.remove('touch-pressed');
    p.row.classList.add('dragging');
    root.classList.add('touch-drag-active');
    if (!root.classList.contains('tiled') && !root.querySelector('.tiles')) {
      p.tiles = temporaryTiles(p.source);
      root.append(p.tiles);
    }
    p.label = document.createElement('div');
    p.label.className = 'touch-drag-label';
    p.label.setAttribute('aria-hidden', 'true');
    p.label.dir = 'auto';
    p.label.textContent = p.row.querySelector('.task-title .text')?.textContent ?? '';
    root.append(p.label);
    paint(p, p.x, p.y);
    hooks.start(p.row.dataset.id!);
    if (nt.context.can?.vibrate) void nt.device.vibrate(16).catch(() => {});
  }

  function begin(target: EventTarget | null, point: Point) {
    if (!(target instanceof Element) || !root.contains(target) || !root.matches('#app.narrow')) return;
    if (target.closest('.complete,.move,button:not(.row-main),[inert]')) return;
    const row = target.closest<HTMLElement>('.board .row:not(.done),.inbox-dialog .tray .row:not(.done)');
    const source = row?.closest<HTMLElement>('.panel,.tray')?.dataset.q;
    if (!row?.dataset.id || !source || !hooks.canStart()) return;
    row.classList.add('touch-pressed');
    press = {row, source, x:point.clientX, y:point.clientY, timer:window.setTimeout(activate, 450)};
    return press;
  }

  function track(p: Press, {clientX:x, clientY:y}: Point, up = false) {
    const distance = Math.hypot(x - p.x, y - p.y);
    if (!p.label) {
      if (distance > 8) cancel();
      else if (up) finish(null, false); // A normal tap still opens the task.
      return;
    }
    if (!root.contains(p.row) || x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return cancel();
    const selector = root.classList.contains('tiled') ? '.board .panel' : '.tiles .tile';
    const hit = document.elementFromPoint(x, y)?.closest<HTMLElement>(selector);
    const q = hit?.dataset.q;
    const valid = hit && root.contains(hit) && q && /^[0-3]$/.test(q) && q !== p.source && distance > 8;
    if (up) return finish(valid ? Number(q) as Destination : null);
    const next = valid ? hit : undefined;
    if (next !== p.target) {
      p.target?.classList.remove('drop-target');
      p.target = next;
      next?.classList.add('drop-target');
    }
    paint(p, x, y);
  }

  // WebViews often emit pointerdown, touchstart, then pointercancel when panning.
  // Let Touch Events own that contact: touch-action cannot be changed mid-gesture.
  window.addEventListener('pointerdown', e => {
    if (press) return cancel();
    suppressClick = false;
    if (e.pointerType !== 'touch' || !e.isPrimary || e.button !== 0) return;
    const p = begin(e.target, e);
    if (p) p.pointer = e.pointerId;
  }, true);
  window.addEventListener('touchstart', e => {
    if (e.touches.length !== 1) return cancel();
    suppressClick = false;
    const t = e.touches[0];
    const p = press ?? begin(e.target, t);
    if (p) p.touch = t.identifier;
  }, {capture:true, passive:true});
  // Register before the first contact. Only consume movement *after* long press.
  root.addEventListener('touchmove', e => {
    if (press?.touch === undefined) return;
    if (e.touches.length !== 1 || e.touches[0].identifier !== press.touch) return cancel();
    if (press.label && e.cancelable) e.preventDefault();
    track(press, e.touches[0]);
  }, {capture:true, passive:false});
  window.addEventListener('touchend', e => {
    if (press?.touch === undefined) return;
    const t = Array.from(e.changedTouches).find(t => t.identifier === press?.touch);
    if (!t || e.touches.length) return cancel();
    if (press.label && e.cancelable) e.preventDefault();
    track(press, t, true);
  }, {capture:true, passive:false});
  window.addEventListener('touchcancel', cancel, true);
  for (const type of ['pointermove', 'pointerup', 'pointercancel'] as const) {
    window.addEventListener(type, e => {
      if (!press || press.touch !== undefined || press.pointer !== e.pointerId) return;
      if (type === 'pointercancel') return cancel();
      track(press, e, type === 'pointerup');
    }, true);
  }
  // A WebView can synthesize a click on a different row after the board redraws.
  window.addEventListener('click', e => {
    if ((!suppressClick && !press?.label) || (!e.detail && e.pointerType !== 'touch')) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }, true);
  window.addEventListener('scroll', () => { if (!press?.label) cancel(); }, {capture:true, passive:true});
  window.addEventListener('keydown', e => {
    if (press && e.key === 'Escape') { e.preventDefault(); cancel(); }
  }, true);
  window.addEventListener('blur', cancel);
  window.addEventListener('resize', cancel);
  document.addEventListener('visibilitychange', () => { if (document.hidden) cancel(); });
  return cancel;
}
