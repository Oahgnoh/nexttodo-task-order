import { placementGrid } from './choices';
import { symbols } from './icons';
import { group, localDay, type Q } from './model';
import { escape as esc, localize, navigateChoices, problem, tr } from './shared';
import { keyFor, readRules, ruleKey } from './store';
import './picker.css';

const root = document.querySelector<HTMLElement>('#assign')!;
const args = nt.context.args;
const id = args && typeof args === 'object' && !Array.isArray(args) && typeof args.id === 'string' ? args.id : '';
let revision = 0;
let closing = false;
let selected = -1;
document.body.insertAdjacentHTML('afterbegin', symbols);

// The board owns writes and undo. Closing without a choice must never clear a pin.
async function close(q?: number) {
  if (closing) return;
  closing = true;
  try {
    await nt.ui.close(q === undefined || q === selected ? null : {id, q, from:selected});
  } catch (error) {
    closing = false;
    if (!root.querySelector('.quadrant-card')) failure(error);
    else await nt.ui.toast(problem(error));
  }
}

function failure(error: unknown) {
  root.innerHTML = `<p role="alert">${problem(error)}</p><nt-button data-retry variant="tonal">${tr('重新加载','Retry')}</nt-button>`;
}

async function refresh() {
  if (closing) return;
  if (!id) return close();
  const request = ++revision;
  root.setAttribute('aria-busy', 'true');
  try {
    const [data, pin, rules] = await Promise.all([nt.data(), nt.storage.get(keyFor(id)), nt.storage.get(ruleKey)]);
    if (request !== revision || closing) return;
    // Reuse the board's visibility and automatic placement rules, without reading any other pins.
    const {groups} = group({...data, tasks:data.tasks.filter(t => t.id === id)}, new Map(), {
      ...readRules(rules), range:'all', folder:'', sort:'due', starOnly:false, done:false,
    }, localDay());
    const automatic = groups.findIndex(items => items.length > 0);
    if (automatic < 0) {
      root.replaceChildren();
      return close();
    }
    selected = typeof pin === 'number' && Number.isInteger(pin) && pin >= 0 && pin <= 4 ? pin : -1;
    const task = groups[automatic][0];
    const focused = root.querySelector<HTMLButtonElement>('button:focus')?.dataset.q;
    root.innerHTML = `<h2 id="assign-task" dir="auto" title="${esc(task.title)}">${esc(task.title)}</h2>${placementGrid(selected, automatic as Q)}`;
    const target = root.querySelector<HTMLButtonElement>(`button[data-q="${focused ?? selected}"]`);
    target?.focus({preventScroll:true});
  } catch (error) {
    if (request === revision) failure(error);
  } finally {
    if (request === revision) root.removeAttribute('aria-busy');
  }
}

root.addEventListener('click', e => {
  if (!(e.target instanceof Element) || closing) return;
  if (e.target.closest('[data-retry]')) return void refresh();
  const card = e.target.closest<HTMLButtonElement>('.quadrant-card');
  if (card && !root.hasAttribute('aria-busy')) void close(Number(card.dataset.q));
});
root.addEventListener('keydown', e => {
  if (e.target instanceof HTMLButtonElement) navigateChoices(e,e.target,2,false);
});
nt.on('data', () => void refresh());
nt.on('context', () => { localize(); void refresh(); });
localize();
void refresh();
