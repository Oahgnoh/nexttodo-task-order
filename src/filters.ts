import { chooseFolder, chooseSort, optionsKey, readOptions } from './filter-options';
import { icon, symbols } from './icons';
import { localize, problem, tr } from './shared';
import { paths } from './store';
import { allFolders, doneLabel, filtersLabel, hasFilters, resetLabel, rootName, sortNames } from './view';
import './filters.css';

const root = document.querySelector<HTMLElement>('#filters')!;
const args = nt.context.args;
// A desktop dialog is also narrow. Show the extra rows only for a narrow board.
const narrow = !!args && typeof args === 'object' && !Array.isArray(args) && args.narrow === true;
const dialogId = args && typeof args === 'object' && !Array.isArray(args) && typeof args.dialogId === 'string' ? args.dialogId : '';
const draft = readOptions(args) ?? {range:'all', folder:'', sort:'due', starOnly:false, done:false, compact:false, grid:true};
let saved = {...draft};
let pending: Promise<void> | undefined;
let folderLabel = '';
let language = nt.context.language;
let requested = 0;
let closing = false;
document.body.insertAdjacentHTML('afterbegin', symbols);

const link = (key: string, symbol: string, label: string) => `<nt-row clickable chevron data-option="${key}">
  <span class="link-label">${icon(symbol)}${label}</span>
  <bdi slot="end"></bdi></nt-row>`;
const toggle = (key: string, label: string, note = '') => `<nt-row data-option="${key}">${label}${note ? `<span slot="sub">${note}</span>` : ''}
  <nt-switch slot="end" aria-label="${label}"></nt-switch></nt-row>`;

function draw() {
  const compact = toggle('compact',tr('紧凑排列','Compact rows'));
  root.innerHTML = `${narrow ? `<nt-card>
    ${toggle('grid',tr('展开四象限','Show all quadrants'),tr('在一屏内平铺四个象限，可分别滚动。','See all four lists at once. Scroll each separately.'))}
    ${compact}
  </nt-card>
  <nt-card>
    ${link('folder','folder',tr('文件夹','Folder'))}
    ${link('sort','sort',tr('排序','Sort'))}
  </nt-card>` : ''}
  <nt-card>
    ${toggle('starOnly',tr('只看标星','Starred only'))}
    ${toggle('done',doneLabel())}
    ${narrow ? '' : compact}
  </nt-card>
  <footer class="dialog-actions">
    <nt-button variant="text" data-option="reset">${resetLabel()}</nt-button>
  </footer>`;
  update();
}

// The host can dismiss the dialog without calling onBack or returning a result.
// Start immediately and coalesce changes while a device write is in progress.
async function save() {
  try {
    while (draft.grid !== saved.grid || draft.starOnly !== saved.starOnly || draft.done !== saved.done || draft.compact !== saved.compact ||
           draft.folder !== saved.folder || draft.sort !== saved.sort || draft.range !== saved.range) {
      const next = {...draft};
      await nt.device.storage.set(optionsKey, {...next, dialogId});
      saved = next;
    }
  } catch (error) {
    Object.assign(draft, saved);
    update();
    void refreshFolder();
    await nt.ui.toast(problem(error));
  }
}

function changed() {
  update();
  pending ??= save().finally(() => { pending = undefined; });
}

function listenBack() {
  nt.ui.onBack(() => { void closeDialog(); }, {title:filtersLabel()});
}

async function closeDialog() {
  if (closing) return;
  closing = true;
  try {
    await pending;
    await nt.ui.close({...draft});
  } catch (error) {
    closing = false;
    listenBack();
    await nt.ui.toast(problem(error));
  }
}

function update() {
  if (narrow) {
    const folder = root.querySelector<HTMLElement>('[data-option=folder] bdi')!;
    folder.title = folder.textContent = draft.folder ? folderLabel || '…' : allFolders();
    root.querySelector('[data-option=sort] bdi')!.textContent = sortNames()[draft.sort];
  }
  for (const key of ['grid','starOnly','done','compact'] as const) {
    root.querySelector(`[data-option=${key}] nt-switch`)?.toggleAttribute('checked', draft[key]);
  }
  root.querySelector('[data-option=reset]')!.toggleAttribute('disabled', !hasFilters(draft));
}

// Resolve names here rather than sending a potentially large folder tree in dialog args.
async function refreshFolder() {
  if (!narrow || !draft.folder) return;
  const id = ++requested;
  try {
    const data = await nt.data();
    if (id !== requested) return;
    folderLabel = draft.folder === 'root' ? rootName({data}) : paths(data).get(draft.folder) || '';
    if (!folderLabel) draft.folder = '';
    update();
  } catch (error) {
    if (id === requested) await nt.ui.toast(problem(error));
  }
}

async function activate(e: Event) {
  if (closing || root.inert || !(e.target instanceof Element)) return;
  if (e.type === 'click' && e.target.closest('nt-switch')) return;
  const row = e.target.closest<HTMLElement>('[data-option]');
  if (!row || row.hasAttribute('disabled')) return;
  const key = row.dataset.option;
  if (key === 'grid' || key === 'done' || key === 'compact' || key === 'starOnly') {
    draft[key] = e.type === 'change' ? e.target.hasAttribute('checked') : !draft[key];
    changed();
    return;
  }
  root.inert = true;
  try {
    if (key === 'folder') {
      const data = await nt.data();
      await chooseFolder(row, draft, data);
      ++requested;
      folderLabel = draft.folder === 'root' ? rootName({data}) : paths(data).get(draft.folder) || '';
    } else if (key === 'sort') await chooseSort(row, draft);
    else if (key === 'reset') {
      Object.assign(draft, {range:'all', folder:'', starOnly:false});
      folderLabel = '';
    }
    changed();
  } catch (error) { await nt.ui.toast(problem(error)); }
  root.inert = false;
}

root.addEventListener('click', activate);
root.addEventListener('change', activate);
listenBack();
nt.on('context', () => {
  localize();
  if (language !== nt.context.language) { language = nt.context.language; draw(); void refreshFolder(); }
});
nt.on('data', refreshFolder);
localize();
draw();
void refreshFolder();
