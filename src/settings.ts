import { localize, problem, tr } from './shared';
import { readRules, ruleKey, type Rules } from './store';
import './settings.css';

const root = document.querySelector<HTMLElement>('#rules')!;
let current: Rules;
let saved: Rules;
let timer: number | undefined;
let saving = false;
let finishing = false;
let failure: 'save' | 'close' | undefined;

function draw() {
  const focus = document.activeElement instanceof HTMLButtonElement ? document.activeElement : null;
  const title = tr('自动分类', 'Automatic placement');
  root.innerHTML = `<nt-card label="${title}">
    <nt-row>${tr('重要事项', 'Important tasks')}<span slot="end">${tr('已标星', 'Starred')}</span></nt-row>
    <nt-row>${tr('紧急范围', 'Urgent window')}
      <span slot="sub" id="window-text"></span>
      <div slot="end" class="step"><button data-step="-1" aria-label="${tr('减少一天', 'One day less')}">−</button>
      <strong aria-live="polite"></strong>
      <button data-step="1" aria-label="${tr('增加一天', 'One day more')}">+</button></div>
    </nt-row>
    <nt-row>${tr('无星标、无截止日期', 'Unstarred and undated')}
      <span slot="sub" id="toggle-text"></span>
      <button slot="end" id="toggle"></button>
    </nt-row>
    <span slot="note">${tr('手动指定的象限不受这些规则影响。点事项右侧的图标，选择「恢复自动分类」即可重新按规则分配。', 'Manual placements take priority. Use the control on the right of a task to return it to automatic placement.')}</span>
  </nt-card>
  <div id="notice" role="alert"></div>
  ${nt.context.place === 'dialog' ? '<nt-button id="finish"></nt-button>' : ''}`;
  update();
  if (focus) {
    const target = focus.id ? document.getElementById(focus.id) : root.querySelector<HTMLElement>(`[data-step="${focus.dataset.step}"]`);
    target?.focus({preventScroll:true});
  }
}

// Keep the controls mounted so rapid taps and key repeats all reach the same button.
function update() {
  const { days, undatedInbox } = current;
  root.querySelector('#window-text')!.textContent = days === 1 ? tr('已逾期和今天截止', 'Overdue or due today')
    : tr(`已逾期、今天及未来 ${days - 1} 天截止`, `Overdue, today and the next ${days - 1} ${days === 2 ? 'day' : 'days'}`);
  root.querySelector('.step strong')!.textContent = `${days} ${tr('天', days === 1 ? 'day' : 'days')}`;
  const active = document.activeElement;
  for (const button of root.querySelectorAll<HTMLButtonElement>('[data-step]')) {
    button.disabled = finishing || days === (button.dataset.step === '1' ? 30 : 1);
  }
  if (!finishing && active?.matches('[data-step]:disabled')) {
    root.querySelector<HTMLButtonElement>('[data-step]:enabled')?.focus({preventScroll:true});
  }
  root.querySelector('#toggle-text')!.textContent = undatedInbox ? tr('点按改为「暂时搁置」','Tap to use Later') : tr('点按改为「待分配」','Tap to use Inbox');
  const toggle = root.querySelector<HTMLButtonElement>('#toggle')!;
  toggle.disabled = finishing;
  toggle.setAttribute('aria-pressed', String(undatedInbox));
  toggle.textContent = undatedInbox ? tr('待分配', 'Inbox') : tr('暂时搁置', 'Later');
  const finish = root.querySelector('#finish');
  if (finish) {
    finish.toggleAttribute('disabled', finishing);
    finish.setAttribute('aria-busy', String(finishing));
    finish.textContent = finishing ? tr('正在保存…', 'Saving…') : tr('完成', 'Done');
  }
  root.querySelector('#notice')!.innerHTML = failure === 'save'
    ? `<span>${tr('规则尚未保存。', 'Rules not saved.')}</span><button id="retry-save">${tr('重试保存', 'Retry save')}</button>`
    : failure === 'close' ? tr('规则已保存，请再点「完成」关闭窗口。', 'Rules saved. Tap Done again to close.') : '';
}

async function save() {
  clearTimeout(timer);
  if (saving) return; // The running writer will pick up the latest draft and any Done request.
  saving = true;
  try {
    while (current.days !== saved.days || current.undatedInbox !== saved.undatedInbox) {
      const draft = current;
      try {
        await nt.storage.set(ruleKey, draft);
        saved = draft;
      } catch {
        if (draft !== current) continue;
        failure = 'save';
        finishing = false;
        update();
        return;
      }
    }
    if (finishing) await nt.ui.close();
  } catch {
    failure = 'close';
    finishing = false;
    update();
  } finally { saving = false; }
}

async function load() {
  try {
    current = saved = readRules(await nt.storage.get(ruleKey));
    draw();
  } catch (error) {
    root.innerHTML = `<p role="alert">${problem(error)}</p><button id="retry">${tr('重新加载','Retry')}</button>`;
  }
}
root.addEventListener('click', e => {
  const b = (e.target as Element).closest<HTMLElement>('button, nt-button');
  if (!b || finishing || b.hasAttribute('disabled')) return;
  if (b.id === 'retry') { b.setAttribute('disabled', ''); void load(); return; }
  failure = undefined;
  if (b.id === 'finish' || b.id === 'retry-save') {
    finishing = b.id === 'finish';
    update();
    void save();
    return;
  }
  if (b.id === 'toggle') current = { ...current, undatedInbox: !current.undatedInbox };
  else if (b.dataset.step) current = { ...current, days: current.days + Number(b.dataset.step) };
  else return;
  update();
  if (saving) return;
  // The embedded settings page has no Done action to flush a delayed write.
  if (nt.context.place !== 'dialog') { void save(); return; }
  clearTimeout(timer);
  timer = window.setTimeout(save, 160);
});
localize();
nt.on('context', () => { localize(); if (current) draw(); });
void load();
