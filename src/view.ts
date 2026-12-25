import { collapsedLimit, folderCounts, group, listItems, localDay, type Criteria, type Item, type Q } from './model';
import { escape as esc, quadrantNames, tr } from './shared';
import { paths, type readBoard } from './store';
import { drawArt } from './art';
import { isLight } from './theme';
import symbols from './symbols.svg?raw';
import logo from '../icon.svg?raw';

export type Board = Awaited<ReturnType<typeof readBoard>>;
export type View = {
  filter: Omit<Criteria, 'days' | 'undatedInbox'>;
  mode: 'matrix' | 'list' | 'inbox'; focus: Q | null; compact: boolean; narrow: boolean;
  expanded: Set<number>; folded: Set<Q>;
};
export const sortNames = () => ({due: tr('按截止时间', 'Due date'), new: tr('按添加时间', 'Newest first'), star: tr('标星优先', 'Starred first')});
export const allFolders = () => tr('全部文件夹', 'All folders');
export const rootName = (b: Board) => b.data.prefs?.root_name || tr('根目录', 'Root');
export const rulesLabel = () => tr('分类规则', 'Classification rules');
export const resetLabel = () => tr('清除筛选', 'Clear filters');
export const doneLabel = () => tr('显示今日已完成', 'Show tasks finished today');
export const addLabel = () => tr('添加事项', 'Add task');
export const searchLabel = () => tr('搜索事项', 'Search tasks');
const icon = (id: string, cls = '') => `<svg class="io ${cls}" aria-hidden="true"><use href="#${id}"/></svg>`;
const glyphs = ['bolt', 'target', 'plane', 'pause'];
const label = (text: string) => `aria-label="${esc(text)}" title="${esc(text)}"`;
const dateCache = new Map<string, Promise<string>>();
export function clearDueCache() { dateCache.clear(); }
function formatDates(root: HTMLElement, data: Board['data']) {
  const tasks = new Map(data.tasks.map(t => [t.id, t]));
  for (const node of root.querySelectorAll<HTMLElement>('[data-date]')) {
    const due = tasks.get(node.dataset.date!)?.due;
    if (!due) continue;
    const key = JSON.stringify([due.date, due.time, due.from]);
    if (!dateCache.has(key)) {
      if (dateCache.size > 500) dateCache.clear();
      dateCache.set(key, nt.format.due(due).catch(() => `${due.date} ${due.time || ''}`));
    }
    void dateCache.get(key)!.then(text => { if (node.isConnected) node.textContent = node.title = text; });
  }
}

