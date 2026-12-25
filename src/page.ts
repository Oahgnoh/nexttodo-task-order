import { assign, localDay, type Item, type Q } from './model';
import { localize, problem, tr } from './shared';
import { keyFor, markDone, paths, readBoard, setPin } from './store';
import { addLabel, allFolders, clearDueCache, doneLabel, paint, quadrantNames, resetLabel,
  rootName, rulesLabel, sortNames, type Board, type View } from './view';
import './page.css';

const root = document.querySelector<HTMLElement>('#app')!;
const feedback = document.querySelector<HTMLElement>('#feedback')!;
const media = matchMedia('(max-width: 760px)');
const isNarrow = () => media.matches || nt.context.layout === 'narrow';
const view: View = {
  filter: { range: 'all', folder: '', sort: 'due', starOnly: false, done: false },
  active: 0, focus: null, inbox: false, compact: false, narrow: isNarrow(), expanded: new Set(),
};
let board: Board | undefined;
let loading: Promise<void> | undefined;
let dirty = false, busy = false;
let dragging: string | undefined;
let back: (() => void) | undefined;
let undo: (() => Promise<void>) | undefined;
let messageTimer: number;

function draw() {
  if (!board || dragging) return;
  localize();
  paint(root, board, view);
}

// Coalesce echoes of our writes and remote changes. Never mutate tasks or storage on data events.
function refresh() {
  dirty = true;
  return loading ??= drain();
}
async function drain() {
  try {
    while (dirty) {
      dirty = false;
      const snapshot = await readBoard(nt);
      if (dirty) continue;
      board = snapshot;
      if (view.filter.folder && view.filter.folder !== 'root' && !paths(board.data).has(view.filter.folder)) view.filter.folder = '';
      draw();
    }
  } catch (error) {
    // Don't keep displaying a stale snapshot after access was revoked.
    board = undefined;
    root.setAttribute('aria-busy', 'false');
    root.innerHTML = `<div class="failure">${problem(error)} <button data-act="retry">${tr('重新加载', 'Retry')}</button></div>`;
  } finally { loading = undefined; }
}

function dismiss() {
  clearTimeout(messageTimer);
  feedback.hidden = true;
  undo = undefined;
}
function message(text: string, revert: () => Promise<void>) {
  dismiss();
  undo = revert;
  const action = document.createElement('button');
  action.textContent = tr('撤销', 'Undo');
  feedback.replaceChildren(text, action);
  feedback.hidden = false;
  messageTimer = window.setTimeout(dismiss, 6000);
}
async function run(fn: () => Promise<void>) {
  if (busy) return;
  busy = true;
  try { await fn(); }
  catch (error) { await nt.ui.toast(problem(error)); await refresh(); }
  finally { busy = false; }
}
feedback.addEventListener('click', e => {
  if (!(e.target as Element).closest('button') || !undo || busy) return;
  const action = undo;
  dismiss();
  void run(async () => { await action(); await refresh(); });
});

