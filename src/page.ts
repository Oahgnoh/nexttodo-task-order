import { assign, group, isCollapsed, localDay, type Item, type Q } from './model';
import { localize, problem, quadrantNames, tr } from './shared';
import { keyFor, markDone, paths, readBoard, setPin } from './store';
import { addLabel, allFolders, clearDueCache, doneLabel, paint, resetLabel,
  rootName, rulesLabel, sortNames, type Board, type View } from './view';
import { initTheme, switchTheme } from './theme';
import { search } from './search';
import './pulse.css';
import './page.css';

const root = document.querySelector<HTMLElement>('#app')!;
const feedback = document.querySelector<HTMLElement>('#feedback')!;
const media = matchMedia('(max-width: 760px)');
const isNarrow = () => media.matches || nt.context.layout === 'narrow';
const view: View = {
  filter: { range: 'all', folder: '', sort: 'due', starOnly: false, done: false },
  mode: 'matrix', focus: null, compact: false, narrow: isNarrow(), expanded: new Set(), folded: new Set(),
};
let board: Board | undefined;
let loading: Promise<void> | undefined;
let dirty = false, busy = false;
let dragging: string | undefined;
let back: (() => void) | undefined;
type Reveal = { id: string };
let undo: (() => Promise<Reveal | void>) | undefined;
let messageTimer: number;

function draw() {
  if (!board || dragging) return;
  localize();
  paint(root, board, view);
  if (search.open) search.update(board);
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
      let snapshot: Board;
      try {
        snapshot = await readBoard(nt);
      } catch (error) {
        // A newer data event gets another chance instead of being hidden by an older failure.
        if (dirty) continue;
        board = undefined;
        search.close();
        dragging = undefined;
        clearHighlight();
        dismiss();
        root.setAttribute('aria-busy', 'false');
        root.innerHTML = `<div class="failure">${problem(error)} <button data-act="retry">${tr('重新加载', 'Retry')}</button></div>`;
        return;
      }
      if (dirty) continue;
      board = snapshot;
      if (view.filter.folder && view.filter.folder !== 'root' && !paths(board.data).has(view.filter.folder)) view.filter.folder = '';
      draw();
    }
  } finally { loading = undefined; }
}

function dismiss() {
  clearTimeout(messageTimer);
  feedback.hidden = true;
  undo = undefined;
}
function message(text: string, revert: () => Promise<Reveal | void>) {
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
  void run(async () => {
    const result = await action();
    await refresh();
    if (result) revealItem(result.id);
  });
});

