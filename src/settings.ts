import { localize, problem, tr } from './shared';
import { readRules, ruleKey, type Rules } from './store';
import './settings.css';

const root = document.querySelector<HTMLElement>('#rules')!;
let current: Rules;
let saving = false;
function draw() {
  localize();
  const focus = document.activeElement instanceof HTMLButtonElement ? document.activeElement : null;
  const { days, undatedInbox } = current;
  const title = tr('自动分类', 'Automatic placement');
  const windowText = days === 1 ? tr('已逾期和今天截止', 'Overdue or due today')
    : tr(`已逾期、今天及未来 ${days - 1} 天截止`, `Overdue, today and the next ${days - 1} ${days === 2 ? 'day' : 'days'}`);
  root.innerHTML = `<nt-card label="${title}">
    <nt-row>${tr('重要事项', 'Important tasks')}<span slot="end">${tr('已标星', 'Starred')}</span></nt-row>
    <nt-row>${tr('紧急范围', 'Urgent window')}
      <span slot="sub">${windowText}</span>
      <div slot="end" class="step"><button data-step="-1" aria-label="${tr('减少一天', 'One day less')}" ${days === 1 ? 'disabled' : ''}>−</button>
      <strong aria-live="polite">${days} ${tr('天', days === 1 ? 'day' : 'days')}</strong>
      <button data-step="1" aria-label="${tr('增加一天', 'One day more')}" ${days === 30 ? 'disabled' : ''}>+</button></div>
    </nt-row>
    <nt-row>${tr('无星标、无截止日期', 'Unstarred and undated')}
      <span slot="sub">${undatedInbox ? tr('点按改为「暂时搁置」','Tap to use Later') : tr('点按改为「待分配」','Tap to use Inbox')}</span>
      <button slot="end" id="toggle" aria-pressed="${undatedInbox}">${undatedInbox ? tr('待分配', 'Inbox') : tr('暂时搁置', 'Later')}</button>
    </nt-row>
    <span slot="note">${tr('手动指定的象限不受这些规则影响。点事项右侧的图标，选择「恢复自动分类」即可重新按规则分配。', 'Manual placements take priority. Use the control on the right of a task to return it to automatic placement.')}</span>
  </nt-card>
  ${nt.context.place === 'dialog' ? `<nt-button id="finish">${tr('完成', 'Done')}</nt-button>` : ''}`;
  if (focus) {
    const target = root.querySelector<HTMLButtonElement>(focus.id === 'toggle' ? '#toggle' : `[data-step="${focus.dataset.step}"]`);
    (target?.disabled ? root.querySelector<HTMLButtonElement>('[data-step]:enabled') : target)?.focus({preventScroll:true});
  }
}

async function load() {
  try {
    current = readRules(await nt.storage.get(ruleKey));
    draw();
  } catch (error) {
    root.innerHTML = `<p role="alert">${problem(error)}</p><button id="retry">${tr('重新加载','Retry')}</button>`;
  }
}
root.addEventListener('click', async e => {
  const b = (e.target as Element).closest<HTMLElement>('button, nt-button');
  if (!b || saving) return;
  if (b.id === 'retry') { await load(); return; }
  if (b.id === 'finish') { await nt.ui.close(); return; }
  const next = { ...current };
  if (b.id === 'toggle') next.undatedInbox = !next.undatedInbox;
  else next.days += Number(b.dataset.step);
  saving = true;
  try {
    await nt.storage.set(ruleKey, next);
    current = next;
    draw();
  } catch (error) {
    await nt.ui.toast(problem(error));
  } finally { saving = false; }
});
nt.on('context', () => { if (current) draw(); });
void load();
