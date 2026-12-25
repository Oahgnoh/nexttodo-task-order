import { localize, problem, tr } from './shared';
import { readRules, ruleKey, type Rules } from './store';
import { initTheme } from './theme';
import './pulse.css';
import './settings.css';

const root = document.querySelector<HTMLElement>('#rules')!;
let current: Rules;
let saving = false;
function draw() {
  localize();
  const { days, undatedInbox } = current;
  const dialog = nt.context.place === 'dialog';
  const title = tr('自动分类', 'Automatic placement');
  root.innerHTML = `
    ${dialog ? '' : `<h1>${title}</h1>`}
    <section class="rules-card" aria-label="${title}">
      <div class="rule">
        <strong>${tr('重要事项', 'Important tasks')}</strong>
        <span class="starred">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 2.5 2.95 6 6.62.96-4.79 4.67 1.13 6.6L12 17.62l-5.91 3.11 1.13-6.6-4.79-4.67 6.62-.96Z"/></svg>
          ${tr('已标星', 'Starred')}
        </span>
      </div>
      <div class="rule">
        <div class="rule-copy">
          <strong id="urgent-label">${tr('紧急范围', 'Urgent window')}</strong>
          <p>${tr('含今天和已逾期的事项，最多 30 天。', 'Includes today and overdue tasks. Up to 30 days.')}</p>
        </div>
        <div class="step" role="group" aria-labelledby="urgent-label">
          <button data-step="-1" aria-label="${tr('减少一天', 'One day less')}" ${days === 1 ? 'disabled' : ''}>−</button>
          <strong>${days} ${tr('天', days === 1 ? 'day' : 'days')}</strong>
          <button data-step="1" aria-label="${tr('增加一天', 'One day more')}" ${days === 30 ? 'disabled' : ''}>+</button>
        </div>
      </div>
      <div class="rule">
        <div class="rule-copy">
          <strong>${tr('无星标、无截止日期', 'Unstarred and undated')}</strong>
          <p>${tr('关闭后放入「暂时搁置」。', 'Off: place in Later instead.')}</p>
        </div>
        <button id="toggle" aria-pressed="${undatedInbox}" aria-label="${tr('将无星标、无日期的事项放入待分配', 'Send unstarred and undated tasks to Inbox')}">
          ${undatedInbox ? tr('待分配', 'Inbox') : tr('暂时搁置', 'Later')}<span class="switch" aria-hidden="true"></span>
        </button>
      </div>
    </section>
    <p class="note">${tr('手动指定的象限不受这些规则影响。点事项右侧的图标，选择「恢复自动分类」即可重新按规则分配。', 'Manual placements take priority. Use the control on the right of a task to return it to automatic placement.')}</p>
    ${dialog ? `<button id="finish">${tr('完成', 'Done')}</button>` : ''}`;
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
  const b = (e.target as Element).closest<HTMLButtonElement>('button');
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
void initTheme();
void load();
