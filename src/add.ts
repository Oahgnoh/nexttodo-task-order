import "./add.css";
import type { PluginOp } from "@nexttodo/plugin";
import { escape as esc, localize, navigateChoices, quadrantNames, tr as t } from "./shared";
import { icon, symbols } from "./icons";
import { placementGrid } from "./choices";
import { assign, localDay } from "./model";
import { paths, readRules, ruleKey } from "./store";
import { refreshCard } from "./card";

const app = document.querySelector<HTMLElement>("#app .add-shell");
const state: {
  language: "zh" | "en";
  title: string;
  titleError: string;
  q: number;
  folder: string | null;
  folderLabel: string;
  date: string;
  time: string;
  starred: boolean;
  submitting: boolean;
  folderPending: boolean;
  createdId: string | null;
  createdQ: number | null;
  classificationPending: boolean;
} = {
  language: "zh",
  title: "",
  titleError: "",
  q: -1,
  folder: null,
  folderLabel: "",
  date: "",
  time: "",
  starred: false,
  submitting: false,
  folderPending: false,
  createdId: null,
  createdQ: null,
  classificationPending: false,
};
let folderRequest = 0;
let dateRequest = 0;
let timeRequest = 0;
let rules = readRules(null);
let customRoot = '';
let rulesRevision = 0;

function destination() {
  if (state.q !== -1) return t('手动固定','Pin manually');
  const q = assign({starred:state.starred, due:state.date ? {date:state.date} : null},
    localDay(), rules.days, rules.undatedInbox);
  return `<span>${t('自动','Auto')} · </span><span class="selection-label" data-q="${q}">${quadrantNames()[q]}</span>`;
}

function normalizeQ(value: unknown): number {
  const q = Number(value);
  return Number.isInteger(q) && q >= -1 && q <= 4 ? q : -1;
}

function normalizeDate(value: unknown): string {
  const date = String(value ?? "");
  return /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : "";
}

function args(): void {
  const value = nt.context.args;
  if (!value || typeof value !== "object" || Array.isArray(value)) return;
  const input = value as Record<string, unknown>;
  rules = readRules(input.rules);
  customRoot = typeof input.rootName === 'string' ? input.rootName : '';
  state.q = normalizeQ(input.q);
  state.folder = typeof input.folder === "string" && input.folder.length > 0 ? input.folder : null;
  state.date = normalizeDate(input.date);
  state.starred = input.starred === true;
}

async function syncRules() {
  const request = ++rulesRevision;
  try {
    const next = readRules(await nt.storage.get(ruleKey));
    if (request !== rulesRevision || state.createdId) return;
    if (next.days === rules.days && next.undatedInbox === rules.undatedInbox) return;
    rules = next;
    // Leave the live title input (including IME composition) and manual choice alone.
    if (state.q === -1) document.querySelector('.placement')!.innerHTML = destination();
  } catch { /* Keep the last preview when the host is temporarily unavailable. */ }
}