function zoom(q: Q | null) {
  back?.();
  back = undefined;
  view.focus = q;
  if (q !== null) {
    view.active = q;
    back = nt.ui.onBack(() => { back = undefined; view.focus = null; draw(); }, { title: quadrantNames()[q] });
  }
}
function reveal(q: Q) {
  if (q === 4) view.inbox = true;
  else {
    view.active = q;
    if (view.focus !== null && view.focus !== q) zoom(q);
    if (view.narrow) view.inbox = false;
  }
}
async function move(t: Item, q: Q | undefined) {
  if (!board || t.status === 'done') return;
  const old = board.pinned.get(t.id);
  if (old === q) return;
  const {days, undatedInbox} = board.rules;
  const target = q ?? assign(t, localDay(), days, undatedInbox);
  await setPin(nt.storage, t.id, q);
  reveal(target);
  const name = quadrantNames()[target];
  message(q === undefined ? tr(`已恢复自动分类 · ${name}`, `Automatic · ${name}`) : tr(`已移至「${name}」`, `Moved to ${name}`), async () => {
    if (await nt.storage.get(keyFor(t.id)) !== q) return nt.ui.toast(tr('分类已更改，未撤销。', 'Placement changed. Nothing undone.'));
    await setPin(nt.storage, t.id, old);
    reveal(old ?? assign(t, localDay(), days, undatedInbox));
  });
  await refresh();
}
async function complete(t: Item) {
  if (t.status === 'waiting' && !await nt.ui.confirm(tr('事项还在等待中，仍要完成吗？', 'This task is still waiting. Complete it anyway?'))) return;
  if (t.due?.repeat && t.status === 'done') return nt.ui.open(t.id);
  const finishing = t.status !== 'done';
  if (finishing && t.due?.repeat && t.completions?.last === localDay() &&
      !await nt.ui.confirm(tr('今天已完成过这个重复事项，继续完成下一次吗？', 'Already completed today. Complete the next occurrence?'))) return;
  dismiss();
  await markDone(nt, t, localDay());
  if (finishing) void nt.ui.sound('done').catch(() => {});
  await refresh();
  if (t.due?.repeat) {
    await nt.ui.toast(tr('已完成本次，可在事项详情中撤销。', 'Occurrence done. Undo in task details.'));
    return;
  }
  const after = board?.data.tasks.find(it => it.id === t.id);
  if (!after || (after.status === 'done') !== finishing) return;
  message(finishing ? tr('已完成 1 项', 'Task completed') : tr('已恢复待办', 'Reopened'), async () => {
    const live = (await nt.data()).tasks.find(it => it.id === t.id);
    if (!live || live.updated_at !== after.updated_at || live.status !== after.status || live.due?.repeat) {
      return nt.ui.toast(tr('事项已更改，未撤销。', 'Task changed. Nothing undone.'));
    }
    await markDone(nt, live, localDay());
  });
}

async function add(q: Q | undefined) {
  const { folder, range, starOnly } = view.filter;
  const result = await nt.ui.dialog('add', { title: addLabel(), args: {
    q: q ?? (view.narrow ? view.active : view.focus ?? -1), folder: folder && folder !== 'root' ? folder : null,
    date: range === 'today' || range === 'week' ? localDay() : '', starred: starOnly,
  } });
  if (!result || typeof result !== 'object' || Array.isArray(result)) return;
  dismiss();
  await refresh();
  const t = board?.data.tasks.find(it => it.id === result.id);
  if (t && board) {
    const {days,undatedInbox} = board.rules;
    reveal(board.pinned.get(t.id) ?? assign(t, localDay(), days, undatedInbox));
    draw();
    const visible = [...root.querySelectorAll<HTMLElement>('.row')].some(node => node.dataset.id === t.id);
    if (!visible) await nt.ui.toast(tr('已添加，当前筛选或折叠范围内不可见。', 'Added outside the current filter or visible list.'));
  }
}

type Choice = {value: string; label: string};
const choice = (value: string, label: string): Choice => ({ value, label });
async function menu(at: HTMLElement, which: string) {
  if (!board) return;
  const f = view.filter;
  const pick = (items: Choice[], value?: string) => nt.ui.choose(items, { at, value });
  if (which === 'options') {
    const check = (on: boolean) => on ? '✓ ' : '';
    const opts = [choice('rules', rulesLabel()),
      choice('starOnly', check(f.starOnly) + tr('只看标星', 'Starred only')),
      choice('done', check(f.done) + doneLabel()),
      choice('compact', check(view.compact) + tr('紧凑排列', 'Compact rows')),
      choice('reset', resetLabel())];
    if (view.narrow) opts.unshift(choice('folder', tr('文件夹', 'Folder')), choice('sort', tr('排序', 'Sort')));
    const value = await pick(opts);
    if (!value) return;
    which = value;
  }
  if (which === 'rules') {
    await nt.ui.dialog('rules', {title: rulesLabel()});
    await refresh();
  } else if (which === 'folder') {
    const opts = [choice('all', allFolders()), choice('root', rootName(board)),
      ...Array.from(paths(board.data), ([id, name]) => choice(id, name))];
    const folder = await pick(opts, f.folder || 'all');
    if (folder !== null) f.folder = folder === 'all' ? '' : folder;
  } else if (which === 'sort') {
    const value = await pick(Object.entries(sortNames()).map(([k, v]) => choice(k, v)), f.sort);
    if (value === 'new' || value === 'star' || value === 'due') f.sort = value;
  } else if (which === 'starOnly' || which === 'done') f[which] = !f[which];
  else if (which === 'compact') view.compact = !view.compact;
  else if (which === 'reset') Object.assign(f, { range: 'all', folder: '', starOnly: false });
  draw();
}

