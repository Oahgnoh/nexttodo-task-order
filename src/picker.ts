import { placementGrid } from './choices';
import { icon } from './icons';
import { assign, isDone, localDay, type Q } from './model';
import { escape as esc, navigateChoices, quadrantNames, tr } from './shared';
import type { Board } from './view';

export function createPicker(onPick: (id: string, q: Q | undefined) => void) {
  const dialog = document.querySelector<HTMLDialogElement>('#assign')!;
  let current: { id: string; html: string; back: () => void } | undefined;
  const trigger = (id: string) => document.querySelector<HTMLButtonElement>(`.row[data-id="${CSS.escape(id)}"] .move`);

  function close(fromHost = false) {
    if (!current) return;
    const { id, back } = current;
    current = undefined;
    if (!fromHost) back();
    dialog.close();
    dialog.replaceChildren();
    trigger(id)?.focus({preventScroll:true});
  }

  // A refresh replaces the board, not the open sheet. Drop hidden or completed tasks.
  function sync(board?: Board, id = current?.id) {
    if (!id) return;
    const task = board?.data.tasks.find(t => t.id === id);
    if (!board || !task || isDone(task) || !trigger(id)) return close();
    const { days, undatedInbox } = board.rules;
    const auto = assign(task, localDay(), days, undatedInbox);
    const pinned = board.pinned.get(id);
    const position = pinned ?? auto;
    const label = position === 4 ? tr('分配象限', 'Assign quadrant') : tr('调整象限', 'Change quadrant');
    const mode = pinned === undefined ? tr('当前：自动分类', 'Current: Automatic') : tr('当前：已固定', 'Current: Pinned');
    const html = `<section>
      <header><div><span id="assign-label">${label}</span><strong id="assign-task" dir="auto">${esc(task.title)}</strong>
        <span id="assign-current">${mode} · <b data-q="${position}">${quadrantNames()[position]}</b></span></div>
         <button class="close" aria-label="${tr('取消', 'Cancel')}">${icon('close')}</button></header>
       ${placementGrid(pinned ?? -1, auto)}
     </section>`;
    if (current?.html === html) return;
    const previousSection = dialog.querySelector<HTMLElement>('section');
    const scroll = previousSection?.scrollTop ?? 0;
    const focus = dialog.querySelector<HTMLButtonElement>('button:focus')?.dataset.q;
    dialog.innerHTML = html;
    const section = dialog.querySelector<HTMLElement>('section')!;
    if (!current) {
      current = { id, html, back: nt.ui.onBack(() => close(true)) };
      dialog.showModal();
      // Autofocus on the selected destination is useful on a normal sheet, but on a
      // very short viewport it would scroll the heading and close button away.
      const selected = dialog.querySelector<HTMLButtonElement>('.quadrant-card[aria-current="true"]');
      const short = section.scrollHeight > section.clientHeight && innerHeight < 520;
      const first = short ? dialog.querySelector<HTMLButtonElement>('.close') : selected;
      section.scrollTop = short ? 0 : Math.min(scroll, Math.max(0, section.scrollHeight - section.clientHeight));
      first?.focus({preventScroll:true});
    } else {
      current.html = html;
      section.scrollTop = Math.min(scroll, Math.max(0, section.scrollHeight - section.clientHeight));
      const next = dialog.querySelector<HTMLButtonElement>(focus ? `button[data-q="${focus}"]` : '.close');
      next?.focus({preventScroll:true});
      next?.scrollIntoView({block:'nearest'});
    }
  }

  dialog.addEventListener('click', e => {
    if (!current || !(e.target instanceof Element)) return;
    if (e.target === dialog || e.target.closest('.close')) return close();
    const card = e.target.closest<HTMLButtonElement>('.quadrant-card');
    if (!card) return;
    const { id } = current;
    const q = Number(card.dataset.q);
    close();
    if (card.getAttribute('aria-current') !== 'true') onPick(id, q === -1 ? undefined : q as Q);
  });
  dialog.addEventListener('cancel', e => { e.preventDefault(); close(); });
  dialog.addEventListener('keydown', e => {
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.target instanceof HTMLButtonElement && e.target.matches('.quadrant-card')) navigateChoices(e,e.target,2,false);
  });
  return { sync, close };
}
