import { assign, collapsedLimit, group, isDone, localDay, overviewLimit, type Item, type Q } from './model';
import { localize, navigateChoices, problem, quadrantNames, tr } from './shared';
import { keyFor, markDone, paths, readBoard, setPin } from './store';
import { refreshCard } from './card';
import { chooseFolder, chooseSort, displayChannel, optionsKey, readOptions, saveOptions } from './filter-options';
import { openFinished } from './finished';
import { inboxTask, pickInInbox } from './inbox';
import { bindTouchDrag } from './touch-drag';
import { addLabel, clearDueCache, paint, phoneGrid, type Board, type View } from './view';
import './page.css';
import './phone-grid.css';

const root = document.querySelector<HTMLElement>('#app')!;
const feedback = document.querySelector<HTMLElement>('#feedback')!;
const media = matchMedia('(max-width: 760px)');
const inboxOnly = root.hasAttribute('data-inbox');
const isNarrow = () => inboxOnly || media.matches || nt.context.layout === 'narrow';
const view: View = {
  inboxOnly,
  filter: { range: 'all', folder: '', sort: 'due', starOnly: false, done: false },
  active: 0, focus: null, inbox: false, compact: false, grid: true, narrow: isNarrow(), limit: 1, inboxExpanded: false,
};
let board: Board | undefined;
let inboxPicker: ReturnType<typeof pickInInbox> | undefined;
let loading: Promise<void> | undefined;
let dirty = false, busy = false;
let dragging: string | undefined;
let back: (() => void) | undefined;
type Reveal = { id: string };
let undo: (() => Promise<Reveal | void>) | undefined;
let messageTimer: number;
let optionsRevision = 0;
let optionsTimer: number | undefined;
let optionsWrite: Promise<void> | undefined;
let offscreen = false;
const changes = inboxOnly ? undefined : displayChannel();
const inboxArgs = inboxOnly ? readOptions(nt.context.args) : undefined;
if (inboxArgs) {
  const {compact, grid, ...filter} = inboxArgs;
  Object.assign(view, {compact, grid, filter});
}

// On phones the settings sheet can cover the board without hiding or focusing
// it. Sandboxed frames may not share broadcasts. Only probe the device key,
// serially, while the phone board is visible; normal events take priority.
function scheduleDisplayCheck(delay = 400) {
  clearTimeout(optionsTimer);
  if (inboxOnly || !view.narrow || !board || document.hidden || offscreen) return;
  optionsTimer = window.setTimeout(() => void loadPreferences(true), delay);
}

// Refresh the complete device-local board state. Inbox dialogs use their opener
// arguments instead, so they remain a deliberate snapshot for that dialog.
async function loadPreferences(quiet = false) {
  if (inboxOnly) return;
  clearTimeout(optionsTimer);
  const revision = ++optionsRevision;
  if (optionsWrite) await optionsWrite;
  if (revision !== optionsRevision) return;
  let raw: unknown;
  try { raw = await nt.device.storage.get(optionsKey); }
  catch (error) {
    if (revision !== optionsRevision) return;
    scheduleDisplayCheck(5000);
    if (!quiet) void nt.ui.toast(problem(error));
    return;
  }
  if (revision !== optionsRevision) return;
  scheduleDisplayCheck();
  const options = readOptions(raw);
  if (!options) return;
  if (board) validateFolder(options, board);
  const changed = view.grid !== options.grid || view.compact !== options.compact
    || view.filter.range !== options.range || view.filter.folder !== options.folder
    || view.filter.sort !== options.sort || view.filter.starOnly !== options.starOnly
    || view.filter.done !== options.done;
  if (!changed) return;
  if (view.narrow && view.grid !== options.grid && view.focus !== null) zoom(null);
  Object.assign(view.filter, {
    range: options.range, folder: options.folder, sort: options.sort,
    starOnly: options.starOnly, done: options.done,
  });
  view.compact = options.compact;
  view.grid = options.grid;
  // Layout can use the last snapshot even when the next task/pin read is slow.
  if (board) draw();
}

