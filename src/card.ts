import type { Card } from '@nexttodo/plugin';
import { group, localDay, type Item } from './model';
import { escape, quadrantNames, tr } from './shared';
import { readBoard } from './store';

type Snapshot = Awaited<ReturnType<typeof readBoard>>;
const key = 'quadrants';

// Widget markup lives in a separate shadow tree: inline paths, no external
// references, links, scripts or IDs. The host handles a tap on the whole card.
const shapes = {
  logo: '<path d="m2.75 6.5 2.5 2.5 5-5.25"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>',
  now: '<path d="M13.8 2.5 4 13.6h7.1l-.9 7.9L20 10.4h-7.1Z"/>',
  plan: '<rect x="3" y="5" width="18" height="16" rx="3.5"/><path d="M7.5 3v4m9-4v4M3 10h18m-12 5 2 2 4-4"/>',
  ask: '<path d="M7 4h10a4 4 0 0 1 4 4v6a4 4 0 0 1-4 4h-6l-6 3v-3.55A4 4 0 0 1 3 14V8a4 4 0 0 1 4-4Z"/><path d="M8 11h.01M12 11h.01M16 11h.01" stroke-width="2.5"/>',
  later: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9v6m5-6v6"/>',
  inbox: '<path d="m3 12 3-6.5A2.5 2.5 0 0 1 8.3 4h7.4A2.5 2.5 0 0 1 18 5.5l3 6.5v5a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3ZM3 12h5a4 4 0 0 0 8 0h5"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
};
const icon = (id: keyof typeof shapes) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${shapes[id]}</svg>`;
const count = (n: number) => n > 99 ? '99+' : String(n);

function deadline(due: Item['due'], today: string, tomorrow: string) {
  if (!due || !/^\d{4}-\d{2}-\d{2}$/.test(due.date)) return '';
  const { date, time } = due;
  const late = date < today;
  const stamp = late ? tr('逾期', 'Late') : date === today
    ? (time && /^\d{2}:\d{2}$/.test(time) ? time : tr('今天', 'Today'))
    : date === tomorrow ? tr('明天', 'Tmrw') : `${Number(date.slice(5,7))}/${Number(date.slice(8))}`;
  return `<span class="time${late ? ' late' : ''}">${stamp}</span>`;
}

function render({data, pinned, rules}: Snapshot): Card {
  const now = new Date();
  const today = localDay(now);
  now.setDate(now.getDate() + 1);
  const tomorrow = localDay(now);
  // A synced card must not depend on a particular page's transient filters.
  const {groups, counts, todayCount, allTotal} = group(data, pinned, {
    ...rules, range:'all', folder:'', sort:'due', starOnly:false, done:false,
  }, today);
  const names = quadrantNames();
  const open = count(allTotal - todayCount);
  const progress = allTotal ? todayCount / allTotal : 0;
  const arc = Math.round(2000 * Math.PI * progress) / 100;
  const ring = `<span class="ring"><svg viewBox="0 0 24 24" fill="none" stroke-width="3"><circle cx="12" cy="12" r="10" stroke="currentColor" opacity=".18"/>${arc ? `<circle cx="12" cy="12" r="10" stroke="currentColor" stroke-dasharray="${arc} 63" transform="rotate(-90 12 12)" stroke-linecap="round"/>` : ''}</svg></span>`;
  const cells = (['now','plan','ask','later'] as const).map((id,q) => {
    const rows = groups[q].slice(0,3).map(item => {
      // Bound the UTF-8 payload even for twelve long, fully escaped titles.
      const chars = Array.from(item.title.replace(/\s+/g,' ').trim());
      const title = escape(chars.length > 48 ? chars.slice(0,47).join('') + '…' : chars.join(''));
      return `<div class="entry"><i class="dot"></i><span class="task">${title}</span>${deadline(item.due,today,tomorrow)}</div>`;
    }).join('') || `<div class="vacant">${icon('check')}${tr('暂无事项','No tasks')}</div>`;
    return `<div class="cell ${id}"><div class="head">${icon(id)}<span class="label">${names[q]}</span><b>${count(counts[q])}</b></div><div class="lines">${rows}</div></div>`;
  }).join('');
  const mast = `<div class="mast"><div class="wordmark">${icon('logo')}<span>${tr('事序','Task Order')}</span></div><div class="metric">${ring}<span>${tr('今日完成','Done')}</span><b>${count(todayCount)}</b></div><i class="sep"></i><div class="metric">${icon('inbox')}<span>${names[4]}</span><b>${count(counts[4])}</b></div></div>`;
  return {
    title: tr('事序 · 四象限', 'Task Order'),
    value: tr(`${open} 项待办`, `${open} open`),
    text: [...names.map((name,i) => `${name} ${counts[i]}`), tr(`今日完成 ${todayCount}`, `Done today ${todayCount}`)].join(' · '),
    progress,
    html: `<div class="frame"><div class="fit"><div class="matrix ${nt.context.language}">${mast}<div class="quad">${cells}</div></div></div></div>`,
  };
}

// Serialize refreshes in each frame and recheck the synced snapshot before
// writing. A burst while reading needs only the newest board.
let pending: Snapshot | 'read' | undefined;
let active: Promise<void> | undefined;
export function refreshCard(board?: Snapshot): Promise<void> {
  pending = board ?? 'read';
  return active ??= flush();
}
async function flush() {
  try {
    while (pending) {
      const input = pending;
      pending = undefined;
      try {
        const snapshot = input === 'read' ? await readBoard(nt) : input;
        const previous = (await nt.cards.list()).find(c => c.name === key)?.card;
        if (pending) continue;
        const next = render(snapshot);
        if (previous?.html === next.html && previous?.text === next.text && previous?.title === next.title
            && previous?.value === next.value && previous?.progress === next.progress) continue;
        await nt.cards.set(key, next);
      } catch (error) {
        // A transient host failure must not break an edit or overwrite good data.
        // On revoked read access remove the previously published titles instead.
        if ((error as {code?:string})?.code === 'forbidden') {
          try { if ((await nt.cards.list()).some(c => c.name === key)) await nt.cards.set(key, null); }
          catch { /* The host may have stopped this frame. */ }
        }
      }
    }
  } finally { active = undefined; }
}
