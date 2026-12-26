import { assign, collapsedLimit, group, isDone, localDay, overviewLimit, type Item, type Q } from './model';
import { localize, navigateChoices, problem, quadrantNames, tr } from './shared';
import { keyFor, markDone, paths, readBoard, setPin } from './store';
import { chooseFolder, chooseSort, optionsKey, readOptions } from './filter-options';
import { openFinished } from './finished';
import { bindTrayPull, deletionMarker, deletionToUndo } from './phone-actions';
import { addLabel, clearDueCache, filtersLabel, paint, phoneGrid, type Board, type View } from './view';
import './page.css';
import './phone-grid.css';

const root = document.querySelector<HTMLElement>('#app')!;
const feedback = document.querySelector<HTMLElement>('#feedback')!;
const media = matchMedia('(max-width: 760px)');
const isNarrow = () => media.matches || nt.context.layout === 'narrow';
const view: View = {
  filter: { range: 'all', folder: '', sort: 'due', starOnly: false, done: false },
  active: 0, focus: null, inbox: false, compact: false, grid: true, narrow: isNarrow(), limit: 1, inboxExpanded: false,
};
let board: Board | undefined;
let loading: Promise<void> | undefined;
let dirty = false, busy = false;
let dragging: string | undefined;
let back: (() => void) | undefined;
let inboxBack: (() => void) | undefined;
type Reveal = { id: string };
let undo: (() => Promise<Reveal | void>) | undefined;
let messageTimer: number;
let press: {row: HTMLElement; pointer: number; x: number; y: number; timer: number} | undefined;
let heldRow: HTMLElement | undefined;

// Only the switches persist across board sessions, not date/folder filters or sort.
const initialOptions = nt.device.storage.get(optionsKey).then(raw => {
  const options = readOptions(raw);
  if (!options) return;
  view.filter.starOnly = options.starOnly;
  view.filter.done = options.done;
  view.compact = options.compact;
  view.grid = options.grid;
}, error => nt.ui.toast(problem(error)));

// Renders replace the board. Keep the same control focused, never the next task's checkbox.
function focusTarget() {
  const el = document.activeElement;
  if (!(el instanceof HTMLElement) || !root.contains(el)) return;
  if (el.matches('.ranges,.tray-btn')) return;
  const { act, q } = el.dataset;
  if (!act) return;
  const row = el.closest<HTMLElement>('.row');
  const panel = el.closest<HTMLElement>('.panel,.tray');
  const control = `[data-act="${act}"]`;
  if (row) {
    const id = CSS.escape(row.dataset.id!);
    return `.row[data-id="${id}"] ${control}`;
  }
  if (panel) return `[data-q="${panel.dataset.q}"]:is(.panel,.tray) ${control}`;
  if (q) return `.tile[data-q="${q}"]`;
  if (act === 'clear-folder' && !view.filter.folder) return '.controls [data-act=folder],.controls [data-act=options]';
  return `.controls ${control},.chips ${control}`;
}

function desktopLimit() {
  return overviewLimit(innerHeight, view.compact, parseFloat(getComputedStyle(root).fontSize));
}
function shrinkTiles() {
  const tiles = root.querySelector('.tiles');
  if (!tiles) return;
  const stuck = tiles.getBoundingClientRect().top <= 0 && innerHeight >= 520;
  // On short lists the lost height could move the switcher below its own sticky threshold.
  if (stuck && !tiles.classList.contains('stuck') && document.documentElement.scrollHeight - innerHeight - scrollY < 52) return;
  tiles.classList.toggle('stuck', stuck);
}

// Fit complete rows to the actual space below the host controls and filter chips.
// The four equal cells share one measurement; list content never sets their height.
function fitRows() {
  const stack = root.querySelector<HTMLElement>('.board .stack');
  if (!stack || !root.classList.contains('tiled') || !stack.clientHeight) return;
  const scale = Math.max(1, parseFloat(getComputedStyle(root).fontSize) / 16);
  const min = (view.compact ? 42 : 46) * scale;
  const ideal = (view.compact ? 44 : 53) * scale;
  const h = stack.getBoundingClientRect().height;
  const n = Math.max(1, Math.min(Math.floor(h / min), Math.round(h / ideal)));
  root.style.setProperty('--grid-row', `${Math.max(min, Math.floor(h / n * 4) / 4)}px`);
}
const gridSize = new ResizeObserver(fitRows);
const positions = new Map<string, number>();
let lastFilter = '';
function phoneLists() {
  return root.querySelectorAll<HTMLElement>('.stack');
}
function listKey(list: HTMLElement) {
  const q = list.closest<HTMLElement>('[data-q]')!.dataset.q;
  return list.closest('.single') ? `single-${q}` : `grid-${q}`;
}