function validateFolder(filter: View['filter'], snapshot: Board) {
  if (filter.folder && filter.folder !== 'root' && !paths(snapshot.data).has(filter.folder)) filter.folder = '';
}

async function changeFilters(patch: Partial<View['filter']>) {
  const notifySettings = patch.starOnly !== undefined && view.filter.starOnly !== patch.starOnly;
  ++optionsRevision;
  Object.assign(view.filter, patch);
  draw();
  const write = (optionsWrite ?? Promise.resolve()).then(async () => {
    await saveOptions(patch);
    // Top filters never write to synced storage. Only clearing a switch needs
    // to wake a settings frame that cannot share our broadcast channel.
    if (!notifySettings) return;
    try { changes?.postMessage('changed'); } catch { /* Isolated frames rely on the host. */ }
    await nt.storage.set('board-display-revision', nt.id());
  });
  const pending = optionsWrite = write.catch(() => {});
  try { await write; }
  finally {
    if (optionsWrite === pending) {
      optionsWrite = undefined;
      scheduleDisplayCheck();
    }
  }
}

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
  if (act === 'clear-folder' && !view.filter.folder) return '.controls [data-act=folder]';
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
  inboxPicker?.update(board);
  if (grid) {
    if (view.focus === null) {
      fitRows();
      gridSize.observe(root.querySelector('.board .stack')!);
    }
    for (const list of phoneLists()) list.scrollTop = positions.get(listKey(list)) ?? 0;
  } else if (view.narrow) shrinkTiles();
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
    if (board) void refreshCard(board);
  } finally { writing = false; }
}
function dataChanged() {
  if (!writing || (loading && !reuse)) return refresh();
  void loadPreferences();
  reconcile ??= window.setTimeout(() => { void refresh(); }, 10000);
  if (loading) return refresh(reuse);
}
function refresh(cached?: ReadonlyMap<string, Q>) {
  // A data/context event may arrive while drain() is still awaiting the host.
  // Do not queue the local display change behind that request.
  if (board && !cached) void loadPreferences();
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
        if (board) snapshot = await readBoard(nt, reuse);
        else [snapshot] = await Promise.all([readBoard(nt, reuse), loadPreferences()]);
      } catch (error) {
        // A newer data event gets another chance instead of being hidden by an older failure.
        if (dirty) continue;
        board = undefined;
        inboxPicker?.update();
        cancelTouch();
        dragging = undefined;
        clearHighlight();
        dismiss();
        root.setAttribute('aria-busy', 'false');
        root.innerHTML = `<div class="failure">${problem(error)} <button data-act="retry">${tr('重新加载', 'Retry')}</button></div>`;
        return;
      }
      if (dirty) continue;
      const previous = board;
      board = snapshot;
      if (!previous) scheduleDisplayCheck();
      // Synced plugin writes can reach a visible page without a background
      // task/changed event. Relay the fresh snapshot, including pin removals.
      else if (!reuse && (previous.rules.days !== board.rules.days || previous.rules.undatedInbox !== board.rules.undatedInbox
        || previous.pinned.size !== board.pinned.size || [...board.pinned].some(([id,q]) => previous.pinned.get(id) !== q))) {
        void refreshCard(board);
      }
      validateFolder(view.filter, board);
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
    const id = button.dataset.show;
    if (inboxOnly) return void run(() => nt.ui.close({action:'view',id}));
    if (view.narrow && placement(id)?.q === 4) return void run(() => openInbox(id));
    if (!revealItem(id)) void nt.ui.toast(tr('当前视图中没有此事项。','This task is not in the current view.'));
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