function zoom(q: Q | null) {
  back?.();
  back = undefined;
  view.focus = q;
  if (q !== null) {
    view.folded.delete(q);
    back = nt.ui.onBack(() => { back = undefined; view.focus = null; draw(); }, { title: quadrantNames()[q] });
  }
}
function reveal(q: Q) {
  if (view.mode === 'list') return;
  view.mode = q === 4 ? 'inbox' : 'matrix';
  view.folded.delete(q);
  if (view.focus !== null && view.focus !== q) zoom(q === 4 ? null : q);
}
function placement(id: string): { item: Item; q: Q } | undefined {
  if (!board) return;
  const item = board.data.tasks.find(task => task.id === id);
  if (!item) return;
  const q = board.pinned.get(id) ?? assign(item, localDay(), board.rules.days, board.rules.undatedInbox);
  return { item, q };
}
function revealItem(id: string): boolean {
  const found = placement(id);
  if (!found || !board) return false;
  reveal(found.q);
  const { groups } = group(board.data, board.pinned, { ...view.filter, ...board.rules }, localDay());
  const index = groups[found.q].findIndex(item => item.id === id);
  if (index >= 0 && isCollapsed(index, found.q, view.focus)) view.expanded.add(found.q);
  draw();
  if (index < 0) return false;
  const row = [...root.querySelectorAll<HTMLElement>('.row')].find(node => node.dataset.id === id);
  if (row) {
    row.classList.add('targeted');
    if (typeof row.scrollIntoView === 'function') row.scrollIntoView({ block: 'center', behavior: 'smooth' });
    window.setTimeout(() => row.isConnected && row.classList.remove('targeted'), 1400);
  }
  return !!row;
}
async function move(t: Item, q: Q | undefined) {
  if (!board || t.status === 'done') return;
  const old = board.pinned.get(t.id);
  if (old === q) return;
  await setPin(nt.storage, t.id, q);
  await refresh();
  const current = placement(t.id);
  if (!current) return;
  const visible = revealItem(t.id);
  const name = quadrantNames()[current.q];
  const text = q === undefined ? tr(`已恢复自动分类 · ${name}`, `Automatic · ${name}`) : tr(`已移至「${name}」`, `Moved to ${name}`);
  message(visible ? text : `${text} · ${tr('当前筛选下不可见', 'hidden by the current filter')}`, async () => {
    if (await nt.storage.get(keyFor(t.id)) !== q) return nt.ui.toast(tr('分类已更改，未撤销。', 'Placement changed. Nothing undone.'));
    await setPin(nt.storage, t.id, old);
    return { id: t.id };
  });
}
async function toggleStar(t: Item) {
  const previous = !!t.starred;
  await nt.apply([{op:'task.update', id:t.id, starred:!previous}]);
  await refresh();
  const after = placement(t.id);
  if (!after || !!after.item.starred === previous) return;
  const visible = revealItem(t.id);
  const text = previous ? tr('已取消标星','Star removed') : tr('已标为重要','Starred');
  message(visible ? text : `${text} · ${tr('当前筛选下不可见','hidden by the current filter')}`, async () => {
    const current = (await nt.data()).tasks.find(item => item.id === t.id);
    if (!current || current.updated_at !== after.item.updated_at || !!current.starred === previous) {
      return nt.ui.toast(tr('事项已更改，未撤销。','Task changed. Nothing undone.'));
    }
    await nt.apply([{op:'task.update', id:t.id, starred:previous}]);
    return {id:t.id};
  });
}
async function complete(t: Item) {
  const day = localDay();
  if (t.status === 'waiting' && !await nt.ui.confirm(tr('事项还在等待中，仍要完成吗？', 'This task is still waiting. Complete it anyway?'))) return;
  if (t.due?.repeat && t.status === 'done') return nt.ui.open(t.id);
  const finishing = t.status !== 'done';
  if (finishing && t.due?.repeat && t.completions?.last === day &&
      !await nt.ui.confirm(tr('今天已完成过这个重复事项，继续完成下一次吗？', 'Already completed today. Complete the next occurrence?'))) return;
  let task = t;
  if (finishing && t.due?.repeat) {
    const live = (await nt.data()).tasks.find(it => it.id === t.id);
    const sameOccurrence = live && !live.dropped && live.status !== 'dropped' && !live.paused && live.status !== 'paused'
      && live.due?.repeat && live.due.date === t.due.date
      && Number(live.completions?.count ?? 0) === Number(t.completions?.count ?? 0);
    if (!sameOccurrence) return nt.ui.toast(tr('重复事项已发生变化，请在详情中核对。', 'The repeating task changed. Check it in task details.'));
    task = live;
  }
  dismiss();
  await markDone(nt, task, day);
  await refresh();
  const after = board?.data.tasks.find(it => it.id === t.id);
  if (t.due?.repeat) {
    const beforeCount = Number(t.completions?.count ?? 0);
    const afterCount = Number(after?.completions?.count ?? 0);
    const advanced = !!after && afterCount === beforeCount + 1 && after.completions?.last === day;
    if (!advanced) return nt.ui.toast(tr('本次重复事项没有变化，请刷新后重试。', 'The occurrence did not change. Refresh and try again.'));
    if (finishing) void nt.ui.sound('done').catch(() => {});
    await nt.ui.toast(tr('已完成本次，可在事项详情中撤销。', 'Occurrence done. Undo in task details.'));
    return;
  }
  if (!after || (after.status === 'done') !== finishing) return;
  if (finishing) void nt.ui.sound('done').catch(() => {});
  if (!finishing) revealItem(t.id);
  message(finishing ? tr('已完成 1 项', 'Task completed') : tr('已恢复待办', 'Reopened'), async () => {
    const live = (await nt.data()).tasks.find(it => it.id === t.id);
    if (!live || live.updated_at !== after.updated_at || live.status !== after.status || live.due?.repeat) {
      return nt.ui.toast(tr('事项已更改，未撤销。', 'Task changed. Nothing undone.'));
    }
    await markDone(nt, live, localDay());
    return { id: t.id };
  });
}

