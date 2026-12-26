import { group, localDay } from './model';
import { icon, quadrantIcons, symbols } from './icons';
import { escape as esc, localize, problem, quadrantNames, tr } from './shared';
import { hasFilters, type View } from './view';
import { readBoard } from './store';
import './finished.css';

const root = document.querySelector<HTMLElement>('#finished')!;
const defaultFilter: View['filter'] = {
  range: 'all', folder: '', sort: 'due', starOnly: false, done: false,
};
let filter = defaultFilter;
let loading = false;
let dirty = false;
let closing = false;
document.body.insertAdjacentHTML('afterbegin', symbols);

function readFilter(value: unknown): View['filter'] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return defaultFilter;
  const input = value as Record<string, unknown>;
  const range = input.range === 'today' || input.range === 'week' || input.range === 'none' ? input.range : 'all';
  const sort = input.sort === 'new' || input.sort === 'star' ? input.sort : 'due';
  return {
    range, sort,
    folder: typeof input.folder === 'string' ? input.folder : '',
    starOnly: input.starOnly === true,
    done: input.done === true,
  };
}

function paint(board: Awaited<ReturnType<typeof readBoard>>) {
  const focused = document.activeElement?.closest<HTMLElement>('[data-id]')?.dataset.id;
  const { finished, todayCount, allTotal, total, completed } = group(
    board.data, board.pinned, { ...filter, ...board.rules }, localDay(),
  );
  const names = quadrantNames();
  const summary = allTotal ? `${tr('全部进度', 'Overall')} ${todayCount}/${allTotal}` : '';
  const scope = hasFilters(filter)
    ? `${tr('当前筛选', 'Filtered')} ${total ? `${completed}/${total}` : tr('无事项', 'No tasks')}`
    : '';
  const list = finished.map((items, q) => !items.length ? '' : `<section class="finished-section" data-q="${q}">
      <h2>${icon(quadrantIcons[q])}<span>${names[q]}</span><small>${items.length}</small></h2>
      ${items.map(t => `<button class="finished-task" type="button" data-id="${esc(t.id)}">${icon('check')}<bdi>${esc(t.title)}</bdi></button>`).join('')}
    </section>`).join('');
  root.innerHTML = `<p class="finished-summary"><strong>${tr('今日已完成', 'Done today')} · ${todayCount}</strong>
    <small>${[summary, scope].filter(Boolean).join('　·　')}</small></p>
    <div class="finished-list">${list || `<p class="finished-empty">${tr('今天还没有已完成的事项', 'No tasks completed today')}</p>`}</div>`;
  if (focused) root.querySelector<HTMLElement>(`[data-id="${CSS.escape(focused)}"]`)?.focus({preventScroll:true});
}

async function refresh() {
  dirty = true;
  if (loading) return;
  loading = true;
  try {
    while (dirty) {
      dirty = false;
      try {
        const board = await readBoard(nt);
        if (!dirty) paint(board);
      } catch (error) {
        if (!dirty) root.innerHTML = `<p role="alert">${problem(error)}</p><button data-retry>${tr('重新加载', 'Retry')}</button>`;
      }
    }
  } finally { loading = false; }
}

root.addEventListener('click', async e => {
  if (!(e.target instanceof Element)) return;
  if (e.target.closest('[data-retry]')) return refresh();
  const id = e.target.closest<HTMLButtonElement>('.finished-task')?.dataset.id;
  if (!id || closing) return;
  closing = true;
  try {
    await nt.ui.close({ id });
  } catch (error) {
    closing = false;
    await nt.ui.toast(tr('无法打开事项，请重试', 'Could not open the task. Try again.'));
  }
});
nt.on('data', () => void refresh());
nt.on('context', () => {
  localize();
  filter = readFilter((nt.context.args as Record<string, unknown> | undefined)?.filter);
  void refresh();
});

localize();
filter = readFilter((nt.context.args as Record<string, unknown> | undefined)?.filter);
void refresh();
