import { group, localDay, type Criteria, type Item, type Q } from './model';
import { escape as esc, tr } from './shared';
import { paths, type readBoard } from './store';
import symbols from './symbols.svg?raw';
import brandIcon from '../icon.svg?raw';
import { name as pluginName } from '../plugin.json';

export type Board = Awaited<ReturnType<typeof readBoard>>;
export type View = {
  filter: Omit<Criteria, 'days' | 'undatedInbox'>;
  active: Q; focus: Q | null; inbox: boolean; compact: boolean; narrow: boolean;
  expanded: Set<number>;
};
export const quadrantNames = () => [tr('立即处理', 'Do now'), tr('计划安排', 'Plan'), tr('委托他人', 'Delegate'), tr('暂时搁置', 'Later'), tr('待分配', 'Inbox')];
export const sortNames = () => ({due: tr('按截止时间', 'Due date'), new: tr('按添加时间', 'Newest first'), star: tr('标星优先', 'Starred first')});
export const allFolders = () => tr('全部文件夹', 'All folders');
export const rootName = (b: Board) => b.data.prefs?.root_name || tr('根目录', 'Root');
export const rulesLabel = () => tr('分类规则', 'Classification rules');
export const resetLabel = () => tr('清除筛选', 'Clear filters');
export const doneLabel = () => tr('显示今日已完成', 'Show tasks finished today');
export const addLabel = () => tr('添加事项', 'Add task');
export const icon = (id: string, cls = '') => `<svg class="io ${cls}" aria-hidden="true"><use href="#${id}"/></svg>`;
const art = (i: number) => `<svg class="art" aria-hidden="true"><use href="#art${i}"/></svg>`;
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
    void dueCache.get(key)!.then(text => { if (node.isConnected) node.textContent = text; });
  }
}