async function openInbox(target = ''): Promise<void> {
  const result = await nt.ui.dialog('inbox', {title:quadrantNames()[4], args:{...view.filter, grid:view.grid, compact:view.compact, target}});
  await refresh();
  root.querySelector<HTMLElement>('.tray-btn')?.focus({preventScroll:true});
  if (!result || typeof result !== 'object' || Array.isArray(result)) return;
  if (result.action === 'add') return add(4);
  if (typeof result.id !== 'string' || !placement(result.id)) return;
  if (result.action === 'open') return nt.ui.open(result.id);
  if (result.action === 'view' && !revealItem(result.id)) await nt.ui.toast(tr('当前视图中没有此事项。','This task is not in the current view.'));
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
  if (q === 4) view.inbox = !view.narrow;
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
  if (found.q === 4 && view.narrow && !inboxOnly) {
    const button = root.querySelector<HTMLElement>('.tray-btn');
    button?.scrollIntoView({block:'nearest'});
    return true;
  }
  reveal(found.q);
  const selection = view.narrow ? view.active : view.focus;
  if (!inboxOnly && !phoneGrid(view) && selection !== found.q && index >= collapsedLimit(found.q, view.limit)) {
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
  const taskBefore = placement(id)?.item;
  if (!taskBefore || !board) return;
  if (inboxOnly) inboxPicker = pickInInbox(root, board, id);
  const result = inboxPicker ? await inboxPicker.result : await nt.ui.dialog('assign', {title, args:{id}});
  inboxPicker = undefined;
  // The board may have refreshed while NextTodo was showing the dialog.
  if (loading) await loading;
  const row = root.querySelector<HTMLElement>(`.row[data-id="${CSS.escape(id)}"]:not(.done)`);
  const trigger = row?.querySelector<HTMLButtonElement>('.move');
  trigger?.focus({preventScroll:true});
  if (!board || !result || typeof result !== 'object' || Array.isArray(result)) return;
  // A new automatic rule can move the task out of the Inbox while choosing.
  if (!trigger && !(inboxOnly && inboxTask(board, id))) return;
  const { q, from } = result;
  if (result.id !== id || typeof q !== 'number' || !Number.isInteger(q) || q < -1 || q > 4) return;
  const current = board.pinned.get(id) ?? -1;
  if (q === current) return;
  if (from !== current) return nt.ui.toast(tr('分类已变更，请核对当前位置。','Placement changed. Check the current quadrant.'));
  const task = board.data.tasks.find(t => t.id === id);
  if (task) await move(task, q === -1 ? undefined : q as Q);
}

async function move(t: Item, q: Q | undefined) {
  if (!board || isDone(t)) return;
  const old = board.pinned.get(t.id);
  if (old === q) return;
  const index = inboxOnly ? [...root.querySelectorAll('.tray .row:not(.done)')]
    .findIndex(row => row.getAttribute('data-id') === t.id) : -1;
  await commit(() => setPin(nt.storage, t.id, q), t.id);
  const current = placement(t.id);
  if (!current) return;
  if (board.pinned.get(t.id) !== q) return nt.ui.toast(tr('分类已变更，请核对当前位置。','Placement changed. Check the current quadrant.'));
  // Let people work through their inbox without having to reopen it after every tap.
  const remaining = root.querySelectorAll<HTMLButtonElement>('.tray .move');
  const stay = inboxOnly && current.q !== 4;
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
  }, undefined, stay || (!inboxOnly && view.narrow && current.q === 4) ? t.id : undefined);
  if (stay && index >= 0 && remaining.length) {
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

async function add(q: Q): Promise<void> {
  if (inboxOnly) return nt.ui.close({action:'add'});
  const { folder, range, starOnly } = view.filter;
  const result = await nt.ui.dialog('add', { title: addLabel(), args: {
    q, folder: folder && folder !== 'root' ? folder : null, rootName:board?.data.prefs?.root_name || '',
    date: range === 'today' || range === 'week' ? localDay() : '', starred: starOnly, rules:board?.rules ?? null,
  } });
  if (!result || typeof result !== 'object' || Array.isArray(result)) return;
  dismiss();
  await refresh();
  if (board) void refreshCard(board);
  const t = board?.data.tasks.find(it => it.id === result.id);
  if (t && view.narrow && placement(t.id)?.q === 4 && revealItem(t.id)) return openInbox(t.id);
  if (t && board && !revealItem(t.id)) {
    message(tr('已添加，当前筛选下不可见。','Added outside the current filter.'), async () => {
      await clearFilters();
      return {id:t.id};
    },tr('清除筛选并查看','Clear filters and show'));
  }
}

function clearFilters() {
  return changeFilters({range:'all', folder:'', ...(view.filter.starOnly && {starOnly:false})});
}

async function menu(at: HTMLElement, which: string) {
  if (!board) return;
  if (which === 'folder') {
    const folder = await chooseFolder(at, view.filter, board.data);
    if (folder !== undefined && folder !== view.filter.folder) await changeFilters({folder});
  } else {
    const sort = await chooseSort(at, view.filter);
    if (sort !== undefined && sort !== view.filter.sort) await changeFilters({sort});
  }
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
    if (act === 'open' || b.matches('.row')) return inboxOnly ? nt.ui.close({action:'open',id:t.id}) : nt.ui.open(t.id);
    if (act === 'complete') return complete(t);
    if (act === 'move') return choosePlacement(t.id, q === 4);
  }
  switch (act) {
    case 'clear-filters': return clearFilters();
    case 'clear-star': return changeFilters({starOnly:false});
    case 'clear-folder': return changeFilters({folder:''});
    case 'finished': return openFinished(view);
    case 'inbox':
      if (view.narrow) return openInbox();
      if (view.inbox) return closeTray();
      view.inbox = true; break;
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
    case 'folder': case 'sort': return menu(b, act);
  }
  draw();
}
root.addEventListener('click', e => {
  const b = (e.target as Element).closest<HTMLElement>('[data-act],.row');
  if (b && !dragging) void run(() => click(b));
});