function render(focus?: string): void {
  if (!app) return;
  const focused = document.activeElement as HTMLElement | null;
  focus ??= focused?.dataset.testid;
  const caret = focused instanceof HTMLInputElement ? [focused.selectionStart,focused.selectionEnd] : null;
  const rootName = customRoot || t('根目录', 'Root');
  const clearFolder = esc(t(`移回${rootName}`, `Move to ${rootName}`));
  const folderName = state.folderPending ? t("正在读取文件夹…", "Loading folder…")
    : state.folderLabel || (state.folder ? t("已选择文件夹", "Folder selected") : rootName);
  const busy = state.submitting || state.folderPending;
  const locked = busy || !!state.createdId;
  const dateLabel = state.date || t("未设置", "Not set");
  const timeLabel = state.time || (state.date ? t("未设置", "Not set") : t("请先选择日期", "Choose a date first"));
  const saveLabel = state.submitting ? t("正在添加…", "Adding…")
    : state.classificationPending ? t("重试保存", "Retry save")
    : state.createdId ? t("重试关闭", "Retry close") : t("添加事项", "Add task");
  const error = app.dataset.error || "";
  const notice = (attributes: string, text: string) => `<p ${attributes} class="error" role="alert" ${text ? "" : "hidden"}>${text ? `${icon("alert")}<span>${esc(text)}</span>` : ""}</p>`;
  app.innerHTML = `${symbols}
    <section class="add-content">
      <div class="field title-field">
        <label class="sr-only" for="task-title">${t("事项标题", "Task title")}</label>
        <input id="task-title" data-testid="task-title" autocomplete="off" maxlength="200" enterkeyhint="done" aria-invalid="${!!state.titleError}" aria-describedby="add-error" placeholder="${t("要做什么？", "What needs doing?")}" value="${esc(state.title)}" />
        <button type="button" class="star-button ${state.starred ? "is-on" : ""}" data-testid="star-toggle" aria-pressed="${state.starred}" title="${t("标星", "Star task")}">${icon("star")}<span class="sr-only">${t("标星", "Star task")}</span></button>
      </div>
      ${notice('id="add-error"', state.titleError)}
      <section class="section" aria-labelledby="quadrant-label">
        <div class="section-head"><h2 id="quadrant-label">${t("放入象限", "Placement")}</h2><span class="placement" aria-live="polite" data-testid="quadrant-value">${destination()}</span></div>
        ${placementGrid(state.q)}
      </section>
      <nt-card class="details" aria-label="${t('事项属性','Task details')}" ${locked ? 'inert' : ''}>
        <nt-row clickable ${state.folder ? '' : 'chevron'} data-testid="folder-pick">
          <span class="row-action">${icon('folder')}<span>${t('文件夹','Folder')}</span><bdi data-testid="folder-value" title="${esc(folderName)}">${esc(folderName)}</bdi></span>
          ${state.folder ? `<button slot="end" type="button" class="clear-action" data-testid="folder-clear" aria-label="${clearFolder}" title="${clearFolder}">${icon('close')}</button>` : ''}
        </nt-row>
        <nt-row clickable ${state.date ? '' : 'chevron'} data-testid="date-pick">
          <span class="row-action">${icon('calendar')}<span>${t('截止日期','Due date')}</span><bdi data-testid="date-value">${esc(dateLabel)}</bdi></span>
          ${state.date ? `<button slot="end" type="button" class="clear-action" data-testid="date-clear" aria-label="${t('清除截止日期和时间','Clear due date and time')}" title="${t('清除截止日期和时间','Clear due date and time')}">${icon('close')}</button>` : ''}
        </nt-row>
        <nt-row ${!state.date ? 'aria-disabled="true"' : state.time ? 'clickable' : 'clickable chevron'} data-testid="time-pick">
          <span class="row-action">${icon('clock')}<span>${t('截止时间','Due time')}</span><bdi data-testid="time-value">${esc(timeLabel)}</bdi></span>
          ${state.time ? `<button slot="end" type="button" class="clear-action" data-testid="time-clear" aria-label="${t('清除截止时间','Clear due time')}" title="${t('清除截止时间','Clear due time')}">${icon('close')}</button>` : ''}
        </nt-row>
      </nt-card>
    </section>
    ${notice('data-testid="error"', error)}
    <footer class="dialog-actions">
      <nt-button variant="text" data-testid="cancel" ${locked ? 'disabled' : ''}>${t('取消','Cancel')}</nt-button>
      <nt-button data-testid="save" ${busy ? 'disabled aria-busy="true"' : ''}>${saveLabel}</nt-button>
    </footer>`;
  bind();
  if (locked) {
    app.querySelectorAll<HTMLInputElement | HTMLButtonElement>('input,button').forEach(el => { el.disabled = true; });
  }
  if (state.date) {
    const field = app.querySelector<HTMLElement>('[data-testid=date-value]')!;
    const date = state.date;
    field.title = date;
    void nt.format.date(date).then(text => {
      if (field.isConnected && state.date === date) {
        field.textContent = date === localDay() ? `${t('今天','Today')} · ${text}` : text;
      }
    }).catch(() => {}); // Keep the ISO date if the host formatter is unavailable.
  }
  if (focus && !state.submitting && !state.folderPending) {
    const target = app.querySelector<HTMLElement>(`[data-testid="${CSS.escape(focus)}"]`);
    // Keep the native control in the tab order, including on retry after an error.
    const control = target?.shadowRoot?.querySelector<HTMLElement>('button, [tabindex="0"]') ?? target;
    control?.focus({preventScroll: focus !== 'task-title' || !state.titleError});
    if (target instanceof HTMLInputElement && caret) target.setSelectionRange(caret[0],caret[1]);
  }
}

function setError(message: string, focus?: string): void {
  if (!app) return;
  if (focus === 'task-title') state.titleError = message;
  else app.dataset.error = message;
  render(focus);
}

async function toast(message: string): Promise<void> {
  try { await nt.ui.toast(message); } catch { /* The inline alert remains available. */ }
}

