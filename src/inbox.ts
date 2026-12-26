import { placementGrid } from './choices';
import { assign, localDay, type Item } from './model';
import { escape as esc, navigateChoices, tr } from './shared';
import type { Board } from './view';

// The host allows only one dialog. The picker is a back level inside the inbox,
// not a second dialog or overlay. Return the same result as the standalone picker.
export function pickInInbox(app: HTMLElement, board: Board, task: Item) {
  const picker = document.querySelector<HTMLElement>('#assign')!;
  const from = board.pinned.get(task.id) ?? -1;
  const auto = assign(task, localDay(), board.rules.days, board.rules.undatedInbox);
  return new Promise<{id:string; q:number; from:number} | null>(resolve => {
    const back = nt.ui.onBack(() => finish(), {title:tr('分配象限','Assign quadrant')});
    function finish(q?: number) {
      back();
      picker.hidden = true;
      picker.onclick = picker.onkeydown = null;
      picker.replaceChildren();
      app.hidden = false;
      resolve(q === undefined || q === from ? null : {id:task.id, q, from});
    }
    picker.innerHTML = `<h2 id="assign-task" dir="auto">${esc(task.title)}</h2>${placementGrid(from,auto)}
      <nt-button variant="text" data-cancel>${tr('返回待分配','Back to Inbox')}</nt-button>`;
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
    picker.querySelector<HTMLButtonElement>('[aria-current=true]')?.focus({preventScroll:true});
  });
}
