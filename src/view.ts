import { collapsedLimit, group, isDone, localDay, type Criteria, type Item, type Q } from './model';
import { escape as esc, quadrantHints, quadrantNames, tr } from './shared';
import { paths, type readBoard } from './store';
import { icon, quadrantIcons, symbols } from './icons';

export type Board = Awaited<ReturnType<typeof readBoard>>;
export type View = {
  filter: Omit<Criteria, 'days' | 'undatedInbox'>;
  active: Q; focus: Q | null; inbox: boolean; compact: boolean; narrow: boolean; grid: boolean;
  limit: number; inboxExpanded: boolean; inboxOnly: boolean;
};
export const hasFilters = (f: View['filter']) => !!(f.folder || f.starOnly || f.range !== 'all');
export const phoneGrid = (v: View) => v.narrow && v.grid && !v.inboxOnly;
export const sortNames = () => ({due: tr('按截止时间', 'Due date'), new: tr('按添加时间', 'Newest first'), star: tr('标星优先', 'Starred first')});
export const allFolders = () => tr('全部文件夹', 'All folders');
export const rootName = (b: Pick<Board, 'data'>) => b.data.prefs?.root_name || tr('根目录', 'Root');
export const resetLabel = () => tr('清除筛选', 'Clear filters');
export const addLabel = () => tr('添加事项', 'Add task');
const label = (text: string) => `aria-label="${esc(text)}" title="${esc(text)}"`;

const dueCache = new Map<string, Promise<string>>();
export function clearDueCache() { dueCache.clear(); }
function formatDates(root: HTMLElement, data: Board['data']) {
  const tasks = new Map(data.tasks.map(t => [t.id, t]));
  for (const node of root.querySelectorAll<HTMLElement>('[data-date]')) {
    const due = tasks.get(node.dataset.date!)?.due;
    if (!due) continue;
    const key = JSON.stringify([due.date, due.time, due.from]);
    if (!dueCache.has(key)) {
      if (dueCache.size > 500) dueCache.clear();
      dueCache.set(key, nt.format.due(due).catch(() => `${due.date} ${due.time || ''}`));
    }
    void dueCache.get(key)!.then(text => {
      if (node.isConnected) { node.textContent = text; node.title = text; }
    });
  }
}