function errorText(error: unknown, action: "create" | "classify"): string {
  const code = error && typeof error === "object" && "code" in error ? String((error as { code?: unknown }).code) : "";
  if (action === "classify") {
    if (code === "forbidden") return t("事项已创建，但无法保存象限分类。请稍后在插件页面重试分类。", "Task created, but the quadrant could not be saved. Reclassify it from the plugin later.");
    return t("事项已创建，但保存象限分类失败。请稍后重试分类。", "Task created, but saving the quadrant failed. Reclassify it from the plugin later.");
  }
  if (code === "forbidden") return t("没有权限在这里添加事项。请检查插件的范围权限。", "You do not have permission to add a task here. Check the plugin scope.");
  if (code === "invalid") return t("事项内容无效，请检查标题或截止日期。", "The task is invalid. Check its title or due date.");
  if (code === "conflict") return t("事项发生冲突，请稍后再试。", "The task conflicted with another change. Try again.");
  return t("添加失败，请稍后再试。", "Could not add the task. Please try again.");
}

function createOp(id: string): Extract<PluginOp, { op: "task.create" }> {
  const op: Extract<PluginOp, { op: "task.create" }> = { op: "task.create", id, title: state.title.trim() };
  if (state.folder) op.folder_id = state.folder;
  if (state.date) op.due = state.time ? { date: state.date, time: state.time } : { date: state.date };
  if (state.starred) op.starred = true;
  return op;
}

async function submit(): Promise<void> {
  if (state.createdId) return closeCreated();
  if (state.submitting || state.folderPending) return;
  const input = document.querySelector<HTMLInputElement>("#task-title");
  state.title = input?.value.trim() ?? state.title.trim();
  if (!state.title) {
    setError(t("请先填写事项标题。", "Enter a task title first."), 'task-title');
    return;
  }
  if ([...state.title].length > 200) {
    setError(t("标题不能超过 200 个字。", "The title must be 200 characters or fewer."), 'task-title');
    return;
  }
  state.titleError = "";
  state.submitting = true;
  if (app) delete app.dataset.error;
  render();
  const id = nt.id();
  try {
    await nt.apply([createOp(id)]);
  } catch (error) {
    state.submitting = false;
    setError(errorText(error, "create"), 'save');
    await toast(errorText(error, "create"));
    return;
  }
  state.createdId = id;
  const finalQ = state.q === -1 ? -1 : state.q;
  state.createdQ = finalQ;
  state.classificationPending = false;
  if (state.q >= 0) {
    try {
      await nt.storage.set(`q:${id}`, state.q);
      void refreshCard();
    } catch (error) {
      state.submitting = false;
      state.createdQ = state.q;
      state.classificationPending = true;
      const message = errorText(error, "classify");
      setError(message, 'save');
      await toast(message);
      return;
    }
  }
  state.submitting = false;
  await closeCreated();
}

async function closeCreated(): Promise<void> {
  if (!state.createdId || state.submitting) return;
  state.submitting = true;
  if (app) delete app.dataset.error;
  render('save');
  if (state.classificationPending && state.createdQ !== null && state.createdQ >= 0) {
    try {
      await nt.storage.set(`q:${state.createdId}`, state.createdQ);
      void refreshCard();
      state.classificationPending = false;
    } catch (error) {
      state.submitting = false;
      const message = errorText(error, "classify");
      setError(message, 'save');
      await toast(message);
      return;
    }
  }
  try {
    await nt.ui.close({ id: state.createdId, q: state.createdQ ?? -1 });
  } catch {
    state.submitting = false;
    const message = t("事项已添加，但窗口尚未关闭。点击“重试关闭”。", "Task added, but the dialog is still open. Click “Retry close”.");
    setError(message, 'save');
    await toast(message);
  }
}

async function pickFolder(): Promise<void> {
  const request = ++folderRequest;
  state.folderPending = true;
  render();
  try {
    const folder = await nt.ui.pickFolder();
    if (request !== folderRequest || folder === null) return;
    const data = await nt.data();
    if (request !== folderRequest) return;
    state.folder = folder;
    state.folderLabel = paths(data).get(folder) ?? t("已选择文件夹", "Folder selected");
    if (app) delete app.dataset.error;
  } catch {
    if (request !== folderRequest) return;
    if (app) app.dataset.error = t("未更改文件夹，请稍后再试。", "Folder unchanged. Try again later.");
  } finally {
    if (request === folderRequest) {
      state.folderPending = false;
      render('folder-pick');
    }
  }
}

async function pickDate(): Promise<void> {
  const request = ++dateRequest;
  try {
    const date = await nt.ui.pickDate();
    if (request !== dateRequest || date === null) return;
    ++timeRequest;
    state.date = normalizeDate(date);
    if (!state.date) state.time = "";
    if (app) delete app.dataset.error;
    render('date-pick');
  } catch {
    if (request !== dateRequest) return;
    setError(t("无法选择截止日期，请稍后再试。", "Could not choose a due date. Please try again."));
  }
}

