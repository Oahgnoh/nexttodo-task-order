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
  const focus = document.activeElement;
  const title = tr('分类规则', 'Classification rules');
  const dialog = nt.context.place === 'dialog';
  root.innerHTML = `<nt-card label="${title}">
    <nt-row>${tr('重要事项', 'Important tasks')}<span slot="end">${tr('已标星', 'Starred')}</span></nt-row>
    <nt-row>${tr('紧急范围', 'Urgent window')}
      <span slot="sub" id="window-text"></span>
      <nt-stepper slot="end" id="urgent-days" min="1" max="30" step="1" value="${current.days}" aria-label="${tr('紧急范围（天）', 'Urgent window (days)')}"></nt-stepper>
    </nt-row>
    <nt-row>${dialog ? '<div class="placement">' : ''}<span>${tr('无星标、无截止日期', 'Unstarred and undated')}</span>
      <nt-segmented ${dialog ? '' : 'slot="end"'} id="undated-placement" role="group" aria-label="${tr('无星标、无截止日期的去向', 'Placement for unstarred and undated tasks')}" value="${current.undatedInbox ? 'inbox' : 'later'}">
        <option value="inbox">${tr('待分配', 'Inbox')}</option><option value="later">${tr('暂时搁置', 'Later')}</option>
      </nt-segmented>${dialog ? '</div>' : ''}
    </nt-row>
    <span slot="note">${tr('手动指定的象限不受这些规则影响。点事项右侧的图标，选择「恢复自动分类」即可重新按规则分配。', 'Manual placements take priority. Use the control on the right of a task to return it to automatic placement.')}</span>
  </nt-card>
  <div id="notice" role="alert"></div>
  ${dialog ? '<footer class="dialog-actions"><nt-button id="finish"></nt-button></footer>' : ''}`;
  update();
  if (focus?.id) document.getElementById(focus.id)?.focus({preventScroll:true});
}

// Keep fields mounted so the host retains focus and typed input while changing rules.
function update() {
  const { days, undatedInbox } = current;
  root.querySelector('#window-text')!.textContent = days === 1 ? tr('已逾期和今天截止', 'Overdue or due today')
    : tr(`已逾期、今天及未来 ${days - 1} 天截止`, `Overdue, today and the next ${days - 1} ${days === 2 ? 'day' : 'days'}`);
  for (const [id, value] of [['urgent-days', String(days)], ['undated-placement', undatedInbox ? 'inbox' : 'later']]) {
    const field = document.getElementById(id)!;
    if (field.getAttribute('value') !== value) field.setAttribute('value', value);
    // These host controls do not consume a disabled attribute.
    field.inert = finishing;
  }
  const finish = root.querySelector('#finish');
  if (finish) {
    finish.toggleAttribute('disabled', finishing);
    finish.setAttribute('aria-busy', String(finishing));
    finish.textContent = finishing ? tr('正在保存…', 'Saving…') : tr('完成', 'Done');
  }
  root.querySelector('#notice')!.innerHTML = failure === 'save'
    ? `<span>${tr('规则尚未保存。', 'Rules not saved.')}</span><nt-button variant="text" id="retry-save">${tr('重试保存', 'Retry save')}</nt-button>`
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
    root.innerHTML = `<p role="alert">${problem(error)}</p><nt-button variant="tonal" id="retry">${tr('重新加载','Retry')}</nt-button>`;
  }
}
root.addEventListener('click', e => {
  const b = e.target instanceof Element ? e.target.closest<HTMLElement>('nt-button') : null;
  if (!b || finishing || b.hasAttribute('disabled')) return;
  if (b.id === 'retry') { b.setAttribute('disabled', ''); void load(); return; }
  failure = undefined;
  if (b.id === 'finish' || b.id === 'retry-save') {
    finishing = b.id === 'finish';
    update();
    void save();
  }
});
root.addEventListener('change', e => {
  const field = e.target;
  if (finishing || !(field instanceof HTMLElement)) return;
  const value = field.getAttribute('value');
  if (field.id === 'urgent-days') {
    const days = Number(value);
    if (!Number.isInteger(days) || days < 1 || days > 30 || days === current.days) return;
    current = { ...current, days };
  } else if (field.id === 'undated-placement') {
    if ((value !== 'inbox' && value !== 'later') || (value === 'inbox') === current.undatedInbox) return;
    current = { ...current, undatedInbox: value === 'inbox' };
  } else return;
  failure = undefined;
  update();
  if (saving) return;
  // The embedded settings page has no Done action to flush a delayed write.
  if (nt.context.place !== 'dialog') { void save(); return; }
  clearTimeout(timer);
  timer = window.setTimeout(save, 160);
});
localize();
let language = nt.context.language, place = nt.context.place;
nt.on('context', () => {
  localize();
  if (current && (language !== nt.context.language || place !== nt.context.place)) draw();
  language = nt.context.language;
  place = nt.context.place;
});
void load();
