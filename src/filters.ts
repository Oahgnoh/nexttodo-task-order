import { icon } from './icons';
import { tr } from './shared';
import { paths } from './store';
import { allFolders, doneLabel, filtersLabel, hasFilters, resetLabel, rootName, rulesLabel, sortNames, type Board, type View } from './view';

// The host's choose() only takes plain labels. Use native rows for the first
// level, keeping the host's checked dropdowns for folder and sort selection.
export function createFilters(view: View, choose: (at: HTMLElement, which: string) => void) {
  const dialog = document.querySelector<HTMLDialogElement>('#filters')!;
  let back: (() => void) | undefined;
  let layout = '';

  function close(fromHost = false) {
    if (!back) return;
    if (!fromHost) back();
    back = undefined;
    dialog.close();
    dialog.replaceChildren();
    document.querySelector<HTMLElement>('.tune')?.focus({preventScroll:true});
  }

  const link = (key: string, symbol: string, label: string) => `<nt-row clickable chevron data-option="${key}">
    <span class="link-label">${icon(symbol)}${label}</span>
    ${key === 'rules' ? '' : '<bdi slot="end"></bdi>'}</nt-row>`;
  const toggle = (key: string, label: string) => `<nt-row data-option="${key}">${label}
    <nt-switch slot="end" aria-label="${label}"></nt-switch></nt-row>`;

  function sync(board: Board) {
    if (!back) return;
    const next = `${nt.context.language}:${view.narrow}`;
    // Keep switches mounted while applying changes, including background refreshes.
    if (!dialog.firstChild || layout !== next) {
      layout = next;
      dialog.innerHTML = `<section>
        <header><strong id="filters-label">${filtersLabel()}</strong><nt-button variant="text" data-option="close">${tr('完成','Done')}</nt-button></header>
        <nt-card>
          ${view.narrow ? link('folder','folder',tr('文件夹','Folder')) + link('sort','sort',tr('排序','Sort')) : ''}
          ${link('rules','auto',rulesLabel())}
        </nt-card>
        <nt-card>
          ${toggle('starOnly',tr('只看标星','Starred only'))}
          ${toggle('done',doneLabel())}
          ${toggle('compact',tr('紧凑排列','Compact rows'))}
        </nt-card>
        <nt-button variant="text" data-option="reset">${resetLabel()}</nt-button>
      </section>`;
    }
    const f = view.filter;
    if (view.narrow) {
      const folder = dialog.querySelector<HTMLElement>('[data-option=folder] bdi')!;
      folder.title = folder.textContent = f.folder === 'root' ? rootName(board) : paths(board.data).get(f.folder) || allFolders();
      dialog.querySelector('[data-option=sort] bdi')!.textContent = sortNames()[f.sort];
    }
    for (const [key, on] of Object.entries({starOnly:f.starOnly, done:f.done, compact:view.compact})) {
      dialog.querySelector(`[data-option=${key}] nt-switch`)!.toggleAttribute('checked', on);
    }
    dialog.querySelector('[data-option=reset]')!.toggleAttribute('disabled', !hasFilters(f));
  }

  function open(board: Board) {
    if (back) return;
    back = nt.ui.onBack(() => close(true));
    sync(board);
    dialog.showModal();
  }

  function activate(e: Event) {
    if (!(e.target instanceof Element)) return;
    if (e.target === dialog) return close();
    // The native switch fires change followed by the bubbling click. A tap
    // elsewhere in its row should also toggle it, but only once.
    if (e.type === 'click' && e.target.closest('nt-switch')) return;
    const row = e.target.closest<HTMLElement>('[data-option]');
    if (!row || row.hasAttribute('disabled')) return;
    if (row.dataset.option === 'close') return close();
    choose(row, row.dataset.option!);
  }
  dialog.addEventListener('click', activate);
  dialog.addEventListener('change', activate);
  dialog.addEventListener('keydown', e => {
    if (e.key === 'Escape') { e.preventDefault(); close(); }
  });
  dialog.addEventListener('cancel', e => { e.preventDefault(); close(); });
  return {open, close, sync};
}