function controls(board: Board, view: View, folders: Map<string,string>, counts: number[], completed: number, total: number) {
  const { filter: f, mode, narrow } = view;
  const locale = tr('zh-CN', 'en');
  const now = new Date();
  const labels = {matrix:tr('四象限', 'Matrix'), list:tr('列表', 'List'), inbox:tr('待分配', 'Inbox')};
  const tab = (key: View['mode'], symbol: string) => `<button class="nav-link ${key === 'inbox' ? 'tray-btn' : ''}" data-act="${key}" aria-pressed="${mode === key}" ${label(labels[key])}>${icon(symbol)}<span>${labels[key]}</span>${key === 'inbox' ? `<b>${counts[4]}</b>` : ''}</button>`;
  const nav = `<nav class="navigation">${tab('matrix','grid')}${tab('list','list')}${tab('inbox','inbox')}</nav>`;
  const search = `<button class="search" data-act="search" ${label(searchLabel())}>${icon('search')}<span>${searchLabel()}</span><kbd>/</kbd></button>`;
  const brand = `<button class="identity" data-act="home" ${label(labels.matrix)}>${logo}<strong>${tr('事序','Task Order')}</strong>${narrow ? '' : '<small>PULSE</small>'}</button>`;
  const pct = total ? Math.round(100 * completed / total) : 0;
  const progress = `<button class="progress" data-act="done" aria-pressed="${f.done}" ${label(`${doneLabel()} · ${completed}/${total}`)} style="--pct:${pct}%">
    <span>${tr('今日完成','Done today')}</span><b>${pct}%</b><i></i><strong>${completed}/${total}</strong>${icon('expand')}</button>`;
  let rail = nav;
  if (!narrow) {
    const numbers = folderCounts(board.data, folders);
    const links = [...folders].map(([id,name],i) => `<button data-act="collection" data-folder="${esc(id)}" aria-pressed="${f.folder === id}" ${label(name)} style="--folder:var(--q${i % 4})">${icon('folder')}<span>${esc(name)}</span><b>${numbers.get(id) || 0}</b></button>`);
    rail = `<aside class="rail">${brand}${search}<div class="rail-label">${tr('工作区','Workspace')}</div>${nav}
      <div class="folders"><button class="rail-label" data-act="folder">${tr('文件夹','Folders')}${icon('down')}</button>${links.join('')}</div>${progress}</aside>`;
  }
  const ranges = {all:tr('全部','All'), today:tr('今天','Today'), week:tr('近 7 天','7 days'), none:tr('无日期','No date')};
  const themeLabel = isLight() ? tr('切换深色','Use dark mode') : tr('切换浅色','Use light mode');
  const top = `<div class="controls">
    <div class="top">${narrow ? brand + search : `<h1>${labels[mode]}</h1><span class="today">${now.toLocaleDateString(locale,{month:'short',day:'numeric'})}　${now.toLocaleDateString(locale,{weekday:'long'})}</span>`}
      <button data-act="theme" ${label(themeLabel)}>${icon(isLight() ? 'moon' : 'sun')}</button>
      <button class="primary" data-act="add">${icon('plus')}${addLabel()}</button>
    </div>
    ${narrow ? `<div class="summary"><h1>${labels[mode]}</h1>${progress}</div>` : ''}
    <div class="toolbar"><nav class="ranges" aria-label="${tr('截止日期','Due date')}">${Object.entries(ranges).map(([key,text]) => `<button data-act="range" data-range="${key}" aria-pressed="${f.range === key}">${text}</button>`).join('')}</nav>
      <button class="tune" data-act="options" ${label(tr('筛选和设置','Filters and settings'))} aria-pressed="${!!f.folder || f.starOnly || f.done || view.compact}">${icon('tune')}<span>${tr('筛选','Filter')}</span></button>
      <button data-act="sort" aria-pressed="${f.sort !== 'due'}" ${label(`${tr('排序','Sort')} · ${sortNames()[f.sort]}`)}>${icon('sort')}<span>${tr('排序','Sort')}</span></button>
    </div>
  </div>`;
  const chips = [f.folder === 'root' ? rootName(board) : folders.get(f.folder), f.starOnly && tr('只看标星','Starred only'), f.done && tr('含今日已完成','Including done today')].filter(Boolean);
  const chip = chips.length ? `<button class="chip" data-act="reset" ${label(resetLabel())}><span>${esc(chips.join(' · '))}</span>${icon('close')}</button>` : '';
  return {rail, top:top + chip};
}