root.addEventListener('contextmenu', e => {
  const row = (e.target as Element).closest<HTMLElement>('.row');
  if (!row) return;
  e.preventDefault();
});

let touchOrigin: {id:string; q:Q; pin?:Q} | undefined;
const cancelTouch = bindTouchDrag(root, {
  canStart: () => !busy && !dragging && !!board && !root.hidden,
  start(id) {
    const source = placement(id);
    if (!source) return;
    touchOrigin = {id, q:source.q, pin:board?.pinned.get(id)};
    dragging = id;
  },
  finish(q) {
    const source = touchOrigin;
    touchOrigin = undefined;
    dragging = undefined;
    if (!source || q === null || q === source.q) return draw();
    void run(async () => {
      if (loading) await loading;
      const current = placement(source.id);
      if (!current || current.q !== source.q || isDone(current.item) || board?.pinned.get(source.id) !== source.pin ||
          await nt.storage.get(keyFor(source.id)) !== source.pin) throw {code:'conflict'};
      await move(current.item, q);
    });
  },
});

root.addEventListener('change', e => {
  if (!(e.target instanceof HTMLElement) || !e.target.matches('.ranges')) return;
  const range = e.target.getAttribute('value');
  if (range !== 'all' && range !== 'today' && range !== 'week' && range !== 'none') return;
  if (view.filter.range !== range) void changeFilters({range}).catch(error => nt.ui.toast(problem(error)));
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
  cancelTouch();
  const narrow = isNarrow();
  if (narrow !== view.narrow && view.focus !== null) zoom(null);
  if (narrow) view.inbox = false;
  view.narrow = narrow;
  scheduleDisplayCheck();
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
if (!inboxOnly) {
  if (changes) changes.onmessage = e => { if (e.data === 'changed') void loadPreferences(); };
  const resumeDisplay = () => { if (board) void loadPreferences(); };
  window.addEventListener('focus', resumeDisplay);
  window.addEventListener('pageshow', resumeDisplay);
  // A host can hide and re-show an embedded page without giving it focus.
  new IntersectionObserver(entries => {
    for (const entry of entries) {
      const wasOffscreen = offscreen;
      offscreen = !entry.isIntersecting;
      if (offscreen) clearTimeout(optionsTimer);
      else if (wasOffscreen) resumeDisplay();
    }
  }).observe(root);
}
nt.on('context', () => { clearDueCache(); resize(); midnight(); void refresh(); });
document.addEventListener('visibilitychange', () => {
  if (document.hidden) clearTimeout(optionsTimer);
  else { clearDueCache(); midnight(); void refresh(); }
});
midnight();
void refresh().then(() => {
  const args = nt.context.args;
  if (inboxOnly && args && typeof args === 'object' && !Array.isArray(args) && typeof args.target === 'string' && args.target) revealItem(args.target);
});
