import { collapsedLimit, group, localDay, type Criteria, type Item, type Q } from './model';
import { escape as esc, quadrantNames, tr } from './shared';
import { paths, type readBoard } from './store';
import symbols from './symbols.svg?raw';

export type Board = Awaited<ReturnType<typeof readBoard>>;
export type View = {
  filter: Omit<Criteria, 'days' | 'undatedInbox'>;
  active: Q; focus: Q | null; inbox: boolean; compact: boolean; narrow: boolean;
  expanded: Set<number>;
};
export const sortNames = () => ({due: tr('按截止时间', 'Due date'), new: tr('按添加时间', 'Newest first'), star: tr('标星优先', 'Starred first')});
export const allFolders = () => tr('全部文件夹', 'All folders');
export const rootName = (b: Board) => b.data.prefs?.root_name || tr('根目录', 'Root');
export const rulesLabel = () => tr('分类规则', 'Classification rules');
export const resetLabel = () => tr('清除筛选', 'Clear filters');
export const doneLabel = () => tr('显示今日已完成', 'Show tasks finished today');
export const addLabel = () => tr('添加事项', 'Add task');
export const icon = (id: string, cls = '') => `<svg class="io ${cls}" aria-hidden="true"><use href="#${id}"/></svg>`;
const glyphs = ['bolt', 'calendar', 'chat', 'cup'];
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
  const hints = [tr('重要且紧急', 'Important · Urgent'), tr('重要不紧急', narrow ? 'Important only' : 'Important · Not urgent'),
    tr('紧急不重要', narrow ? 'Urgent only' : 'Urgent · Less important'), tr('不重要不紧急', 'Neither')];
  const folders = paths(data);
  const rootTitle = rootName(board);
  const folder = filter.folder === 'root' ? rootTitle : folders.get(filter.folder) || allFolders();
  const filtered = !!(filter.folder || filter.starOnly || filter.range !== 'all');
  const selection = narrow ? active : focus;
  const ranges = {all: tr('全部', 'All'), today: tr('今天', 'Today'), week: tr('近 7 天', '7 days'), none: tr('无日期', 'No date')};
  const badge = (i: number) => `<span class="badge">${counts[i]}</span>`;
  const head = (i: number) => `<span class="glyph">${icon(glyphs[i])}</span>
    <span class="copy"><span class="title-line"><span class="title" title="${esc(names[i])}">${names[i]}</span>${narrow ? '' : badge(i)}</span><span class="hint">${hints[i]}</span></span>${narrow ? badge(i) : ''}`;
  const ratio = total ? 100 * completed / total : 0;
  const progress = `<button class="progress" data-act="done" aria-pressed="${filter.done}" ${label(`${doneLabel()} · ${completed}/${total}`)}>
    <svg viewBox="0 0 20 20" aria-hidden="true"><g fill="none" stroke-width="3"><circle cx="10" cy="10" r="8" stroke="var(--nt-rail)"/><circle cx="10" cy="10" r="8" pathLength="100" stroke="var(--nt-primary)" stroke-dasharray="${ratio} 100"/></g></svg>
    <span class="progress-label">${tr('<span>今日</span>完成', 'Done<span> today</span>')}</span><strong>${completed}/${total}</strong></button>`;
  const actions = `<div class="top">
    ${progress}
    <button class="tray-btn" data-act="inbox" aria-expanded="${view.inbox}">${icon('inbox')}${names[4]}${badge(4)}</button>
    <button class="primary" data-act="add" ${label(addLabel())}>${icon('plus')}<span>${addLabel()}</span></button>
  </div>`;
  const tools = `<div class="toolbar">
    <nav class="ranges" aria-label="${tr('截止日期', 'Due date')}">${Object.entries(ranges).map(([key, text]) => `<button data-act="range" data-range="${key}" aria-pressed="${filter.range === key}"><span>${text}</span></button>`).join('')}</nav>
    <div class="tools">
      ${narrow ? '' : `<button data-act="folder" aria-pressed="${!!filter.folder}" ${label(folder)}>${icon('folder')}<span>${esc(folder)}</span>${icon('down')}</button>
      <button data-act="sort" class="${filter.sort !== 'due' ? 'selected' : ''}" ${label(`${tr('排序', 'Sort')} · ${sortNames()[filter.sort]}`)}>${icon('sort')}</button>`}
      <button class="tune" data-act="options" ${label(tr('筛选和设置', 'Filters and settings'))} aria-pressed="${filter.starOnly || compact || filter.done || (narrow && (!!filter.folder || filter.sort !== 'due'))}">${icon('tune')}</button>
    </div>
  </div>`;

  function row(t: Item) {
    const done = t.status === 'done';
    const waiting = t.status === 'waiting';
    const due = t.due;
    const id = esc(t.id);
    const folderText = t.folder_id ? folders.get(t.folder_id) || tr('其他文件夹', 'Other folder') : rootTitle;
    const fixed = pinned.has(t.id);
    const move = fixed ? tr('已手动指定 · 调整象限', 'Pinned · Change quadrant')
      : narrow ? tr('调整象限', 'Change quadrant') : tr('调整象限，可拖动', 'Change quadrant or drag');
    return `<article class="row${done ? ' done' : ''}${waiting ? ' waiting' : ''}" data-id="${id}" draggable="${!narrow && !done}">
      <button class="complete" data-act="complete" ${label(`${done ? tr('恢复待办', 'Reopen') : tr('完成', 'Complete')}: ${t.title}`)}><span class="circle">${icon('check')}</span></button>
      <button class="row-main" data-act="open" title="${esc(t.title)}">
        <span class="task-title"><span class="text">${esc(t.title)}</span>${t.starred ? icon('star','star') : ''}${waiting ? `<small>${tr('等待中', 'Waiting')}</small>` : ''}</span>
        ${compact ? '' : `<span class="meta">${due ? `<span class="date ${due.date < today && !done ? 'late' : ''}">${icon('clock')}<span data-date="${id}">${esc(due.date)}</span></span><i aria-hidden="true"></i>` : ''}<span title="${esc(folderText)}">${due ? '' : icon('folder')}<span>${esc(folderText)}</span></span></span>`}
      </button>
      ${done ? '' : `<button class="move${fixed ? ' pinned' : ''}" data-act="move" ${label(move)}>${fixed ? icon('pin') : icon(narrow ? 'dots' : 'grip', 'grip')}</button>`}
    </article>`;
  }
  function stack(i: number) {
    const items = groups[i];
    const firstDone = view.filter.done
      ? items.findIndex(item => item.status === 'done' || item.done_at !== null && item.done_at !== undefined)
      : -1;
    const collapsed = Math.max(collapsedLimit(i as Q), firstDone + 1);
    const limit = view.expanded.has(i) || selection === i ? items.length : collapsed;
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
      ${narrow ? '' : `<header>${head(i)}${groups[i].length || filtered ? `<button data-act="add" ${label(`${addLabel()} · ${names[i]}`)}>${icon('plus')}</button>` : ''}<button data-act="zoom" ${label(zoom)}>${icon(selection === null ? 'expand' : 'shrink')}</button></header>`}
      <div class="stack">${stack(i)}</div>
      ${narrow && groups[i].length ? `<button class="mobile-add" data-act="add">${icon('plus')}${addLabel()}</button>` : ''}
    </section>`;
  }
  root.className = `${narrow ? 'narrow' : 'wide'}${compact ? ' compact' : ''}`;
  root.innerHTML = `${symbols}
    <div class="controls">${narrow ? actions + tools : tools + actions}</div>
    ${filter.starOnly || (narrow && filter.folder) ? `<button class="chip" data-act="reset">${[filter.starOnly && tr('只看标星', 'Starred only'), narrow && filter.folder && esc(folder)].filter(Boolean).join(' · ')} ${icon('close')}</button>` : ''}
    ${view.inbox ? `<section class="tray" data-q="4"><header><strong>${names[4]}</strong><span class="hint">${narrow ? tr('点右侧图标分配', 'Use the right-hand control') : tr('拖到下方象限，或点右侧图标分配', 'Drag to a quadrant or use the right-hand control')}</span><button data-act="inbox" ${label(tr('收起', 'Collapse'))}>${icon('close')}</button></header><div class="stack">${stack(4)}</div></section>` : ''}
    ${narrow ? `<nav class="tiles${counts.slice(0,4).some(n => n >= 100) ? ' many' : ''}" aria-label="${tr('选择象限', 'Choose quadrant')}">${hints.map((_,i) => `<button class="tile" data-q="${i}" data-act="tile" aria-pressed="${active === i}">${head(i)}</button>`).join('')}</nav>` : ''}
    <div class="board${selection !== null ? ' single' : ''}">${hints.map((_,i) => panel(i)).join('')}</div>`;
  root.setAttribute('aria-busy', 'false');
  if (!compact) formatDates(root, data);
}
