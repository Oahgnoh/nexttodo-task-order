import { localize, problem, tr } from './shared';
import { readRules, ruleKey, type Rules } from './store';
import './settings.css';

const root = document.querySelector<HTMLElement>('#rules')!;
let current: Rules;
let saving = false;
function draw() {
  localize();
  const { days, undatedInbox } = current;
  const title = tr('自动分类', 'Automatic placement');
  root.innerHTML = `<nt-card label="${title}">
    <nt-row>${tr('重要事项', 'Important tasks')}<span slot="end">${tr('已标星', 'Starred')}</span></nt-row>
    <nt-row>${tr('紧急范围', 'Urgent window')}
      <span slot="sub">${tr('含今天和已逾期，最多 30 天', 'Includes today and overdue tasks. Up to 30 days.')}</span>
      <div slot="end" class="step"><button data-step="-1" aria-label="${tr('减少一天', 'One day less')}" ${days === 1 ? 'disabled' : ''}>−</button>
      <strong>${days} ${tr('天', days === 1 ? 'day' : 'days')}</strong>
      <button data-step="1" aria-label="${tr('增加一天', 'One day more')}" ${days === 30 ? 'disabled' : ''}>+</button></div>
    </nt-row>
    <nt-row>${tr('无星标、无截止日期', 'Unstarred and undated')}
      <span slot="sub">${tr('关闭后放入「暂时搁置」', 'Off: place in Later instead')}</span>
      <button slot="end" id="toggle" aria-pressed="${undatedInbox}">${undatedInbox ? tr('待分配', 'Inbox') : tr('暂时搁置', 'Later')}</button>
    </nt-row>
    <span slot="note">${tr('手动指定的象限不受这些规则影响。点事项右侧的图标，选择「恢复自动分类」即可重新按规则分配。', 'Manual placements take priority. Use the control on the right of a task to return it to automatic placement.')}</span>
  </nt-card>
  ${nt.context.place === 'dialog' ? `<nt-button id="finish">${tr('完成', 'Done')}</nt-button>` : ''}`;
}

async function load() {
  try {
    current = readRules(await nt.storage.get(ruleKey));
    draw();
  } catch (error) {
    root.textContent = problem(error);
  }
}
root.addEventListener('click', async e => {
  const b = (e.target as Element).closest<HTMLElement>('button, nt-button');
  if (!b || saving) return;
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
