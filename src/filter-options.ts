import { paths } from './store';
import { allFolders, rootName, sortNames, type Board, type View } from './view';

type Filter = View['filter'];
export const optionsKey = 'board-filters';

export function readOptions(raw: unknown): (Filter & {compact:boolean}) | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return;
  const {range, folder, sort, starOnly, done, compact} = raw as Record<string, unknown>;
  if (range !== 'all' && range !== 'today' && range !== 'week' && range !== 'none') return;
  if (sort !== 'due' && sort !== 'new' && sort !== 'star') return;
  if (typeof folder !== 'string' || typeof starOnly !== 'boolean' || typeof done !== 'boolean' || typeof compact !== 'boolean') return;
  return {range, folder, sort, starOnly, done, compact};
}

export async function chooseFolder(at: HTMLElement, filter: Filter, data: Board['data']) {
  const folders = paths(data);
  const choices = [{value:'all', label:allFolders()}, {value:'root', label:rootName({data})},
    ...Array.from(folders, ([value, label]) => ({value, label}))];
  const value = await nt.ui.choose(choices, {at, value:filter.folder || 'all'});
  if (value !== null) filter.folder = value === 'all' ? '' : value;
}

export async function chooseSort(at: HTMLElement, filter: Filter) {
  const choices = Object.entries(sortNames()).map(([value, label]) => ({value, label}));
  const value = await nt.ui.choose(choices, {at, value:filter.sort});
  if (value === 'new' || value === 'star' || value === 'due') filter.sort = value;
}
