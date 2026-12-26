import { displayChannel, optionsKey, readOptions, saveOptions } from './filter-options';
import { refreshCard } from './card';
import { localize, problem, tr } from './shared';
import { readRules, ruleKey, type Rules } from './store';
import './settings.css';

const root = document.querySelector<HTMLElement>('#rules')!;
const changes = displayChannel();
const switches = ['grid', 'compact', 'starOnly', 'done'] as const;
type Switch = typeof switches[number];
type Preferences = Record<Switch, boolean>;
let current: Rules;
let saved: Rules;
let preferences: Preferences;
let savedPreferences: Preferences;
let noticePending = false;
let timer: number | undefined;
let saving = false;
let finishing = false;
let syncRevision = 0;
let syncPending = false;
let failure: 'save' | 'notify' | 'close' | 'conflict' | undefined;

const toggle = (key: Switch, label: string, note = '') => `<nt-row data-option="${key}">${label}${note ? `<span slot="sub">${note}</span>` : ''}
  <nt-switch id="option-${key}" slot="end" aria-label="${label}"></nt-switch></nt-row>`;

function draw() {
  const focus = document.activeElement;
  const title = tr('分类规则', 'Classification rules');
  const dialog = nt.context.place === 'dialog';
  root.innerHTML = `<nt-card label="${tr('看板显示', 'Board display')}">
    ${toggle('grid', tr('展开四象限', 'Show all quadrants'), tr('仅手机：一屏显示四个象限，各自独立滚动。', 'Phones only: show all four lists at once and scroll each separately.'))}
    ${toggle('compact', tr('紧凑排列', 'Compact rows'))}
    ${toggle('starOnly', tr('只看标星', 'Starred only'))}
    ${toggle('done', tr('显示今日完成的事项', 'Show tasks finished today'))}
    <span slot="note">${tr('这些选项只保存在本机。', 'These options are saved on this device only.')}</span>
  </nt-card>
  <nt-card label="${title}">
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
  for (const key of switches) {
    const row = root.querySelector<HTMLElement>(`nt-row[data-option="${key}"]`)!;
    row.inert = finishing;
    row.querySelector('nt-switch')!.toggleAttribute('checked', preferences[key]);
  }
  const finish = root.querySelector('#finish');
  if (finish) {
    finish.toggleAttribute('disabled', finishing);
    finish.setAttribute('aria-busy', String(finishing));
    finish.textContent = finishing ? tr('正在保存…', 'Saving…') : tr('完成', 'Done');
  }
  root.querySelector('#notice')!.innerHTML = failure === 'save'
    ? `<span>${tr('部分设置尚未保存。', 'Some settings were not saved.')}</span><nt-button variant="text" id="retry-save">${tr('重试保存', 'Retry save')}</nt-button>`
    : failure === 'notify'
      ? `<span>${tr('设置已保存在本机，但未能通知看板刷新。', 'Settings saved locally, but the board could not be notified.')}</span><nt-button variant="text" id="retry-save">${tr('重试刷新', 'Retry refresh')}</nt-button>`
    : failure === 'conflict'
      ? tr('设置已被其他页面更新，已载入最新内容。请核对后再保存。', 'These settings changed elsewhere. The latest values are loaded; review them before saving.')
    : failure === 'close' ? tr('设置已保存，请再点「完成」关闭窗口。', 'Settings saved. Tap Done again to close.') : '';
}

const differentRules = (a: Rules, b: Rules) => a.days !== b.days || a.undatedInbox !== b.undatedInbox;
const displayChanged = () => switches.some(key => preferences[key] !== savedPreferences[key]);

async function saveDisplay(display: Preferences, changed: boolean) {
  if (changed) {
    // A board can clear Starred only before its notification reaches us.
    // Write just the switches edited here, never the entire stale form.
    const patch: Partial<Preferences> = {};
    for (const key of switches) if (display[key] !== savedPreferences[key]) patch[key] = display[key];
    await saveOptions(patch);
    savedPreferences = display;
    noticePending = true;
    try { changes?.postMessage('changed'); } catch { /* Isolated frames rely on the host. */ }
  }
  // Device writes don't fire `data`, and sandboxed pages can't share a channel.
  // Commit only an opaque revision after the local write. Like a rules change,
  // this wakes the board, which reads its own device's switches before rendering.
  await nt.storage.set('board-display-revision', nt.id());
  noticePending = false;
}

async function save() {
  clearTimeout(timer);
  if (saving) return; // The running writer will pick up the latest draft and any Done request.
  saving = true;
  ++syncRevision;
  try {
    while (true) {
      const rulesChanged = differentRules(current, saved);
      const localChanged = displayChanged();
      if (!rulesChanged && !localChanged && !noticePending) break;
      const draft = current, display = preferences;
      // Do not write a draft over a rule update that arrived after this page
      // was opened. The external value becomes the new baseline instead.
      if (rulesChanged) {
        const latest = readRules(await nt.storage.get(ruleKey));
        if (differentRules(latest, saved)) {
          current = saved = latest;
          finishing = false;
          failure = 'conflict';
          update();
          continue; // Still save an independent local switch changed at the same time.
        }
      }
      // A failed device write must not discard or repeat a successful synced rule change.
      const [rulesResult, displayResult] = await Promise.allSettled([
        rulesChanged ? nt.storage.set(ruleKey, draft) : undefined,
        localChanged || noticePending ? saveDisplay(display, localChanged) : undefined,
      ]);
      if (rulesResult.status === 'fulfilled') {
        saved = draft;
        if (rulesChanged) void refreshCard();
      }
      if (draft !== current || display !== preferences) continue;
      if (rulesResult.status === 'rejected' || displayResult.status === 'rejected') {
        failure = rulesResult.status === 'fulfilled' && noticePending && !displayChanged() ? 'notify' : 'save';
        finishing = false;
        update();
        return;
      }
    }
    if (finishing) await nt.ui.close();
  } catch {
    failure = differentRules(current, saved) || displayChanged() || noticePending ? 'save' : 'close';
    finishing = false;
    update();
  } finally {
    saving = false;
    void syncExternal();
  }
}

async function syncExternal() {
  if (!current || saving) { syncPending = true; return; }
  syncPending = false;
  const request = ++syncRevision;
  try {
    const [rawRules, rawOptions] = await Promise.all([nt.storage.get(ruleKey), nt.device.storage.get(optionsKey)]);
    if (request !== syncRevision || saving) return;
    const nextRules = readRules(rawRules);
    const nextOptions = readOptions(rawOptions);
    let changed = false;
    if (differentRules(nextRules, saved)) {
      if (differentRules(current, saved) && differentRules(current, nextRules)) {
        clearTimeout(timer);
        failure = 'conflict';
      }
      current = saved = nextRules;
      changed = true;
    }
    if (nextOptions) for (const key of switches) {
      if (nextOptions[key] === savedPreferences[key]) continue;
      preferences = {...preferences, [key]:nextOptions[key]};
      savedPreferences = {...savedPreferences, [key]:nextOptions[key]};
      changed = true;
    }
    if (changed) update();
  } catch { /* Keep the current draft; the next host event retries. */ }
}

async function load() {
  try {
    const [rules, options] = await Promise.all([nt.storage.get(ruleKey), nt.device.storage.get(optionsKey)]);
    current = saved = readRules(rules);
    const {grid, compact, starOnly, done} = readOptions(options) ?? {grid:true, compact:false, starOnly:false, done:false};
    preferences = savedPreferences = {grid, compact, starOnly, done};
    draw();
    if (syncPending) void syncExternal();
  } catch (error) {
    root.innerHTML = `<p role="alert">${problem(error)}</p><nt-button variant="tonal" id="retry">${tr('重新加载','Retry')}</nt-button>`;
  }
}

function changeSwitch(target: Element, checked?: boolean) {
  const option = target.closest<HTMLElement>('nt-row[data-option]')?.dataset.option;
  const key = switches.find(key => key === option);
  if (!key || finishing || preferences[key] === checked) return;
  preferences = {...preferences, [key]:checked ?? !preferences[key]};
  failure = undefined;
  update();
  void save();
}

root.addEventListener('click', e => {
  if (!(e.target instanceof Element) || e.target.closest('nt-switch')) return;
  if (e.target.closest('nt-row[data-option]')) return changeSwitch(e.target);
  const b = e.target.closest<HTMLElement>('nt-button');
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
  if (field.matches('nt-switch')) return changeSwitch(field, field.hasAttribute('checked'));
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
  void syncExternal();
});
nt.on('data', () => void syncExternal());
if (changes) changes.onmessage = e => { if (e.data === 'changed') void syncExternal(); };
const resumeSettings = () => void syncExternal();
window.addEventListener('focus', resumeSettings);
window.addEventListener('pageshow', resumeSettings);
document.addEventListener('visibilitychange', () => { if (!document.hidden) resumeSettings(); });
void load();
