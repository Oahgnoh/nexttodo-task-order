import "./add.css";
import type { PluginOp } from "@nexttodo/plugin";
import { escape as esc, navigateChoices, quadrantNames, tr as t } from "./shared";
import { icon, quadrantIcons, symbols } from "./icons";
import { assign, localDay } from "./model";
import { paths, readRules } from "./store";

const QUADRANTS = [
  { value: 0, hintZh: "重要且紧急", hintEn: "Important and urgent" },
  { value: 1, hintZh: "重要不紧急", hintEn: "Important, not urgent" },
  { value: 2, hintZh: "紧急不重要", hintEn: "Urgent, not important" },
  { value: 3, hintZh: "不重要不紧急", hintEn: "Not important, not urgent" },
  { value: 4, hintZh: "稍后再决定", hintEn: "Decide later" },
];

const app = document.querySelector<HTMLElement>("#app");
const state: {
  language: "zh" | "en";
  title: string;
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
} = {
  language: "zh",
  title: "",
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
};
let folderRequest = 0;
let rules = readRules(null);

function destination() {
  const q = state.q === -1 ? assign({starred:state.starred, due:state.date ? {date:state.date} : null},
    localDay(), rules.days, rules.undatedInbox) : state.q;
  return `<span>${state.q === -1 ? t('自动','Auto') : t('固定','Pinned')} · </span><span class="selection-label">${quadrantNames()[q]}</span>`;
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
  state.q = normalizeQ(input.q);
  state.folder = typeof input.folder === "string" && input.folder.length > 0 ? input.folder : null;
  state.date = normalizeDate(input.date);
  state.starred = input.starred === true;
}