async function click(b: HTMLElement) {
  const {act,range} = b.dataset;
  if (act === 'retry') return refresh();
  if (!board) return;
  const index = b.closest<HTMLElement>('[data-q]')?.dataset.q;
  const q = index === undefined ? undefined : Number(index) as Q;
  const id = b.closest<HTMLElement>('.row')?.dataset.id;
  const t = id ? board.data.tasks.find(item => item.id === id) : undefined;
  if (t) {
    if (act === 'open') return nt.ui.open(t.id);
    if (act === 'complete') return complete(t);
    if (act === 'move') {
      const names = quadrantNames();
      const {days, undatedInbox} = board.rules;
      const auto = names[assign(t, localDay(), days, undatedInbox)];
      const opts = [...names.map((name, n) => choice(String(n), name)), choice('auto', tr(`恢复自动分类 · ${auto}`, `Automatic · ${auto}`))];
      const chosen = await nt.ui.choose(opts, { at: b, value: String(board.pinned.get(t.id) ?? 'auto') });
      if (chosen !== null) await move(t, chosen === 'auto' ? undefined : Number(chosen) as Q);
      return;
    }
  }
  switch (act) {
    case 'range': view.filter.range = range as View['filter']['range']; break;
    case 'inbox': view.inbox = !view.inbox; break;
    case 'zoom': zoom(view.focus === null ? q! : null); break;
    case 'tile': view.active = q!; break;
    case 'more': view.expanded.add(q!); break;
    case 'add': return add(q);
    case 'reset': case 'options': case 'folder': case 'sort': case 'done': return menu(b, act);
  }
  draw();
}
root.addEventListener('click', e => {
  const b = (e.target as Element).closest<HTMLElement>('[data-act]');
  if (b && !dragging) void run(() => click(b));
});

const dropZone = (e: DragEvent) => (e.target as Element).closest<HTMLElement>('.panel,.tray,.tray-btn');
function clearHighlight() { root.querySelector('.drop-target')?.classList.remove('drop-target'); }
function endDrag() {
  dragging = undefined;
  clearHighlight();
  root.querySelector('.dragging')?.classList.remove('dragging');
}
root.addEventListener('dragstart', e => {
  const row = (e.target as Element).closest<HTMLElement>('.row');
  if (busy || !row?.draggable || !e.dataTransfer) { e.preventDefault(); return; }
  dragging = row.dataset.id;
  e.dataTransfer.setData('text/plain', 'NextTodo');
  e.dataTransfer.effectAllowed = 'move';
  row.classList.add('dragging');
});
root.addEventListener('dragover', e => {
  if (!dragging) return;
  const target = dropZone(e);
  if (!target || target.querySelector('.dragging')) return clearHighlight();
  e.preventDefault();
  if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
  if (!target.classList.contains('drop-target')) { clearHighlight(); target.classList.add('drop-target'); }
});
root.addEventListener('drop', e => {
  const target = dropZone(e);
  if (!dragging || !target) return;
  e.preventDefault();
  const item = board?.data.tasks.find(t => t.id === dragging);
  const q = Number(target.dataset.q ?? 4) as Q;
  endDrag();
  if (item) void run(() => move(item, q));
});
root.addEventListener('dragend', () => { endDrag(); draw(); });
function resize() {
  view.narrow = isNarrow();
  if (view.narrow && view.focus !== null) zoom(null);
  draw();
}
function midnight() {
  const now = new Date();
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  window.setTimeout(() => { clearDueCache(); void refresh(); midnight(); }, next.getTime() - now.getTime() + 150);
}
media.addEventListener('change', resize);
nt.on('data', refresh);
nt.on('context', () => { clearDueCache(); resize(); void refresh(); });
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) { clearDueCache(); void refresh(); }
});
midnight();
void refresh();