function draw() {
  if (!board || dragging) return;
  const target = focusTarget();
  const grid = phoneGrid(view);
  const filter = JSON.stringify(view.filter);
  if (!grid || filter !== lastFilter) positions.clear();
  else if (root.classList.contains('phone-grid')) {
    for (const list of phoneLists()) positions.set(listKey(list), list.scrollTop);
  }
  lastFilter = filter;
  gridSize.disconnect();
  localize();
  if (!view.narrow) view.limit = desktopLimit();
  paint(root, board, view);
  if (grid) {
    if (view.focus === null) {
      fitRows();
      gridSize.observe(root.querySelector('.board .stack')!);
    }
    for (const list of phoneLists()) list.scrollTop = positions.get(listKey(list)) ?? 0;
  } else if (view.narrow) shrinkTiles();
  if (grid && view.inbox) {
    inboxBack ??= nt.ui.onBack(() => { inboxBack = undefined; closeTray(); }, {title:quadrantNames()[4]});
    bindTrayPull(root.querySelector<HTMLElement>('.tray')!, () => { if (!busy) closeTray(); });
    const next = target && root.querySelector<HTMLElement>(target);
    (next && next.closest('.tray') ? next : root.querySelector<HTMLElement>('.tray [data-act=inbox]'))?.focus({preventScroll:true});
    return;
  }
  if (inboxBack) { inboxBack(); inboxBack = undefined; }
  if (target) {
    const next = root.querySelector<HTMLElement>(target) ?? root.querySelector<HTMLElement>('.tile[aria-pressed=true]');
    next?.focus({ preventScroll:true });
  }
}