export function paint(root: HTMLElement, board: Board, view: View) {
  const { data, pinned, rules } = board;
  const { filter, active, focus, narrow, compact } = view;
  const today = localDay();
  const { groups, counts, total, completed } = group(data, pinned, { ...filter, ...rules }, today);
  const names = quadrantNames();
  const hints = [tr('重要且紧急', 'Important · Urgent'), tr('重要不紧急', 'Important · Not urgent'),
    tr('紧急不重要', 'Urgent · Less important'), tr('不重要不紧急', 'Neither')];
  const folders = paths(data);
  const rootTitle = rootName(board);
  const folder = filter.folder === 'root' ? rootTitle : folders.get(filter.folder) || allFolders();
  const filtered = !!(filter.folder || filter.starOnly || filter.range !== 'all');
  const selection = narrow ? active : focus;
  const ranges = {all: tr('全部', 'All'), today: tr('今天', 'Today'), week: tr('近 7 天', '7 days'), none: tr('无截止时间', 'No date')};
  const badge = (i: number) => `<span class="badge">${counts[i]}</span>`;
  const head = (i: number) => `${art(i)}<span class="copy"><span class="title">${names[i]}${badge(i)}</span><span class="hint">${hints[i]}</span></span>`;
  const ratio = total ? 100 * completed / total : 0;
  const progress = `<button class="progress" data-act="done" aria-pressed="${filter.done}" ${label(doneLabel())}>
    <svg viewBox="0 0 20 20" aria-hidden="true"><g fill="none" stroke-width="3"><circle cx="10" cy="10" r="8" stroke="var(--nt-rail)"/><circle cx="10" cy="10" r="8" pathLength="100" stroke="var(--nt-primary)" stroke-dasharray="${ratio} 100"/></g></svg>
    ${tr('今日已完成', 'Done today')} <strong>${completed}/${total}</strong></button>`;

  function row(t: Item) {
    const done = t.status === 'done';
    const waiting = t.status === 'waiting';
    const due = t.due;
    const id = esc(t.id);
    const folderText = t.folder_id ? folders.get(t.folder_id) || tr('其他文件夹', 'Other folder') : rootTitle;
    const move = pinned.has(t.id) ? tr('已手动指定 · 调整象限', 'Pinned · Change quadrant') : tr('调整象限，可拖动', 'Change quadrant or drag');
    return `<article class="row${done ? ' done' : ''}${waiting ? ' waiting' : ''}" data-id="${id}" draggable="${!narrow && !done}">
      <button class="complete" data-act="complete" ${label(`${done ? tr('恢复待办', 'Reopen') : tr('完成', 'Complete')}: ${t.title}`)}><span class="circle">${icon('check')}</span></button>
      <button class="row-main" data-act="open" title="${esc(t.title)}">
        <span class="task-title"><span class="text">${esc(t.title)}</span>${t.starred ? icon('star','star') : ''}${waiting ? `<small>${tr('等待中', 'Waiting')}</small>` : ''}</span>
        ${compact ? '' : `<span class="meta">${due ? `<span class="date ${due.date < today ? 'late' : due.date === today ? 'today' : ''}">${icon('clock')}<span data-date="${id}">${esc(due.date)}</span></span><i></i>` : ''}<span title="${esc(folderText)}">${icon('folder')}<span>${esc(folderText)}</span></span></span>`}
      </button>
      ${done ? '' : `<button class="move${pinned.has(t.id) ? ' pinned' : ''}" data-act="move" ${label(move)}>${pinned.has(t.id) ? '<svg class="io" aria-hidden="true" viewBox="0 0 24 24"><path d="m16 3 5 5-2 2-2-1-4 6 1 3-2 1-7-7 1-2 3 1 6-4-1-2Z M8.5 15.5 3 21"/></svg>' : icon(narrow ? 'sort' : 'grip', 'grip')}</button>`}
    </article>`;
  }
  function stack(i: number) {
    const items = groups[i];
    const limit = view.expanded.has(i) || selection === i ? items.length : i === 4 ? 6 : 10;
    if (!items.length) {
      if (filtered) return `<button class="empty" data-act="reset">${tr('没有匹配的事项 · 清除筛选', 'No matches · Clear filters')}</button>`;
      return `<button class="empty" data-act="add">${icon('plus')}${addLabel()}</button>`;
    }
    return items.slice(0, limit).map(row).join('') + (items.length > limit ? `<button class="more" data-act="more">${tr(`展开其余 ${items.length - limit} 项`, `Show ${items.length - limit} more`)}${icon('down')}</button>` : '');
  }
  function panel(i: number) {
    if (selection !== null && selection !== i) return '';
    const zoom = selection === null ? tr('展开此象限', 'Expand quadrant') : tr('查看全部象限', 'All quadrants');
    return `<section class="panel" data-q="${i}" aria-label="${names[i]}">
      ${narrow ? '' : `<header>${head(i)}<button data-act="add" ${label(`${addLabel()} · ${names[i]}`)}>${icon('plus')}</button><button data-act="zoom" ${label(zoom)}>${icon(selection === null ? 'expand' : 'shrink')}</button></header>`}
      <div class="stack">${stack(i)}</div>
      ${narrow && groups[i].length ? `<button class="mobile-add" data-act="add">${icon('plus')}${addLabel()}</button>` : ''}
    </section>`;
  }
  root.className = `${narrow ? 'narrow' : 'wide'}${compact ? ' compact' : ''}`;
  root.innerHTML = `${symbols}
    <div class="top">
      <div class="overview">${narrow ? `<span class="mark" aria-hidden="true">${brandIcon}</span><strong>${esc(tr(pluginName.zh, pluginName.en))}</strong>` : progress}</div>
      <button class="tray-btn" data-act="inbox" aria-expanded="${view.inbox}">${icon('inbox')}${names[4]}${badge(4)}</button>
      <button class="primary" data-act="add" ${label(addLabel())}>${icon('plus')}${narrow ? '' : addLabel()}</button>
    </div>
    <div class="toolbar">
      <nav class="ranges" aria-label="${tr('截止日期', 'Due date')}">${Object.entries(ranges).map(([key, text]) => `<button data-act="range" data-range="${key}" aria-pressed="${filter.range === key}">${text}</button>`).join('')}</nav>
      <div class="tools">
        ${narrow ? '' : `<button data-act="folder" aria-pressed="${!!filter.folder}" title="${esc(folder)}">${icon('folder')}<span>${esc(folder)}</span>${icon('down')}</button>
        <button data-act="sort">${icon('sort')}${sortNames()[filter.sort]}${icon('down')}</button>`}
        <button class="tune" data-act="options" ${label(tr('筛选和设置', 'Filters and settings'))} aria-pressed="${filter.starOnly || compact || filter.done || (narrow && !!filter.folder)}">${icon('tune')}</button>
      </div>
    </div>
    ${filter.starOnly || (narrow && filter.folder) ? `<button class="chip" data-act="reset">${[filter.starOnly && tr('只看标星', 'Starred only'), narrow && filter.folder && esc(folder)].filter(Boolean).join(' · ')} ${icon('close')}</button>` : ''}
    ${view.inbox ? `<section class="tray" data-q="4"><header><strong>${names[4]}</strong><span class="hint">${narrow ? tr('点右侧图标分配', 'Use the right-hand control') : tr('拖到下方象限，或点右侧图标分配', 'Drag to a quadrant or use the right-hand control')}</span><button data-act="inbox" ${label(tr('收起', 'Collapse'))}>${icon('close')}</button></header><div class="stack">${stack(4)}</div></section>` : ''}
    ${narrow ? `<nav class="tiles">${hints.map((_,i) => `<button class="tile" data-q="${i}" data-act="tile" aria-pressed="${active === i}">${head(i)}</button>`).join('')}</nav>
      <div class="mini" data-q="${active}"><strong>${names[active]}</strong>${progress}</div>` : ''}
    <div class="board${selection !== null ? ' single' : ''}">${hints.map((_,i) => panel(i)).join('')}</div>`;
  root.setAttribute('aria-busy', 'false');
  if (!compact) formatDates(root, data);
}