async function add(q: Q | undefined) {
  const { folder, range, starOnly } = view.filter;
  const result = await nt.ui.dialog('add', { title: addLabel(), args: {
    q: q ?? (view.mode === 'inbox' ? 4 : view.focus ?? -1), folder: folder && folder !== 'root' ? folder : null,
    date: range === 'today' || range === 'week' ? localDay() : '', starred: starOnly,
  } });
  if (!result || typeof result !== 'object' || Array.isArray(result)) return;
  dismiss();
  await refresh();
  const t = board?.data.tasks.find(it => it.id === result.id);
  if (t && board) {
    if (!revealItem(t.id)) await nt.ui.toast(tr('已添加，当前筛选下不可见。', 'Added outside the current filter.'));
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
    opts.unshift(choice('folder', tr('文件夹', 'Folder')));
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
  else if (which === 'reset') Object.assign(f, { range: 'all', folder: '', starOnly: false, done: false });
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
    if (act === 'star') return toggleStar(t);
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
    case 'home':
      view.filter = {range:'all',folder:'',sort:'due',starOnly:false,done:false};
      view.folded.clear();
      view.mode = 'matrix'; zoom(null); window.scrollTo(0,0); break;
    case 'matrix': case 'list': case 'inbox':
      view.mode = act; zoom(null); window.scrollTo(0,0); break;
    case 'collection':
      view.filter.folder = view.filter.folder === b.dataset.folder ? '' : b.dataset.folder || '';
      if (view.mode === 'inbox') view.mode = 'matrix';
      zoom(null); break;
    case 'theme': await switchTheme(); break;
    case 'search': return search.show(board);
    case 'range': view.filter.range = range as View['filter']['range']; break;
    case 'zoom': zoom(view.focus === null ? q! : null); window.scrollTo(0,0); break;
    case 'fold': if (!view.folded.delete(q!)) view.folded.add(q!); break;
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

document.addEventListener('keydown', e => {
  if (!board || busy || dragging || search.open || e.isComposing || e.repeat || e.altKey) return;
  if (e.key === '/' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k')) {
    e.preventDefault(); search.show(board);
  } else if (e.key === 'Escape' && view.focus !== null) {
    zoom(null); draw();
  } else if (!e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 'n') {
    e.preventDefault(); void run(() => add(undefined));
  }
});

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
root.addEventListener('pointermove', e => {
  if (e.pointerType !== 'mouse' || reducedMotion.matches || dragging) return;
  const panel = (e.target as Element).closest<HTMLElement>('.panel');
  if (!panel) return;
  const rect = panel.getBoundingClientRect();
  panel.style.setProperty('--mx', `${((e.clientX - rect.left) / rect.width - .5) * 13}px`);
  panel.style.setProperty('--my', `${((e.clientY - rect.top) / rect.height - .5) * 8}px`);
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
  draw();
}
let midnightTimer: number | undefined;
function midnight() {
  clearTimeout(midnightTimer);
  const now = new Date();
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  midnightTimer = window.setTimeout(() => { clearDueCache(); void refresh(); midnight(); }, next.getTime() - now.getTime() + 150);
}
media.addEventListener('change', resize);
nt.on('data', refresh);
nt.on('context', () => { clearDueCache(); resize(); midnight(); void refresh(); });
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) { clearDueCache(); midnight(); void refresh(); }
});
midnight();
void initTheme().then(refresh);