export function paint(root: HTMLElement, board: Board, view: View) {
  const { data, pinned, rules } = board;
  const { filter, focus, narrow, compact, mode } = view;
  const today = localDay();
  const { groups, counts, total, completed } = group(data, pinned, { ...filter, ...rules }, today);
  const names = quadrantNames();
  const hints = [tr('重要且紧急','Important · Urgent'), tr('重要不紧急','Important only'), tr('紧急不重要','Urgent only'), tr('不重要不紧急','Neither')];
  const folders = paths(data);
  const rootTitle = rootName(board);
  const filtered = !!(filter.folder || filter.starOnly || filter.range !== 'all');
  const {rail, top} = controls(board, view, folders, counts, completed, total);
  const quick = (q: Q | null) => `<button class="quick" data-act="add" ${label(q === null ? addLabel() : `${addLabel()} · ${names[q]}`)}>${icon('plus')}${addLabel()}</button>`;
  function row(t: Item, q: number) {
    const done = t.status === 'done';
    const waiting = t.status === 'waiting';
    const due = t.due;
    const id = esc(t.id);
    const folderText = t.folder_id ? folders.get(t.folder_id) || tr('其他文件夹', 'Other folder') : rootTitle;
    const fixed = pinned.has(t.id);
    const move = fixed ? tr('已手动指定 · 调整象限','Pinned · Change quadrant') : tr('调整象限','Change quadrant');
    const late = due && due.date < today && !done;
    const details = !compact && (mode !== 'matrix' || focus !== null);
    const star = t.starred ? tr('取消标星','Unstar') : tr('标为重要','Star');
    return `<article class="row${done ? ' done' : ''}${waiting ? ' waiting' : ''}" data-id="${id}" draggable="${!narrow && !done}">
      <button class="complete" data-act="complete" ${label(`${done ? tr('恢复待办','Reopen') : tr('完成','Complete')}: ${t.title}`)}><span class="circle">${icon('check')}</span></button>
      <button class="row-main" data-act="open" ${label(`${t.title} · ${folderText}`)}><span class="text">${esc(t.title)}</span>${waiting ? `<small>${tr('等待中','Waiting')}</small>` : ''}</button>
      <button class="star" data-act="star" aria-pressed="${!!t.starred}" ${label(`${star} · ${t.title}`)}>${icon('star')}</button>
      ${compact ? '' : `<span class="meta">${details ? `<span class="folder" title="${esc(folderText)}">${icon('folder')}<span>${esc(folderText)}</span></span>` : ''}
        ${mode === 'list' ? `<span class="tag" data-color="${q}">${names[q]}</span>` : ''}
        ${due ? `<span class="date ${late ? 'late' : ''}">${icon(late ? 'clock':'calendar')}<span data-date="${id}">${esc(due.date)}</span></span>` : ''}</span>`}
      ${done ? '' : `<button class="move${fixed ? ' pinned' : ''}" data-act="move" ${label(move)}>${icon(fixed ? 'pin' : 'dots')}</button>`}
    </article>`;
  }
  function stack(q: Q) {
    const items = groups[q];
    const firstDone = filter.done ? items.findIndex(t => t.status === 'done' || t.done_at != null) : -1;
    const limit = view.expanded.has(q) || focus === q || mode === 'inbox' ? items.length : Math.max(collapsedLimit(q),firstDone + 1);
    return items.slice(0,limit).map(t => row(t,q)).join('') + (items.length > limit ? `<button class="more" data-act="more">${tr(`展开其余 ${items.length-limit} 项`,`Show ${items.length-limit} more`)}${icon('down')}</button>` : '');
  }
  function body(content: string, q: Q | null) {
    if (!content && !filtered) return `<button class="empty" data-act="add">${icon('plus')}${addLabel()}</button>`;
    const empty = `<button class="empty" data-act="reset">${tr('没有匹配的事项 · 清除筛选','No matches · Clear filters')}</button>`;
    return `<div class="stack">${content || empty}</div>${quick(q)}`;
  }
  function panel(q: Q) {
    if (focus !== null && focus !== q) return '';
    const zoom = focus === null ? tr('单独查看','Focus quadrant') : tr('返回四象限','All quadrants');
    const folded = focus === null && view.folded.has(q);
    return `<section class="panel${folded?' folded':''}" data-q="${q}" data-color="${q}" aria-label="${names[q]}">
      <header><canvas class="sculpture" aria-hidden="true"></canvas>
        <button class="band" data-act="${focus === null ? 'fold':'zoom'}" aria-expanded="${!folded}"><span class="glyph">${icon(glyphs[q])}</span>
        <span class="copy"><span class="heading"><span class="title">${names[q]}</span><b>${counts[q]}</b></span><span class="hint">${hints[q]}</span></span></button>
        <button class="expand" data-act="zoom" ${label(zoom)}>${icon(focus === null ? 'expand':'shrink')}</button>
      </header>${folded ? '' : body(stack(q),q)}</section>`;
  }
  function content() {
    if (mode === 'matrix') return `<div class="board${focus === null ? '' : ' single'}">${([0,1,2,3] as Q[]).map(panel).join('')}</div>`;
    if (mode === 'inbox') return `<section class="tray sheet" data-q="4">${body(stack(4),4)}</section>`;
    const quadrants = new Map<Item, number>();
    groups.forEach((items,q) => items.forEach(t => quadrants.set(t,q)));
    const list = listItems(data,groups,filter.sort).map(t => row(t,quadrants.get(t)!)).join('');
    return `<section class="sheet">${body(list,null)}</section>`;
  }
  const scroll = root.querySelector('.folders')?.scrollTop || 0;
  root.className = `${narrow ? 'narrow' : 'wide'}${compact ? ' compact' : ''}`;
  root.innerHTML = `${symbols}${rail}<div class="workspace">${top}${content()}</div>`;
  if (scroll) root.querySelector('.folders')?.scrollTo(0,scroll);
  root.querySelectorAll<HTMLCanvasElement>('.sculpture').forEach(canvas => drawArt(canvas, Number(canvas.closest<HTMLElement>('.panel')!.dataset.q)));
  root.setAttribute('aria-busy','false');
  if (!compact) formatDates(root, data);
}
