import { group, listItems, localDay } from './model';
import { escape as esc, problem, quadrantNames, tr } from './shared';
import { paths } from './store';
import { rootName, searchLabel, type Board } from './view';

const panel = document.querySelector<HTMLDialogElement>('#search-panel')!;
const input = panel.querySelector<HTMLInputElement>('#query')!;
const matches = panel.querySelector<HTMLElement>('#matches')!;
const close = panel.querySelector<HTMLButtonElement>('#close-search')!;
let release: (() => void) | undefined;
let rows: {id:string; title:string; folder:string; q:number; text:string}[] = [];
let limit = 50;

function results() {
  const text = input.value.trim().toLocaleLowerCase();
  const items = rows.filter(row => row.text.includes(text));
  const names = quadrantNames();
  matches.innerHTML = items.slice(0,limit).map(t => `<button data-id="${esc(t.id)}">
    <span class="text">${esc(t.title)}<small>${esc(t.folder)}</small></span><span class="tag" data-color="${t.q}">${names[t.q]}</span>
    </button>`).join('') || `<p>${tr('没有匹配的事项','No matching tasks')}</p>`;
  if (items.length > limit) matches.insertAdjacentHTML('beforeend',`<button data-more>${tr('显示更多','Show more')}</button>`);
}

function update(board: Board) {
  panel.querySelector('label')!.textContent = searchLabel();
  input.placeholder = tr('标题、文件夹或象限','Title, folder or quadrant');
  close.setAttribute('aria-label',tr('关闭','Close'));
  const names = quadrantNames(), folders = paths(board.data);
  // Search across the workspace, but never reveal tasks excluded by the host or hidden folders.
  const { groups } = group(board.data,board.pinned,{...board.rules,folder:'',sort:'due',done:true,range:'all',starOnly:false},localDay());
  const placement = new Map<string,number>();
  groups.forEach((items,q) => items.forEach(t => placement.set(t.id,q)));
  rows = listItems(board.data,groups,'due').map(t => {
    const q = placement.get(t.id)!;
    const folder = t.folder_id ? folders.get(t.folder_id) || tr('其他文件夹','Other folder') : rootName(board);
    return {id:t.id,title:t.title,folder,q,text:`${t.title} ${folder} ${names[q]}`.toLocaleLowerCase()};
  });
  results();
}
function hide() {
  release?.(); release = undefined; rows = []; matches.replaceChildren(); input.value = '';
  if (panel.open) panel.close();
}
async function open(id: string) {
  hide();
  try { await nt.ui.open(id); } catch (error) { await nt.ui.toast(problem(error)); }
}
input.addEventListener('input', () => { limit = 50; results(); matches.scrollTop = 0; });
input.addEventListener('keydown', e => {
  if (e.key === 'Enter' && !e.isComposing) matches.querySelector<HTMLButtonElement>('[data-id]')?.click();
});
matches.addEventListener('click', e => {
  const b = (e.target as Element).closest('button');
  if (b?.dataset.id) void open(b.dataset.id);
  else if (b?.hasAttribute('data-more')) { limit += 50; results(); }
});
panel.addEventListener('click', e => { if (e.target === panel || e.target === close) hide(); });
panel.addEventListener('cancel', hide);
export const search = {
  get open() { return panel.open; }, update, close:hide,
  show(board: Board) {
    if (panel.open) return;
    limit = 50; update(board); panel.showModal(); input.focus();
    release = nt.ui.onBack(() => { release = undefined; hide(); }, {title:searchLabel()});
  },
};