function render(focus?: string): void {
  if (!app) return;
  const focused = document.activeElement as HTMLElement | null;
  focus ??= focused?.dataset.testid;
  const caret = focused instanceof HTMLInputElement ? [focused.selectionStart,focused.selectionEnd] : null;
  document.documentElement.lang = state.language === 'zh' ? 'zh-CN' : 'en';
  const names = quadrantNames();
  const folderName = state.folderPending ? t("正在读取文件夹…", "Loading folder…")
    : state.folderLabel || (state.folder ? t("已选择文件夹", "Folder selected") : t("根目录", "Root folder"));
  const dateLabel = state.date || t("未设置", "Not set");
  const timeLabel = state.time || (state.date ? t("未设置", "Not set") : t("请先选择日期", "Choose a date first"));
  const saveLabel = state.submitting ? t("正在添加…", "Adding…")
    : state.createdId ? t("重试关闭", "Retry close") : t("添加事项", "Add task");
  const quadrantCard = (item: typeof QUADRANTS[number]) => `
    <button type="button" class="quadrant-card ${state.q === item.value ? "is-selected" : ""}" data-testid="quadrant-${item.value}" data-q="${item.value}" role="radio" aria-checked="${state.q === item.value}" tabindex="${state.q === item.value ? 0 : -1}">
      <span class="glyph">${icon(quadrantIcons[item.value])}</span>
      <span class="quadrant-copy"><strong>${names[item.value]}</strong><small>${t(item.hintZh, item.hintEn)}</small></span>
      ${state.q === item.value ? icon("check") : ""}
    </button>`;
  const error = app.dataset.error || "";
  app.innerHTML = `${symbols}
    <section class="add-shell" data-testid="add-shell">
      <div class="field title-field">
        <label class="sr-only" for="task-title">${t("事项标题", "Task title")}</label>
        <input id="task-title" data-testid="task-title" autocomplete="off" maxlength="200" enterkeyhint="done" placeholder="${t("要做什么？", "What needs doing?")}" value="${esc(state.title)}" />
        <button type="button" class="star-button ${state.starred ? "is-on" : ""}" data-testid="star-toggle" aria-pressed="${state.starred}" title="${t("标星", "Star task")}">${icon("star")}<span class="sr-only">${t("标星", "Star task")}</span></button>
      </div>
      <section class="section" aria-labelledby="quadrant-label">
        <div class="section-head"><h2 id="quadrant-label">${t("放入象限", "Placement")}</h2><span class="placement" aria-live="polite" data-testid="quadrant-value">${destination()}</span></div>
        <div class="quadrant-grid" role="radiogroup" aria-label="${t("选择象限", "Choose quadrant")}">
          ${QUADRANTS.filter((item) => item.value < 4).map(quadrantCard).join("")}
          <button type="button" class="quadrant-card auto ${state.q === -1 ? "is-selected" : ""}" data-testid="quadrant-auto" data-q="-1" role="radio" aria-checked="${state.q === -1}" tabindex="${state.q === -1 ? 0 : -1}">
            <span class="glyph">${icon("auto")}</span><span class="quadrant-copy"><strong>${t("自动分类", "Auto classify")}</strong><small>${t("按标星和截止日期", "Star and due date")}</small></span>${state.q === -1 ? icon("check") : ""}
          </button>
          ${quadrantCard(QUADRANTS[4])}
        </div>
      </section>
      <section class="section details" aria-label="${t("事项属性", "Task details")}">
        <div class="detail-row">
          <button type="button" class="row-action" data-testid="folder-pick" ${state.folderPending ? "disabled" : ""}>
            ${icon('folder')}<span>${t("文件夹", "Folder")}</span><bdi data-testid="folder-value" title="${esc(folderName)}">${esc(folderName)}</bdi>${icon('down')}
          </button>
          <button type="button" class="clear-action" data-testid="folder-clear" aria-label="${t('移回根目录','Use root folder')}" title="${t('移回根目录','Use root folder')}" ${state.folder ? "" : "hidden disabled"}>${icon('close')}</button>
        </div>
        <div class="detail-row">
          <button type="button" class="row-action" data-testid="date-pick">
            ${icon('calendar')}<span>${t("截止日期", "Due date")}</span><bdi data-testid="date-value">${esc(dateLabel)}</bdi>${icon('down')}
          </button>
          <button type="button" class="clear-action" data-testid="date-clear" aria-label="${t('清除截止日期和时间','Clear due date and time')}" title="${t('清除截止日期和时间','Clear due date and time')}" ${state.date ? "" : "hidden disabled"}>${icon('close')}</button>
        </div>
        <div class="detail-row ${state.date ? "" : "is-disabled"}">
          <button type="button" class="row-action" data-testid="time-pick" ${state.date ? "" : "disabled"}>
            ${icon('clock')}<span>${t("截止时间", "Due time")}</span><bdi data-testid="time-value">${esc(timeLabel)}</bdi>${icon('down')}
          </button>
          <button type="button" class="clear-action" data-testid="time-clear" aria-label="${t('清除截止时间','Clear due time')}" title="${t('清除截止时间','Clear due time')}" ${state.time ? "" : "hidden disabled"}>${icon('close')}</button>
        </div>
      </section>
      <p class="error" data-testid="error" role="alert" ${error ? "" : "hidden"}>${error ? `${icon("alert")}<span>${esc(error)}</span>` : ""}</p>
      <footer class="actions"><button type="button" class="secondary" data-testid="cancel">${t("取消", "Cancel")}</button><button type="button" class="primary" data-testid="save" ${state.submitting || state.folderPending ? "disabled aria-busy=\"true\"" : ""}>${saveLabel}</button></footer>
    </section>`;
  bind();
  if (state.submitting || state.folderPending) {
    app.querySelectorAll<HTMLInputElement | HTMLButtonElement>('input,button').forEach(el => { el.disabled = true; });
  } else if (state.createdId) {
    app.querySelectorAll<HTMLInputElement | HTMLButtonElement>('input,button').forEach(el => {
      if (el.dataset.testid !== "save") el.disabled = true;
    });
  }
  if (state.date) {
    const field = app.querySelector<HTMLElement>('[data-testid=date-value]')!;
    const date = state.date;
    field.title = date;
    void nt.format.date(date).then(text => {
      if (field.isConnected) field.textContent = date === localDay() ? `${t('今天','Today')} · ${text}` : text;
    }).catch(() => {}); // Keep the ISO date if the host formatter is unavailable.
  }
  if (focus && !state.submitting && !state.folderPending) {
    const target = app.querySelector<HTMLElement>(`[data-testid="${CSS.escape(focus)}"]`);
    target?.focus({preventScroll:true});
    if (target instanceof HTMLInputElement && caret) target.setSelectionRange(caret[0],caret[1]);
  }
}

