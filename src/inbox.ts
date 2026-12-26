import { placementGrid } from './choices';
import { group, localDay, type Q } from './model';
import { escape as esc, navigateChoices, tr } from './shared';
import type { Board } from './view';

// An item can leave the Inbox without leaving the user's visible task scope.
export function inboxTask(board: Board, id: string) {
  const {groups} = group({...board.data, tasks:board.data.tasks.filter(t => t.id === id)}, new Map(), {
    ...board.rules, range:'all', folder:'', sort:'due', starOnly:false, done:false,
  }, localDay());
  const auto = groups.findIndex(items => items.length);
  if (auto >= 0) return {task:groups[auto][0], auto:auto as Q};
}

// The host allows only one dialog. The picker is a back level inside the Inbox.
export function pickInInbox(app: HTMLElement, board: Board, id: string) {
  const picker = document.querySelector<HTMLElement>('#assign')!;
  let from = -1, previous = '';
  type Choice = {id:string; q:number; from:number} | null;
  let resolve!: (choice: Choice) => void;
  const result = new Promise<Choice>(done => { resolve = done; });
  const back = nt.ui.onBack(() => finish(), {title:tr('分配象限','Assign quadrant')});
  function finish(q?: number) {
    if (picker.hidden) return;
    back();
    picker.hidden = true;
    picker.onclick = picker.onkeydown = null;
    picker.replaceChildren();
    app.hidden = false;
    resolve(q === undefined || q === from ? null : {id, q, from});
  }
  // Consume the same reconciled snapshot as the list, never a second host read.
  function update(snapshot?: Board) {
    if (picker.hidden) return;
    const current = snapshot && inboxTask(snapshot, id);
    if (!snapshot || !current) return finish();
    from = snapshot.pinned.get(id) ?? -1;
    const key = JSON.stringify([current.task.title, current.auto, from, nt.context.language]);
    if (key === previous) return;
    previous = key;
    const focus = picker.querySelector<HTMLButtonElement>('button:focus')?.dataset.q;
    const cancel = document.activeElement?.matches('[data-cancel]');
    picker.innerHTML = `<h2 id="assign-task" dir="auto">${esc(current.task.title)}</h2>${placementGrid(from,current.auto)}
      <nt-button variant="text" data-cancel>${tr('返回待分配','Back to Inbox')}</nt-button>`;
    picker.querySelector<HTMLElement>(cancel ? '[data-cancel]' : `button[data-q="${focus ?? from}"]`)?.focus({preventScroll:true});
  }
  picker.onclick = e => {
    if (!(e.target instanceof Element)) return;
    if (e.target.closest('[data-cancel]')) return finish();
    const card = e.target.closest<HTMLElement>('.quadrant-card');
    if (card) finish(Number(card.dataset.q));
  };
  picker.onkeydown = e => {
    if (e.key === 'Escape') { e.preventDefault(); finish(); }
    else if (e.target instanceof HTMLButtonElement) navigateChoices(e,e.target,2,false);
  };
  app.hidden = true;
  picker.hidden = false;
  update(board);
  return {result, update};
}
