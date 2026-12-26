import { icon, quadrantIcons } from './icons';
import type { Q } from './model';
import { quadrantHints, quadrantNames, tr } from './shared';

// The add form selects a radio option; the move sheet commits a destination immediately.
export function placementGrid(selected: number, automatic?: Q) {
  const moving = automatic !== undefined;
  const names = quadrantNames();
  const autoName = moving && selected !== -1 ? tr('恢复自动分类', 'Restore automatic') : tr('自动分类', 'Automatic');
  const hints = [...quadrantHints(), tr('固定在待分配', 'Pin to Inbox')];
  if (moving && selected !== -1) hints[selected] = tr('已固定', 'Pinned');
  // When automatic is checked, choosing the same destination still creates a pin.
  if (moving && selected === -1) hints[automatic] = tr('选择后固定在此', 'Pin here');
  const card = (q: Q | -1) => {
    const active = selected === q;
    const auto = q === -1;
    const name = auto ? autoName : names[q];
    const hint = auto ? (moving ? names[automatic] : tr('按标星和截止日期', 'Star and due date')) : hints[q];
    const attrs = moving ? `aria-current="${active}"${active ? ' autofocus' : ''}`
      : `data-testid="quadrant-${auto ? 'auto' : q}" role="radio" aria-checked="${active}" tabindex="${active ? 0 : -1}"`;
    return `<button type="button" class="quadrant-card${active ? ' is-selected' : ''}" data-q="${q}" ${attrs}>
      <span class="glyph">${icon(auto ? 'auto' : quadrantIcons[q])}</span>
      <span class="quadrant-copy"><strong>${name}</strong><small${auto && moving ? ` data-q="${automatic}"` : ''}>${hint}</small></span>
      ${active ? icon('check') : ''}
    </button>`;
  };
  return `<div class="quadrant-grid" role="${moving ? 'group' : 'radiogroup'}" aria-label="${tr('选择象限','Choose quadrant')}">
    ${([0, 1, 2, 3, -1, 4] as const).map(card).join('')}
  </div>`;
}