async function pickTime(target: Element): Promise<void> {
  if (!state.date) return;
  const request = ++timeRequest;
  const date = state.date;
  try {
    const time = await nt.ui.pickTime({ at: target, value: state.time || undefined, optional: true });
    if (request !== timeRequest || state.date !== date || time === null) return;
    state.time = time;
    if (app) delete app.dataset.error;
    render('time-pick');
  } catch {
    if (request !== timeRequest || state.date !== date) return;
    setError(t("无法选择截止时间，请稍后再试。", "Could not choose a due time. Please try again."));
  }
}

function bind(): void {
  const input = document.querySelector<HTMLInputElement>("#task-title");
  input?.addEventListener("input", () => {
    state.title = input.value;
    if (state.titleError && state.title.trim() && [...state.title].length <= 200) {
      state.titleError = "";
      input.setAttribute('aria-invalid', 'false');
      document.querySelector<HTMLElement>('#add-error')!.hidden = true;
    }
  });
  input?.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.isComposing) {
      event.preventDefault();
      void submit();
    }
  });
  const cards = [...document.querySelectorAll<HTMLButtonElement>('.quadrant-card')];
  cards.forEach(button => {
    button.addEventListener('click', () => {
      if (state.submitting || state.q === Number(button.dataset.q)) return;
      state.q = normalizeQ(button.dataset.q);
      const tick = document.querySelector('.quadrant-card.is-selected > .io')!;
      for (const card of cards) {
        card.classList.toggle('is-selected',card === button);
        card.setAttribute('aria-checked',String(card === button));
        card.tabIndex = card === button ? 0 : -1;
      }
      button.append(tick);
      document.querySelector('.placement')!.innerHTML = destination();
    });
    button.addEventListener('keydown', e => navigateChoices(e,button,2));
  });
  const star = document.querySelector<HTMLElement>('[data-testid=star-toggle]')!;
  star.addEventListener('click', () => {
    state.starred = !state.starred;
    star.classList.toggle('is-on',state.starred);
    star.setAttribute('aria-pressed',String(state.starred));
    document.querySelector('.placement')!.innerHTML = destination();
  });
  // Clearing a value is independent of opening its parent row's native picker.
  for (const clear of document.querySelectorAll('.clear-action')) {
    clear.addEventListener('click', event => event.stopPropagation());
    clear.addEventListener('keydown', event => event.stopPropagation());
  }
  document.querySelector<HTMLElement>("[data-testid=folder-pick]")?.addEventListener("click", () => void pickFolder());
  document.querySelector<HTMLElement>("[data-testid=folder-clear]")?.addEventListener("click", () => { if (!state.folder) return; state.folder = null; state.folderLabel = ""; render('folder-pick'); });
  document.querySelector<HTMLElement>("[data-testid=date-pick]")?.addEventListener("click", () => void pickDate());
  document.querySelector<HTMLElement>("[data-testid=date-clear]")?.addEventListener("click", () => {
    ++dateRequest; ++timeRequest; state.date = ""; state.time = ""; render('date-pick');
  });
  const timeButton = document.querySelector<HTMLElement>("[data-testid=time-pick][clickable]");
  timeButton?.addEventListener("click", () => void pickTime(timeButton));
  document.querySelector<HTMLElement>("[data-testid=time-clear]")?.addEventListener("click", () => {
    ++timeRequest; state.time = ""; render('time-pick');
  });
  document.querySelector<HTMLElement>("[data-testid=save]")?.addEventListener("click", () => void submit());
  document.querySelector<HTMLElement>("[data-testid=cancel]:not([disabled])")?.addEventListener("click", () => void nt.ui.close());
}

function init(): void {
  args();
  localize();
  state.language = nt.context.language === "en" ? "en" : "zh";
  render();
  void syncRules();
  const initial = state.folder;
  if (initial) void nt.data().then(data => {
    const name = data.folders.find(f => f.id === initial)?.name;
    if (!name || state.folder !== initial) return;
    state.folderLabel = paths(data).get(initial) ?? name;
    const field = app?.querySelector<HTMLElement>('[data-testid=folder-value]');
    if (field && !state.folderPending) field.title = field.textContent = state.folderLabel;
  }).catch(() => {});
  nt.on("context", (context) => {
    // Refresh the surface without replacing the focused input on a palette change.
    localize();
    if (state.language === context.language) return;
    state.language = context.language;
    render();
  });
  nt.on("data", syncRules);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) void syncRules(); });
  const title = document.querySelector<HTMLInputElement>("#task-title");
  title?.focus({preventScroll:true});
}

init();
