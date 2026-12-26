import { chooseFolder, chooseSort, readOptions } from './filter-options';
import { icon, symbols } from './icons';
import { localize, problem, tr } from './shared';
import { paths } from './store';
import { allFolders, doneLabel, hasFilters, resetLabel, rootName, rulesLabel, sortNames } from './view';
import './filters.css';

const root = document.querySelector<HTMLElement>('#filters')!;
const args = nt.context.args;
// A desktop dialog is also narrow. Show the extra rows only for a narrow board.
const narrow = !!args && typeof args === 'object' && !Array.isArray(args) && args.narrow === true;
const draft = readOptions(args) ?? {range:'all', folder:'', sort:'due', starOnly:false, done:false, compact:false};
let folderLabel = '';
let language = nt.context.language;
let requested = 0;
document.body.insertAdjacentHTML('afterbegin', symbols);

const link = (key: string, symbol: string, label: string) => `<nt-row clickable chevron data-option="${key}">
  <span class="link-label">${icon(symbol)}${label}</span>
  ${key === 'rules' ? '' : '<bdi slot="end"></bdi>'}</nt-row>`;
const toggle = (key: string, label: string) => `<nt-row data-option="${key}">${label}
  <nt-switch slot="end" aria-label="${label}"></nt-switch></nt-row>`;

function draw() {
  root.innerHTML = `<nt-card>
    ${narrow ? link('folder','folder',tr('文件夹','Folder')) + link('sort','sort',tr('排序','Sort')) : ''}
    ${link('rules','auto',rulesLabel())}
  </nt-card>
  <nt-card>
    ${toggle('starOnly',tr('只看标星','Starred only'))}
    ${toggle('done',doneLabel())}
    ${toggle('compact',tr('紧凑排列','Compact rows'))}
  </nt-card>
  <footer class="dialog-actions">
    <nt-button variant="text" data-option="reset">${resetLabel()}</nt-button>
    <nt-button data-option="close">${tr('完成','Done')}</nt-button>
  </footer>`;
  update();
}

function update() {
  if (narrow) {
    const folder = root.querySelector<HTMLElement>('[data-option=folder] bdi')!;
    folder.title = folder.textContent = draft.folder ? folderLabel || '…' : allFolders();
    root.querySelector('[data-option=sort] bdi')!.textContent = sortNames()[draft.sort];
  }
  for (const key of ['starOnly','done','compact'] as const) {
    root.querySelector(`[data-option=${key}] nt-switch`)!.toggleAttribute('checked', draft[key]);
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
  if (root.inert || !(e.target instanceof Element)) return;
  if (e.type === 'click' && e.target.closest('nt-switch')) return;
  const row = e.target.closest<HTMLElement>('[data-option]');
  if (!row || row.hasAttribute('disabled')) return;
  const key = row.dataset.option;
  if (key === 'done' || key === 'compact' || key === 'starOnly') {
    draft[key] = !draft[key];
    update();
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
    else {
      const result = key === 'reset' ? {...draft, range:'all', folder:'', starOnly:false} : {...draft, rules:key === 'rules'};
      await nt.ui.close(result);
      return;
    }
  } catch (error) { await nt.ui.toast(problem(error)); }
  root.inert = false;
  update();
}

root.addEventListener('click', activate);
root.addEventListener('change', activate);
nt.on('context', () => {
  localize();
  if (language !== nt.context.language) { language = nt.context.language; draw(); void refreshFolder(); }
});
nt.on('data', refreshFolder);
localize();
draw();
void refreshFolder();
