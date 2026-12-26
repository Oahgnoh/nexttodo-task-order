import { icon, quadrantIcons } from './icons';
import { group, localDay } from './model';
import { escape as esc, quadrantNames, tr } from './shared';
import { hasFilters, type Board, type View } from './view';

// Keep the dialog outside the board: opening it never changes the filters, zoom or list limits.
export function createFinished(openTask: (id: string) => void) {
  const dialog = document.querySelector<HTMLDialogElement>('#finished')!;
  let back: (() => void) | undefined;

  function close(fromHost = false) {
    if (!dialog.open) return;
    if (!fromHost) back?.();
    back = undefined;
    dialog.close();
    dialog.replaceChildren();
    document.querySelector<HTMLButtonElement>('.progress')?.focus({preventScroll:true});
  }

  function sync(board: Board, view: View, show = false) {
    if (!show && !dialog.open) return;
    const { data, pinned, rules } = board;
    const { finished, todayCount, allTotal, total, completed } = group(data, pinned, {...view.filter, ...rules}, localDay());
    const names = quadrantNames();
    const focused = dialog.querySelector<HTMLButtonElement>('button:focus')?.dataset.id;
    const scroll = dialog.querySelector('.finished-list')?.scrollTop ?? 0;
    const summary = allTotal ? `${tr('全部进度','Overall')} ${todayCount}/${allTotal}` : '';
    const scope = hasFilters(view.filter) ? `${tr('当前筛选','Filtered')} ${total ? `${completed}/${total}` : tr('无事项','No tasks')}` : '';
    const list = finished.map((items, q) => !items.length ? '' : `<section data-q="${q}">
      <h3>${icon(quadrantIcons[q])}${names[q]}<span>${items.length}</span></h3>
      ${items.map(t => `<button data-id="${esc(t.id)}">${icon('check')}<bdi>${esc(t.title)}</bdi></button>`).join('')}
    </section>`).join('');
    dialog.innerHTML = `<div class="finished-body"><header><div>
      <strong id="finished-title">${tr('今日已完成','Done today')} · ${todayCount}</strong>
      <small>${[summary, scope].filter(Boolean).join('　·　')}</small></div>
      <button class="close" aria-label="${tr('关闭','Close')}">${icon('close')}</button></header>
      <div class="finished-list">${list || `<p>${tr('今天还没有已完成的事项','No tasks completed today')}</p>`}</div></div>`;
    if (!dialog.open) {
      back = nt.ui.onBack(() => close(true));
      dialog.showModal();
    } else {
      dialog.querySelector('.finished-list')!.scrollTop = scroll;
      const row = focused && dialog.querySelector<HTMLButtonElement>(`[data-id="${CSS.escape(focused)}"]`);
      (row || dialog.querySelector<HTMLButtonElement>('.close'))?.focus({preventScroll:true});
    }
  }

  dialog.addEventListener('click', e => {
    if (!(e.target instanceof Element)) return;
    if (e.target === dialog || e.target.closest('.close')) return close();
    const id = e.target.closest<HTMLButtonElement>('button')?.dataset.id;
    if (id) openTask(id);
  });
  dialog.addEventListener('cancel', e => { e.preventDefault(); close(); });
  dialog.addEventListener('keydown', e => {
    if (e.key === 'Escape') { e.preventDefault(); close(); }
  });
  return { sync, close };
}