export function paint(root: HTMLElement, board: Board, view: View) {
  const { data, pinned, rules } = board;
  const { filter, active, focus, narrow, compact } = view;
  const today = localDay();
  const { groups, counts, total, todayCount, allTotal } = group(data, pinned, { ...filter, ...rules }, today);
  const names = quadrantNames();
  const hints = quadrantHints();
  const folders = paths(data);
  const rootTitle = rootName(board);
  const folder = filter.folder === 'root' ? rootTitle : folders.get(filter.folder) || allFolders();
  const noMatches = hasFilters(filter) && !total;
  const grid = phoneGrid(view);
  const selection = narrow && !grid ? active : focus;
  const tiled = grid && selection === null;
  const ranges = {all: tr('全部', 'All'), today: tr('今天', 'Today'), week: tr('近 7 天', '7 days'), none: tr('无日期', 'No date')};
  const badge = (i: number) => `<span class="badge" title="${tr('未完成', 'Open tasks')}">${counts[i]}</span>`;
  const head = (i: number) => `<span class="glyph">${icon(quadrantIcons[i])}</span>
    <span class="copy"><span class="title-line"><span class="title" title="${esc(names[i])}">${names[i]}</span>${narrow ? '' : badge(i)}</span><span class="hint">${hints[i]}</span></span>${narrow ? badge(i) : ''}`;
  const ratio = allTotal ? 100 * todayCount / allTotal : 0;
  const progressLabel = tr(`查看今日完成 · ${todayCount} 项`, `View tasks done today: ${todayCount}`);
  const progress = `<button class="progress" data-act="finished" aria-haspopup="dialog" aria-controls="finished" ${label(progressLabel)}>
    <svg viewBox="0 0 20 20" aria-hidden="true"><g fill="none" stroke-width="2.5"><circle cx="10" cy="10" r="8" stroke="var(--nt-rail)"/>${ratio ? `<circle cx="10" cy="10" r="8" pathLength="100" stroke="var(--nt-primary)" stroke-linecap="round" stroke-dasharray="${ratio} 100"/>` : ''}</g></svg>
    <span class="progress-label">${tr('今日完成', 'Done today')}</span><strong>${todayCount}</strong></button>`;
  const inboxButton = `<button class="tray-btn" data-act="inbox">${icon('inbox','tray-icon')}<span class="tray-name">${names[4]}</span>${badge(4)}${icon('down','tray-arrow')}</button>`;
  const rangeLabel = tr('截止日期', 'Due date');
  const rangeOptions = Object.entries(ranges).map(([key, text]) => `<option value="${key}">${text}</option>`).join('');
  const clearLabel = (text: string) => label(tr(`清除筛选：${text}`,`Clear filter: ${text}`));
  const tools = `<div class="tools">
      ${narrow ? `<button data-act="folder" aria-pressed="${!!filter.folder}" ${label(`${tr('文件夹','Folder')} · ${folder}`)}>${icon('folder')}</button>` : `<div class="folder-filter${filter.folder ? ' selected' : ''}">
        <button data-act="folder" aria-pressed="${!!filter.folder}" ${label(folder)}>${icon('folder')}<span>${esc(folder)}</span>${filter.folder ? '' : icon('down')}</button>
        ${filter.folder ? `<button data-act="clear-folder" ${clearLabel(folder)}>${icon('close')}</button>` : ''}
      </div>`}
      <button data-act="sort" aria-pressed="${filter.sort !== 'due'}" ${label(`${tr('排序', 'Sort')} · ${sortNames()[filter.sort]}`)}>${icon('sort')}</button>
  </div>`;

  function chip(key: string, text: string) {
    return `<button class="chip ${key}" data-act="${key}" ${clearLabel(text)}><span>${esc(text)}</span>${icon('close')}</button>`;
  }
  const chips = (filter.starOnly ? chip('clear-star',tr('只看标星','Starred only')) : '')
    + (narrow && filter.folder ? chip('clear-folder',folder) : '');

  function row(t: Item, bucket: number) {
    const done = isDone(t);
    const waiting = t.status === 'waiting';
    const due = t.due;
    const id = esc(t.id);
    const folderText = t.folder_id ? folders.get(t.folder_id) || tr('其他文件夹', 'Other folder') : rootTitle;
    const fixed = pinned.has(t.id);
    const inTray = bucket === 4;
    const small = tiled && !inTray;
    const move = inTray ? tr('分配象限', 'Assign quadrant') : tr('调整象限', 'Change quadrant');
    const moveLabel = [move, fixed ? tr('已固定','Pinned') : '', narrow ? '' : tr('可拖动','Draggable'), t.title].filter(Boolean).join(' · ');
    const moveIcon = fixed ? icon('pin') : '<span class="matrix-icon" aria-hidden="true"><i></i><i></i><i></i><i></i></span>';
    const moveContent = inTray && narrow ? `<span class="assign-label">${moveIcon}${tr('分配','Assign')}</span>` : moveIcon;
    const complete = done ? (due?.repeat ? tr('查看重复事项','View recurring task') : tr('恢复待办', 'Reopen')) : tr('完成', 'Complete');
    const date = due ? `<span class="date${!done && due.date < today ? ' late' : !done && due.date === today ? ' today' : ''}">${compact && !small ? '' : icon('clock')}<span data-date="${id}">${esc(due.date)}</span></span>` : '';
    const status = waiting ? `<span class="waiting-label">${tr('等待中', 'Waiting')}</span>` : '';
    const details = small ? `<span class="mini-meta">${date || status || `<span class="mini-folder">${icon('folder')}<bdi>${esc(folderText)}</bdi></span>`}${date ? status : ''}${fixed ? icon('pin','mini-pin') : ''}</span>`
      : compact ? (waiting || date ? `<span class="details">${date}${status}</span>` : '')
      : `<span class="meta">${date}${status}${due || waiting ? '<i aria-hidden="true"></i>' : ''}<span title="${esc(folderText)}">${due || waiting ? '' : icon('folder')}<span class="folder-path"><bdi>${esc(folderText)}</bdi></span></span></span>`;
    return `<article class="row${done ? ' done' : ''}${waiting ? ' waiting' : ''}" data-id="${id}" draggable="${!narrow && !done}">
      <button class="complete" data-act="complete" ${label(`${complete}: ${t.title}`)}><span class="circle">${icon('check')}</span></button>
      <button class="row-main" data-act="open" title="${esc(t.title)}">
        <span class="task-title"><span class="text">${esc(t.title)}</span>${t.starred ? icon('star','star') : ''}</span>
        ${details}
      </button>
      ${done || small ? '' : `<button class="move${fixed ? ' pinned' : ''}" data-act="move" aria-haspopup="dialog" ${label(moveLabel)}>${moveContent}</button>`}
    </article>`;
  }
  function stack(i: number) {
    const items = groups[i];
    const firstDone = filter.done ? items.findIndex(isDone) : -1;
    const collapsed = collapsedLimit(i as Q, view.limit);
    const expanded = i === 4 && view.inboxExpanded;
    const limit = grid || view.inboxOnly || expanded || selection === i ? items.length : collapsed;
    if (!items.length) {
      if (grid && hasFilters(filter)) return `<button class="empty no-match" data-act="clear-filters">${icon(quadrantIcons[i],'empty-icon')}<span>${tr('暂无匹配事项','No matches')}</span><span>${resetLabel()}</span></button>`;
      return `<button class="empty${noMatches ? ' is-short' : ''}" data-act="add" ${label(`${addLabel()} · ${names[i]}`)}>${icon(quadrantIcons[i],'empty-icon')}<span>${icon('plus')}${addLabel()}</span></button>`;
    }
    const toggle = !grid && !view.inboxOnly && items.length > collapsed && selection !== i
      ? `<button class="more" data-act="more" aria-expanded="${expanded}">${expanded ? tr('收起列表', 'Show fewer') : tr(`查看其余 ${items.length - collapsed} 项`, `Show ${items.length - collapsed} more`)}${icon(i === 4 ? 'down' : 'expand')}</button>` : '';
    const divider = `<span class="done-heading">${tr('今日完成','Done today')} · ${items.length - firstDone}</span>`;
    return items.slice(0,limit).map((item,n) => (n === firstDone ? divider : '') + row(item,i)).join('') + toggle;
  }
  function inlineAdd(i: number) {
    return `<button class="inline-add" data-act="add" ${label(`${addLabel()} · ${names[i]}`)}>${icon('plus')}${addLabel()}</button>`;
  }
  function tray() {
    const hasItems = groups[4].length > 0;
    if (view.inboxOnly) return `<section class="tray" data-q="4" aria-label="${names[4]}">
      <header>${inlineAdd(4)}${badge(4)}</header>
      <div class="stack">${hasItems ? stack(4) : `<p class="inbox-empty">${hasFilters(filter) ? tr('暂无匹配事项','No matches') : tr('没有待分配事项','Inbox is empty')}</p>`}</div>
    </section>`;
    const actions = !hasItems ? inlineAdd(4) : `<span class="hint">${tr('拖到下方象限，或点右侧图标分配', 'Drag to a quadrant or use the right-hand control')}</span>
      <button data-act="add" ${label(tr('添加到待分配','Add to Inbox'))}>${icon('plus')}</button>`;
    return `<section class="tray" data-q="4" aria-label="${names[4]}">
      <header>${actions}<button data-act="inbox" ${label(tr('收起待分配', 'Collapse Inbox'))}>${icon('close')}</button></header>
      ${hasItems ? `<div class="stack">${stack(4)}</div>` : ''}
    </section>`;
  }
  function panel(i: number) {
    if (selection !== null && selection !== i) return '';
    const zoom = selection === null ? tr('展开此象限', 'Expand quadrant') : tr('查看全部象限', 'All quadrants');
    if (grid) return `<section class="panel" data-q="${i}" aria-label="${names[i]}">
      <header><button class="panel-title" data-act="zoom" ${label(`${zoom} · ${names[i]}`)}>
        <span class="glyph">${icon(quadrantIcons[i])}</span><span class="title">${names[i]}</span>${badge(i)}
        ${tiled ? '' : `<span class="all-quadrants">${icon('shrink')}${tr('四象限','All')}</span>`}
      </button><button data-act="add" ${label(`${addLabel()} · ${names[i]}`)}>${icon('plus')}</button></header>
      <div class="stack" tabindex="0" role="region" aria-label="${names[i]}">${stack(i)}</div>
    </section>`;
    return `<section class="panel" data-q="${i}" aria-label="${names[i]}">
      ${narrow ? '' : `<header>${head(i)}${groups[i].length ? `<button data-act="add" ${label(`${addLabel()} · ${names[i]}`)}>${icon('plus')}</button>` : ''}<button data-act="zoom" ${label(zoom)}>${icon(selection === null ? 'expand' : 'shrink')}</button></header>`}
      ${narrow && groups[i].length ? inlineAdd(i) : ''}
      <div class="stack">${stack(i)}</div>
    </section>`;
  }
  root.className = `${narrow ? 'narrow' : 'wide'}${compact ? ' compact' : ''}${grid ? ' phone-grid' : ''}${tiled ? ' tiled' : ''}`;
  if (view.inboxOnly) {
    root.classList.add('inbox-dialog');
    root.innerHTML = symbols + tray();
    root.setAttribute('aria-busy','false');
    formatDates(root, data);
    return;
  }
  let controls = root.querySelector('.controls');
  if (!controls) {
    const actions = `<div class="top">${progress}${inboxButton}</div>`;
    const toolbar = `<div class="toolbar"><nt-segmented class="ranges" value="${filter.range}" role="group" ${label(rangeLabel)}>${rangeOptions}</nt-segmented>${tools}</div>`;
    root.innerHTML = `${symbols}<div class="controls">${narrow ? actions + toolbar : toolbar + actions}</div>`;
    controls = root.querySelector('.controls')!;
  } else {
    // Keep host controls mounted so refreshes retain focus and the sliding selection.
    const top = controls.querySelector('.top')!;
    if ((controls.firstElementChild === top) !== narrow) {
      if (narrow) controls.prepend(top);
      else controls.append(top);
    }
    top.querySelector('.progress')!.outerHTML = progress;
    const inbox = top.querySelector('.tray-btn')!;
    inbox.querySelector('.tray-name')!.textContent = names[4];
    inbox.querySelector('.badge')!.textContent = String(counts[4]);
    inbox.querySelector('.badge')!.setAttribute('title', tr('未完成', 'Open tasks'));
    const range = controls.querySelector('.ranges')!;
    if (range.getAttribute('value') !== filter.range) range.setAttribute('value', filter.range);
    if (range.getAttribute('aria-label') !== rangeLabel) {
      range.setAttribute('aria-label', rangeLabel);
      range.setAttribute('title', rangeLabel);
      range.innerHTML = rangeOptions;
    }
    controls.querySelector('.tools')!.outerHTML = tools;
    while (controls.nextSibling) controls.nextSibling.remove();
  }
  const inbox = controls.querySelector('.tray-btn')!;
  inbox.querySelector('.badge')!.toggleAttribute('data-many',counts[4] >= 100 || todayCount >= 100);
  if (narrow) { inbox.setAttribute('aria-haspopup','dialog'); inbox.removeAttribute('aria-expanded'); }
  else { inbox.removeAttribute('aria-haspopup'); inbox.setAttribute('aria-expanded',String(view.inbox)); }
  const toolsNode = controls.querySelector('.tools')!;
  const toolRow = controls.querySelector(narrow ? '.top' : '.toolbar')!;
  if (toolsNode.parentElement !== toolRow) toolRow.append(toolsNode);
  controls.insertAdjacentHTML('afterend', `${chips ? `<div class="chips">${chips}</div>` : ''}
    ${!narrow && view.inbox ? tray() : ''}
    ${narrow && !grid ? `<nav class="tiles${counts.slice(0,4).some(n => n >= 100) ? ' many' : ''}" aria-label="${tr('选择象限', 'Choose quadrant')}">${hints.map((_,i) => `<button class="tile" data-q="${i}" data-act="tile" aria-pressed="${active === i}" tabindex="${active === i ? 0 : -1}">${head(i)}</button>`).join('')}</nav>` : ''}
    <div class="board${selection !== null ? ' single' : ''}">${hints.map((_,i) => panel(i)).join('')}</div>`);
  root.setAttribute('aria-busy', 'false');
  formatDates(root, data);
}