// `data` has no changed keys. Reuse verified pins for our own writes only. An event
// during a write may also contain a remote edit, so reconcile once per burst.
let writing = false;
let reconcile: number | undefined;
let reuse: ReadonlyMap<string, Q> | undefined;
async function commit(write: () => Promise<void>, changedPin?: string) {
  writing = true;
  try {
    await write();
    // Never supersede a pending remote reconciliation with an older cache.
    if (loading) await loading;
    const cached = new Map(board?.pinned);
    if (changedPin) cached.delete(changedPin);
    await refresh(cached);
  } finally { writing = false; }
}
function dataChanged() {
  if (!writing) return refresh();
  reconcile ??= window.setTimeout(() => { void refresh(); }, 10000);
  if (loading) return refresh(reuse);
}
function refresh(cached?: ReadonlyMap<string, Q>) {
  if (!cached) { clearTimeout(reconcile); reconcile = undefined; }
  if (!dirty || !cached) reuse = cached;
  dirty = true;
  return loading ??= drain();
}
async function drain() {
  try {
    while (dirty) {
      dirty = false;
      let snapshot: Board;
      try {
        [snapshot] = await Promise.all([readBoard(nt, reuse), initialOptions]);
      } catch (error) {
        // A newer data event gets another chance instead of being hidden by an older failure.
        if (dirty) continue;
        board = undefined;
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
  } finally { loading = undefined; reuse = undefined; }
}

function dismiss() {
  clearTimeout(messageTimer);
  feedback.hidden = true;
  undo = undefined;
}
function expireMessage() {
  clearTimeout(messageTimer);
  if (!feedback.hidden && !feedback.matches(':hover,:focus-within')) messageTimer = window.setTimeout(dismiss, 7000);
}
feedback.addEventListener('pointerenter', () => clearTimeout(messageTimer));
feedback.addEventListener('pointerleave', expireMessage);
feedback.addEventListener('focusin', () => clearTimeout(messageTimer));
feedback.addEventListener('focusout', () => queueMicrotask(expireMessage));
function message(text: string, revert: () => Promise<Reveal | void>, actionLabel = tr('撤销', 'Undo'), showId?: string) {
  dismiss();
  undo = revert;
  const copy = document.createElement('span');
  copy.textContent = text;
  const action = document.createElement('button');
  action.textContent = actionLabel;
  feedback.replaceChildren(copy, action);
  if (showId) {
    const show = document.createElement('button');
    show.textContent = tr('查看','View');
    show.dataset.show = showId;
    feedback.append(show);
  }
  feedback.hidden = false;
  expireMessage();
}
async function run(fn: () => Promise<void>) {
  if (busy) return;
  busy = true;
  const pending = window.setTimeout(() => root.setAttribute('aria-busy','true'), 250);
  try { await fn(); }
  catch (error) { await nt.ui.toast(problem(error)); await refresh(); }
  finally { clearTimeout(pending); root.setAttribute('aria-busy','false'); busy = false; }
}
feedback.addEventListener('click', e => {
  const button = (e.target as Element).closest('button');
  if (!button || !undo || busy) return;
  if (button.dataset.show) {
    if (!revealItem(button.dataset.show)) void nt.ui.toast(tr('当前视图中没有此事项。','This task is not in the current view.'));
    button.remove();
    return;
  }
  const action = undo;
  dismiss();
  void run(async () => {
    const result = await action();
    if (result && !revealItem(result.id)) await nt.ui.toast(tr('当前视图中没有此事项。','This task is not in the current view.'));
  });
});

function closeTray() {
  view.inbox = false;
  draw();
  root.querySelector<HTMLElement>('.tray-btn')?.focus({preventScroll:true});
}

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
  const { groups } = group(board.data, board.pinned, { ...view.filter, ...board.rules }, localDay());
  const index = groups[found.q].findIndex(item => item.id === id);
  if (index < 0) return false;
  reveal(found.q);
  const selection = view.narrow ? view.active : view.focus;
  if (!phoneGrid(view) && selection !== found.q && index >= collapsedLimit(found.q, view.limit)) {
    if (found.q === 4) view.inboxExpanded = true;
    else zoom(found.q);
  }
  draw();
  const row = root.querySelector<HTMLElement>(`.row[data-id="${CSS.escape(id)}"]`);
  if (row) {
    row.classList.add('targeted');
    const rect = row.getBoundingClientRect();
    const pane = phoneGrid(view) ? row.closest('.stack')?.getBoundingClientRect() : undefined;
    const top = pane?.top ?? (row.closest('.board') ? root.querySelector('.tiles,.single header')?.getBoundingClientRect().bottom ?? 0 : 0);
    if (rect.top < top || rect.bottom > (pane?.bottom ?? innerHeight - 80)) {
      row.scrollIntoView({block:'center',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'});
    }
    window.setTimeout(() => row.isConnected && row.classList.remove('targeted'), 1400);
  }
  return !!row;
}
async function choosePlacement(id: string, inTray: boolean) {
  const title = inTray ? tr('分配象限', 'Assign quadrant') : tr('调整象限', 'Change quadrant');
  const result = await nt.ui.dialog('assign', {title, args:{id}});
  // The board may have refreshed while NextTodo was showing the dialog.
  if (loading) await loading;
  const row = root.querySelector<HTMLElement>(`.row[data-id="${CSS.escape(id)}"]:not(.done)`);
  // The four small cells use the title itself as the long-press target.
  const trigger = row?.querySelector<HTMLButtonElement>('.move') ?? row?.querySelector<HTMLButtonElement>('.row-main');
  trigger?.focus({preventScroll:true});
  if (!board || !trigger || !result || typeof result !== 'object' || Array.isArray(result)) return;
  const { q, from } = result;
  if (result.id !== id || typeof q !== 'number' || !Number.isInteger(q) || q < -1 || q > 4) return;
  const current = board.pinned.get(id) ?? -1;
  if (q === current) return;
  if (from !== current) return nt.ui.toast(tr('分类已变更，请核对当前位置。','Placement changed. Check the current quadrant.'));
  const task = board.data.tasks.find(t => t.id === id);
  if (task) await move(task, q === -1 ? undefined : q as Q);
}

async function unchanged(t: Item) {
  const live = (await nt.data()).tasks.find(item => item.id === t.id);
  return live && live.updated_at === t.updated_at && live.status === t.status && live.title === t.title && !!live.starred === !!t.starred;
}

async function changeStar(t: Item) {
  const starred = !t.starred;
  const write = (value: boolean) => commit(() => nt.apply([{op:'task.update', id:t.id, starred:value}]));
  dismiss();
  await write(starred);
  const after = placement(t.id);
  if (!after || !!after.item.starred !== starred) return nt.ui.toast(tr('未确认标星状态，请刷新后核对。','Could not confirm the star change. Check the task again.'));
  const state = starred ? tr('已标星','Starred') : tr('已取消标星','Unstarred');
  const location = revealItem(t.id) ? quadrantNames()[after.q] : tr('当前筛选下不可见','Hidden by the current filter');
  message(`${state} · ${location}`, async () => {
    if (!await unchanged(after.item)) {
      await refresh();
      return nt.ui.toast(tr('事项已更改，未撤销。','Task changed. Nothing undone.'));
    }
    await write(!starred);
    return {id:t.id};
  });
}

async function deleteFromGrid(t: Item) {
  const before = await deletionMarker(nt);
  if (!await unchanged(t)) throw {code:'conflict'};
  dismiss();
  await commit(() => nt.apply([{op:'task.delete', id:t.id}]));
  if (!board || placement(t.id)) return nt.ui.toast(tr('未确认删除，请刷新后核对。','Could not confirm deletion. Check the task again.'));
  const batch = await deletionToUndo(nt, t.id, before);
  if (!batch) return nt.ui.toast(tr('已删除事项。可在 NextTodo 的更改记录中核对。','Task deleted. Check the change log in NextTodo.'));
  message(`${tr('已删除','Deleted')} · ${t.title}`, async () => {
    if (placement(t.id) || await nt.undo(batch) === null) {
      await refresh();
      return nt.ui.toast(tr('删除记录已变化，未撤销。','Deletion changed. Nothing undone.'));
    }
    await refresh();
    return {id:t.id};
  });
}

// A swipe may delete a task. Resolve the side when invoked, not when the menu opened.
function moreSide() {
  return (['left','right'] as const).find(side => nt.context.swipe?.[side] === 'more');
}
async function nativeMenu(t: Item, at: HTMLElement) {
  const side = moreSide();
  if (!side || !nt.ui.swipe) return false;
  try { await nt.ui.swipe(t.id, side, {at}); return true; }
  catch (error) { if ((error as {code?:string})?.code !== 'unsupported') throw error; }
  return false;
}

async function taskActions(t: Item, at: HTMLElement): Promise<void> {
  const grid = phoneGrid(view);
  if (!grid && await nativeMenu(t, at)) return;
  const inTray = !!at.closest('.tray');
  const actions = [{value:'star', label:t.starred ? tr('取消标星','Unstar') : tr('标星','Star')}];
  if (grid && !isDone(t)) actions.unshift({value:'move', label:inTray ? tr('分配象限','Assign quadrant') : tr('调整象限','Change quadrant')});
  if (grid && moreSide()) actions.push({value:'more', label:tr('更多操作','More actions')});
  actions.push({value:'delete', label:tr('删除事项','Delete task')});
  const action = await nt.ui.choose(actions, {at});
  if (!action) return;
  if (action === 'more') {
    if (!at.isConnected || !await nativeMenu(t, at)) await nt.ui.toast(tr('原生菜单不可用。','Native menu unavailable.'));
  } else if (action === 'move' && grid && !isDone(t)) {
    await choosePlacement(t.id, inTray);
  } else if (action === 'star') {
    if (grid) {
      if (!await unchanged(t)) throw {code:'conflict'};
      return changeStar(t);
    }
    await commit(() => nt.apply([{op:'task.update', id:t.id, starred:!t.starred}]));
  } else if (action === 'delete') {
    const title = t.title.length > 60 ? t.title.slice(0, 60) + '…' : t.title;
    if (!await nt.ui.confirm(tr(`删除事项「${title}」？`, `Delete “${title}”?`))) return;
    if (grid) return deleteFromGrid(t);
    await commit(() => nt.apply([{op:'task.delete', id:t.id}]));
  }
}

function clearLongPress() {
  clearTimeout(press?.timer);
  press?.row.classList.remove('touch-pressed');
  press = undefined;
}

function showActions(row: HTMLElement) {
  clearLongPress();
  if (!row.isConnected || dragging) return;
  const task = board?.data.tasks.find(item => item.id === row.dataset.id);
  if (!task) return;
  void run(async () => {
    row.classList.add('menu-open');
    try { await taskActions(task, row); }
    finally { row.classList.remove('menu-open'); }
  });
}

async function move(t: Item, q: Q | undefined) {
  if (!board || isDone(t)) return;
  const old = board.pinned.get(t.id);
  if (old === q) return;
  const index = view.narrow && view.inbox ? [...root.querySelectorAll('.tray .row:not(.done)')]
    .findIndex(row => row.getAttribute('data-id') === t.id) : -1;
  await commit(() => setPin(nt.storage, t.id, q), t.id);
  const current = placement(t.id);
  if (!current) return;
  if (board.pinned.get(t.id) !== q) return nt.ui.toast(tr('分类已变更，请核对当前位置。','Placement changed. Check the current quadrant.'));
  // Let people work through their inbox without having to reopen it after every tap.
  const remaining = root.querySelectorAll<HTMLButtonElement>('.tray .move');
  const stay = index >= 0 && view.narrow && current.q !== 4 && remaining.length > 0;
  const visible = stay || revealItem(t.id);
  const name = quadrantNames()[current.q];
  const text = q === undefined ? tr(`已恢复自动分类 · ${name}`, `Automatic · ${name}`) : tr(`已固定在「${name}」`, `Pinned to ${name}`);
  const description = stay ? `${text} · ${t.title}` : visible ? text : `${text} · ${tr('当前筛选下不可见', 'hidden by the current filter')}`;
  message(description, async () => {
    if (await nt.storage.get(keyFor(t.id)) !== q) {
      await refresh();
      return nt.ui.toast(tr('分类已更改，未撤销。', 'Placement changed. Nothing undone.'));
    }
    await commit(() => setPin(nt.storage, t.id, old), t.id);
    return { id: t.id };
  }, undefined, stay ? t.id : undefined);
  if (stay) {
    const next = remaining[Math.min(index, remaining.length - 1)];
    next.focus({preventScroll:true});
    next.scrollIntoView({block:'nearest'});
  }
}
async function complete(t: Item) {
  if (t.status === 'waiting' && !await nt.ui.confirm(tr('事项还在等待中，仍要完成吗？', 'This task is still waiting. Complete it anyway?'))) return;
  if (t.due?.repeat && isDone(t)) return nt.ui.open(t.id);
  const finishing = !isDone(t);
  let task = t;
  let day: string;
  if (finishing && t.due?.repeat) {
    let confirmedDay: string | undefined;
    while (true) {
      const live = (await nt.data()).tasks.find(it => it.id === t.id);
      const sameOccurrence = live && !live.dropped && live.status !== 'dropped' && !live.paused && live.status !== 'paused'
        && live.due?.repeat && live.due.date === t.due.date
        && Number(live.completions?.count ?? 0) === Number(t.completions?.count ?? 0);
      if (!sameOccurrence) return nt.ui.toast(tr('重复事项已发生变化，请在详情中核对。', 'The repeating task changed. Check it in task details.'));
      // A confirmation or host read can cross midnight. Recheck both the occurrence and the day.
      day = localDay();
      task = live;
      if (live.completions?.last !== day || confirmedDay === day) break;
      if (!await nt.ui.confirm(tr('今天已完成过这个重复事项，继续完成下一次吗？', 'Already completed today. Complete the next occurrence?'))) return;
      confirmedDay = day;
    }
  } else day = localDay();
  dismiss();
  const row = root.querySelector<HTMLElement>(`.row[data-id="${CSS.escape(t.id)}"]`);
  row?.setAttribute('aria-busy','true');
  try { await commit(() => markDone(nt, task, day)); }
  finally { row?.removeAttribute('aria-busy'); }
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
  if (!after || isDone(after) !== finishing) return nt.ui.toast(tr('未确认事项状态，请刷新后核对。','Could not confirm the change. Check the task again.'));
  if (finishing) void nt.ui.sound('done').catch(() => {});
  if (!finishing) revealItem(t.id);
  message(`${finishing ? tr('已完成', 'Completed') : tr('已恢复待办', 'Reopened')} · ${t.title}`, async () => {
    const live = (await nt.data()).tasks.find(it => it.id === t.id);
    if (!live || live.updated_at !== after.updated_at || live.status !== after.status || isDone(live) !== finishing || live.due?.repeat) {
      await refresh();
      return nt.ui.toast(tr('事项已更改，未撤销。', 'Task changed. Nothing undone.'));
    }
    await commit(() => markDone(nt, live, localDay()));
    if (finishing || view.filter.done) return { id: t.id };
  });
}

async function add(q: Q) {
  const { folder, range, starOnly } = view.filter;
  const result = await nt.ui.dialog('add', { title: addLabel(), args: {
    q, folder: folder && folder !== 'root' ? folder : null, rootName:board?.data.prefs?.root_name || '',
    date: range === 'today' || range === 'week' ? localDay() : '', starred: starOnly, rules:board?.rules ?? null,
  } });
  if (!result || typeof result !== 'object' || Array.isArray(result)) return;
  dismiss();
  await refresh();
  const t = board?.data.tasks.find(it => it.id === result.id);
  if (t && board && !revealItem(t.id)) {
    message(tr('已添加，当前筛选下不可见。','Added outside the current filter.'), async () => {
      await clearStar();
      Object.assign(view.filter, {range:'all', folder:''});
      return {id:t.id};
    },tr('清除筛选并查看','Clear filters and show'));
  }
}

async function clearStar() {
  if (!view.filter.starOnly) return;
  await nt.device.storage.set(optionsKey, {...view.filter, compact:view.compact, grid:view.grid, starOnly:false});
  view.filter.starOnly = false;
}

async function menu(at: HTMLElement, which: string) {
  if (!board) return;
  if (which === 'options') {
    const dialogId = nt.id();
    let result = await nt.ui.dialog('filters', {title:filtersLabel(), args:{...view.filter, compact:view.compact, grid:view.grid, narrow:view.narrow, dialogId}});
    if (result === null) {
      // Outside tap / system close: ignore earlier dialogs if nothing changed this time.
      const saved = await nt.device.storage.get(optionsKey);
      if (!saved || typeof saved !== 'object' || Array.isArray(saved) || saved.dialogId !== dialogId) return;
      result = saved;
    }
    if (!board) return;
    const options = readOptions(result);
    if (!options) return;
    const {compact, grid, ...filter} = options;
    if (filter.folder && filter.folder !== 'root' && !paths(board.data).has(filter.folder)) filter.folder = '';
    view.filter = filter;
    view.compact = compact;
    if (view.narrow && grid !== view.grid && view.focus !== null) zoom(null);
    view.grid = grid;
  } else if (which === 'folder') await chooseFolder(at, view.filter, board.data);
  else if (which === 'sort') await chooseSort(at, view.filter);
  draw();
}

async function click(b: HTMLElement) {
  const {act} = b.dataset;
  if (act === 'retry') return refresh();
  if (!board) return;
  const index = b.closest<HTMLElement>('[data-q]')?.dataset.q;
  const q = index === undefined ? undefined : Number(index) as Q;
  const id = b.closest<HTMLElement>('.row')?.dataset.id;
  const t = id ? board.data.tasks.find(item => item.id === id) : undefined;
  if (t) {
    if (act === 'open' || b.matches('.row')) return nt.ui.open(t.id);
    if (act === 'complete') return complete(t);
    if (act === 'move') return choosePlacement(t.id, q === 4);
  }
  switch (act) {
    case 'clear-filters': await clearStar(); Object.assign(view.filter, {range:'all', folder:''}); break;
    case 'clear-star': await clearStar(); break;
    case 'clear-folder': view.filter.folder = ''; break;
    case 'finished': return openFinished(view);
    case 'inbox': if (view.inbox) return closeTray(); view.inbox = true; break;
    case 'zoom': zoom(view.focus === null ? q! : null); break;
    case 'tile': {
      if (view.active === q) return;
      view.active = q!;
      const scrolled = root.querySelector('.board')!.getBoundingClientRect().top < (b.parentElement?.getBoundingClientRect().bottom ?? 0);
      draw();
      if (scrolled) root.querySelector('.board')?.scrollIntoView({ block:'start' });
      return;
    }
    case 'more': {
      const visible = b.parentElement!.querySelectorAll('.row').length;
      const closing = q === 4 && view.inboxExpanded;
      if (q === 4) view.inboxExpanded = !closing;
      else zoom(q!);
      draw();
      const list = root.querySelector(`:is(.panel,.tray)[data-q="${q}"] .stack`);
      if (closing) list?.querySelector('.more')?.scrollIntoView({block:'nearest'});
      else {
        const first = list?.querySelectorAll<HTMLElement>('.row-main')[visible];
        first?.focus({preventScroll:true});
        first?.scrollIntoView({block:'nearest'});
      }
      return;
    }
    case 'add': return q === undefined ? undefined : add(q);
    case 'options': case 'folder': case 'sort': return menu(b, act);
  }
  draw();
}
root.addEventListener('click', e => {
  const b = (e.target as Element).closest<HTMLElement>('[data-act],.row');
  if (heldRow?.contains(b) && e.detail !== 0) {
    heldRow = undefined;
    e.preventDefault();
    return;
  }
  if (b && !dragging) void run(() => click(b));
});

root.addEventListener('contextmenu', e => {
  const row = (e.target as Element).closest<HTMLElement>('.row');
  if (!row) return;
  e.preventDefault();
  // Some WebViews fire contextmenu before the timer, others after it.
  if (heldRow === row) return;
  if (press?.row === row || e.pointerType === 'touch') heldRow = row;
  showActions(row);
});

root.addEventListener('pointerdown', e => {
  clearLongPress();
  heldRow = undefined;
  if (e.pointerType !== 'touch' || !e.isPrimary || busy) return;
  const row = (e.target as Element).closest<HTMLElement>('.row');
  if (!row) return;
  // Touch WebViews may defer :active until finger-up or skip it altogether.
  if (!(e.target as Element).closest('.complete,.move')) row.classList.add('touch-pressed');
  const timer = window.setTimeout(() => {
    heldRow = row;
    showActions(row);
  }, 500);
  press = {row, pointer:e.pointerId, x:e.clientX, y:e.clientY, timer};
});
root.addEventListener('pointermove', e => {
  if (press && e.pointerId === press.pointer && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 8) clearLongPress();
});
window.addEventListener('pointerup', clearLongPress);
window.addEventListener('pointercancel', clearLongPress);
window.addEventListener('blur', clearLongPress);
window.addEventListener('scroll', clearLongPress, {passive:true, capture:true});
root.addEventListener('change', e => {
  if (!(e.target instanceof HTMLElement) || !e.target.matches('.ranges')) return;
  const range = e.target.getAttribute('value');
  if (range !== 'all' && range !== 'today' && range !== 'week' && range !== 'none') return;
  view.filter.range = range;
  draw();
});

document.addEventListener('keydown', e => {
  if (busy || dragging || e.defaultPrevented || e.isComposing || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
  if (e.key === 'Escape' && (view.inbox || view.focus !== null)) {
    e.preventDefault();
    if (view.inbox) return closeTray();
    zoom(null);
    draw();
    return;
  }
  if (!(e.target instanceof HTMLButtonElement)) return;
  if (e.target.matches('.tile')) navigateChoices(e,e.target,2);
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
  if (target.querySelector('.dragging')) { endDrag(); draw(); return; }
  const item = board?.data.tasks.find(t => t.id === dragging);
  const q = Number(target.dataset.q ?? 4) as Q;
  endDrag();
  if (item) void run(() => move(item, q));
});
root.addEventListener('dragend', () => { endDrag(); draw(); });
function resize() {
  const narrow = isNarrow();
  if (narrow !== view.narrow && view.focus !== null) zoom(null);
  view.narrow = narrow;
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
window.addEventListener('resize', () => {
  if (view.narrow) shrinkTiles();
  else if (view.limit !== desktopLimit()) draw();
});
window.addEventListener('scroll', () => { if (view.narrow) shrinkTiles(); }, {passive:true});
nt.on('data', dataChanged);
nt.on('context', () => { clearDueCache(); resize(); midnight(); void refresh(); });
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) { clearDueCache(); midnight(); void refresh(); }
});
midnight();
void refresh();