function setError(message: string): void {
  if (!app) return;
  app.dataset.error = message;
  render();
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
    setError(t("请先填写事项标题。", "Enter a task title first."));
    document.querySelector('#task-title')?.setAttribute('aria-invalid','true');
    document.querySelector<HTMLInputElement>("#task-title")?.focus();
    return;
  }
  if ([...state.title].length > 200) {
    setError(t("标题不能超过 200 个字。", "The title must be 200 characters or fewer."));
    document.querySelector<HTMLInputElement>("#task-title")?.focus();
    return;
  }
  state.submitting = true;
  if (app) delete app.dataset.error;
  render();
  const id = nt.id();
  try {
    await nt.apply([createOp(id)]);
  } catch (error) {
    state.submitting = false;
    setError(errorText(error, "create"));
    await toast(errorText(error, "create"));
    return;
  }
  state.createdId = id;
  const finalQ = state.q === -1 ? -1 : state.q;
  state.createdQ = finalQ;
  if (state.q >= 0) {
    try {
      await nt.storage.set(`q:${id}`, state.q);
    } catch (error) {
      state.submitting = false;
      state.createdQ = -1;
      const message = errorText(error, "classify");
      await toast(message);
      try {
        await nt.ui.close({ id, q: -1 });
      } catch {
        setError(t("事项已创建，但窗口尚未关闭。点击“重试关闭”。", "Task created, but the dialog is still open. Click “Retry close”."));
      }
      return;
    }
  }
  try {
    await nt.ui.close({ id, q: finalQ });
  } catch (error) {
    state.submitting = false;
    const message = t("事项已添加，但窗口尚未关闭。点击“重试关闭”。", "Task added, but the dialog is still open. Click “Retry close”.");
    setError(message);
    await toast(message);
  }
}

async function closeCreated(): Promise<void> {
  if (!state.createdId || state.submitting) return;
  state.submitting = true;
  if (app) delete app.dataset.error;
  render();
  try {
    await nt.ui.close({ id: state.createdId, q: state.createdQ ?? -1 });
  } catch {
    state.submitting = false;
    const message = t("事项已添加，但窗口尚未关闭。点击“重试关闭”。", "Task added, but the dialog is still open. Click “Retry close”.");
    setError(message);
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
  try {
    const date = await nt.ui.pickDate();
    if (date === null) return;
    state.date = normalizeDate(date);
    if (!state.date) state.time = "";
    if (app) delete app.dataset.error;
    render('date-pick');
  } catch {
    setError(t("无法选择截止日期，请稍后再试。", "Could not choose a due date. Please try again."));
  }
}

async function pickTime(target: Element): Promise<void> {
  if (!state.date) return;
  try {
    const time = await nt.ui.pickTime({ at: target, value: state.time || undefined, optional: true });
    if (time === null) return;
    state.time = time;
    if (app) delete app.dataset.error;
    render('time-pick');
  } catch {
    setError(t("无法选择截止时间，请稍后再试。", "Could not choose a due time. Please try again."));
  }
}

function bind(): void {
  const input = document.querySelector<HTMLInputElement>("#task-title");
  input?.addEventListener("input", () => {
    state.title = input.value;
    if (input.hasAttribute('aria-invalid') && state.title.trim()) {
      input.removeAttribute('aria-invalid');
      if (app) delete app.dataset.error;
      document.querySelector<HTMLElement>('.error')!.hidden = true;
    }
  });
  input?.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.isComposing) {
      event.preventDefault();
      void submit();
    }
  });
  const cards = [...document.querySelectorAll<HTMLButtonElement>('[data-q]')];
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
  document.querySelector<HTMLElement>("[data-testid=folder-pick]")?.addEventListener("click", () => void pickFolder());
  document.querySelector<HTMLElement>("[data-testid=folder-clear]")?.addEventListener("click", () => { if (!state.folder) return; state.folder = null; state.folderLabel = ""; render('folder-pick'); });
  document.querySelector<HTMLElement>("[data-testid=date-pick]")?.addEventListener("click", () => void pickDate());
  document.querySelector<HTMLElement>("[data-testid=date-clear]")?.addEventListener("click", () => { state.date = ""; state.time = ""; render('date-pick'); });
  const timeButton = document.querySelector<HTMLElement>("[data-testid=time-pick]");
  timeButton?.addEventListener("click", () => void pickTime(timeButton));
  document.querySelector<HTMLElement>("[data-testid=time-clear]")?.addEventListener("click", () => { state.time = ""; render('time-pick'); });
  document.querySelector<HTMLElement>("[data-testid=save]")?.addEventListener("click", () => void submit());
  document.querySelector<HTMLElement>("[data-testid=cancel]")?.addEventListener("click", () => void nt.ui.close());
}

function init(): void {
  args();
  state.language = nt.context.language === "en" ? "en" : "zh";
  render();
  const initial = state.folder;
  if (initial) void nt.data().then(data => {
    const name = data.folders.find(f => f.id === initial)?.name;
    if (!name || state.folder !== initial) return;
    state.folderLabel = paths(data).get(initial) ?? name;
    const field = app?.querySelector<HTMLElement>('[data-testid=folder-value]');
    if (field && !state.folderPending) field.title = field.textContent = state.folderLabel;
  }).catch(() => {});
  nt.on("context", (context) => {
    // A palette change only updates host CSS variables. Keep the focused input and caret.
    if (state.language === context.language) return;
    state.language = context.language;
    render();
  });
  const title = document.querySelector<HTMLInputElement>("#task-title");
  title?.focus();
}

init();
