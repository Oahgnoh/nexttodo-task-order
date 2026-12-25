import './pulse.css';
import './add.css';
import type { PluginOp } from "@nexttodo/plugin";
import { localDay } from "./model";
import { quadrantNames } from "./shared";
import { paths } from "./store";
import { initTheme } from './theme';

const QUADRANTS = [
  { value: 0, hintZh: "重要且紧急", hintEn: "Important and urgent", tone: "urgent" },
  { value: 1, hintZh: "重要不紧急", hintEn: "Important, not urgent", tone: "important" },
  { value: 2, hintZh: "紧急不重要", hintEn: "Urgent, not important", tone: "coordinate" },
  { value: 3, hintZh: "不重要不紧急", hintEn: "Not important, not urgent", tone: "later" },
  { value: 4, hintZh: "稍后再决定", hintEn: "Decide later", tone: "unassigned" },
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

function language(): "zh" | "en" {
  return nt.context.language === "en" ? "en" : state.language;
}

function t(zh: string, en: string): string {
  return language() === "en" ? en : zh;
}

function esc(value: unknown): string {
  return String(value ?? "").replace(/[&<>\"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[char] ?? char));
}

function icon(name: string): string {
  const paths: Record<string, string> = {
    star: '<path d="m12 2.5 2.95 6 6.62.96-4.79 4.67 1.13 6.6L12 17.62l-5.91 3.11 1.13-6.6-4.79-4.67 6.62-.96Z"/>',
    chevron: '<path d="m7 10 5 5 5-5"/>',
    calendar: '<rect x="3" y="4.5" width="18" height="16" rx="2"/><path d="M7 2.5v4M17 2.5v4M3 9h18"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
    close: '<path d="m6 6 12 12M18 6 6 18"/>',
    auto: '<path d="M3 10a9 9 0 0 1 15-4l2 2m0-5v5h-5m6 6a9 9 0 0 1-15 4l-2-2m0 5v-5h5"/>',
    check: '<path d="m5 12 4.5 4.5L19 7"/>',
    alert: '<path d="M12 3 2.8 19h18.4Z"/><path d="M12 9v4m0 3.4h.01"/>',
  };
  return `<svg class="icon" aria-hidden="true" viewBox="0 0 24 24">${paths[name] ?? ""}</svg>`;
}

function normalizeQ(value: unknown): number {
  const q = Number(value);
  return Number.isInteger(q) && q >= -1 && q <= 4 ? q : -1;
}

function normalizeDate(value: unknown): string {
  const date = String(value ?? "");
  return /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : "";
}

function shortcutDate(offset: number): string {
  const day = new Date();
  day.setDate(day.getDate() + offset);
  return localDay(day);
}

function args(): void {
  const value = nt.context.args;
  if (!value || typeof value !== "object" || Array.isArray(value)) return;
  const input = value as Record<string, unknown>;
  state.q = normalizeQ(input.q);
  state.folder = typeof input.folder === "string" && input.folder.length > 0 ? input.folder : null;
  state.date = normalizeDate(input.date);
  state.starred = input.starred === true;
}

function render(): void {
  if (!app) return;
  document.documentElement.lang = language() === 'zh' ? 'zh-CN' : 'en';
  const names = quadrantNames();
  const selection = names[state.q] ?? t("自动分类", "Auto classify");
  const folderName = state.folderPending ? t("正在读取文件夹…", "Loading folder…")
    : state.folderLabel || (state.folder ? t("已选择文件夹", "Folder selected") : t("根目录", "Root folder"));
  const dateLabel = state.date || t("选择日期", "Choose date");
  const timeLabel = state.time || t("可选", "Optional");
  const starLabel = state.starred ? t("取消标星", "Unstar task") : t("标为重要", "Star task");
  const placement = state.q === -1 ? t("按星标和截止日期分类", "Uses star and due date") : t("已手动指定", "Set manually");
  const saveLabel = state.submitting ? t("正在添加…", "Adding…")
    : state.createdId ? t("重试关闭", "Retry close") : t("添加事项", "Add task");
  const quadrantCard = (item: typeof QUADRANTS[number]) => `
    <button type="button" class="quadrant-card ${item.tone} ${state.q === item.value ? "is-selected" : ""}"
      data-testid="quadrant-${item.value}" data-q="${item.value}" role="radio" aria-checked="${state.q === item.value}" title="${t(item.hintZh, item.hintEn)}">
      <span class="dot" aria-hidden="true"></span><strong>${names[item.value]}</strong>${state.q === item.value ? icon("check") : ""}
    </button>`;
  const error = app.dataset.error || "";
  app.innerHTML = `
    <section class="add-shell" data-testid="add-shell">
      <div class="field title-field">
        <label class="sr-only" for="task-title">${t("事项标题", "Task title")}</label>
        <input id="task-title" data-testid="task-title" autocomplete="off" maxlength="200" placeholder="${t("准备做什么？", "What needs doing?")}" value="${esc(state.title)}" />
        <button type="button" class="star-button ${state.starred ? "is-on" : ""}" data-testid="star-toggle" aria-pressed="${state.starred}" title="${starLabel}" aria-label="${starLabel}">${icon("star")}</button>
      </div>
      <section class="section" aria-labelledby="quadrant-label">
        <div class="section-head">
          <h2 id="quadrant-label">${t("放入象限", "Place in quadrant")}</h2>
          <span class="selection-label sr-only" data-testid="quadrant-value">${esc(selection)}</span>
          <span>${placement}</span>
        </div>
        <div class="quadrant-grid" role="radiogroup" aria-label="${t("选择象限", "Choose quadrant")}">
          ${QUADRANTS.filter((item) => item.value < 4).map(quadrantCard).join("")}
          <button type="button" class="quadrant-card auto ${state.q === -1 ? "is-selected" : ""}" data-testid="quadrant-auto" data-q="-1" role="radio" aria-checked="${state.q === -1}">
            <span class="auto-icon">${icon("auto")}</span><strong>${t("自动分类", "Auto classify")}</strong>${state.q === -1 ? icon("check") : ""}
          </button>
          ${quadrantCard(QUADRANTS[4])}
        </div>
      </section>
      <section class="section details" aria-label="${t("事项属性", "Task details")}">
        <div class="detail-row">
          <span id="date-label">${t("截止日期", "Due date")}</span>
          <div class="picker">
            <button type="button" class="row-action" data-testid="date-pick" aria-labelledby="date-label date-value">
              <span id="date-value" data-testid="date-value">${esc(dateLabel)}</span>${icon("calendar")}
            </button>
          </div>
        </div>
        <div class="detail-row">
          <span id="time-label">${t("时间", "Time")}</span>
          <div class="picker">
            <button type="button" class="row-action" data-testid="time-pick" aria-labelledby="time-label time-value" ${state.date ? "" : "disabled"}>
              <span id="time-value" data-testid="time-value">${esc(timeLabel)}</span>${state.time ? "" : icon("clock")}
            </button>
            <button type="button" class="clear-action" data-testid="time-clear" title="${t("清除时间", "Clear time")}" aria-label="${t("清除时间", "Clear time")}" ${state.time ? "" : "disabled hidden"}>${icon("close")}</button>
          </div>
        </div>
        <div class="detail-row folder-row">
          <span id="folder-label">${t("文件夹", "Folder")}</span>
          <div class="picker">
            <button type="button" class="row-action" data-testid="folder-pick" aria-labelledby="folder-label folder-value" ${state.folderPending ? "disabled" : ""}>
              <span id="folder-value" data-testid="folder-value" title="${esc(folderName)}">${esc(folderName)}</span>${state.folder ? "" : icon("chevron")}
            </button>
            <button type="button" class="clear-action" data-testid="folder-clear" title="${t("恢复根目录", "Use root folder")}" aria-label="${t("恢复根目录", "Use root folder")}" ${state.folder && !state.folderPending ? "" : "disabled hidden"}>${icon("close")}</button>
          </div>
        </div>
      </section>
      <div class="shortcuts">
        <button type="button" data-day="0" aria-pressed="${state.date === shortcutDate(0)}">${t("今天", "Today")}</button>
        <button type="button" data-day="1" aria-pressed="${state.date === shortcutDate(1)}">${t("明天", "Tomorrow")}</button>
        <button type="button" data-testid="date-clear" aria-pressed="${!state.date}" ${state.date ? "" : "disabled"}>${t("无日期", "No date")}</button>
      </div>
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
  state.folderLabel = "";
  render();
  try {
    const folder = await nt.ui.pickFolder();
    if (request !== folderRequest) return;
    if (folder === null) {
      state.folderPending = false;
      render();
      return;
    }
    state.folder = folder;
    state.folderLabel = "";
    const data = await nt.data();
    if (request !== folderRequest || state.folder !== folder) return;
    state.folderLabel = paths(data).get(folder) ?? t("已选择文件夹", "Folder selected");
  } catch (error) {
    if (request !== folderRequest) return;
    setError(t("无法选择文件夹，请稍后再试。", "Could not choose a folder. Please try again."));
    await toast(errorText(error, "create"));
    return;
  } finally {
    if (request === folderRequest) {
      state.folderPending = false;
      render();
    }
  }
}

async function pickDate(): Promise<void> {
  try {
    const date = await nt.ui.pickDate();
    if (date === null) return;
    state.date = normalizeDate(date);
    if (!state.date) state.time = "";
    render();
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
    render();
  } catch {
    setError(t("无法选择截止时间，请稍后再试。", "Could not choose a due time. Please try again."));
  }
}

function bind(): void {
  const input = document.querySelector<HTMLInputElement>("#task-title");
  input?.addEventListener("input", () => { state.title = input.value; });
  input?.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.isComposing) {
      event.preventDefault();
      void submit();
    }
  });
  document.querySelectorAll<HTMLElement>("[data-q]").forEach((button) => button.addEventListener("click", () => {
    if (state.submitting) return;
    state.q = normalizeQ(button.dataset.q);
    render();
  }));
  document.querySelector<HTMLElement>("[data-testid=star-toggle]")?.addEventListener("click", () => { state.starred = !state.starred; render(); });
  document.querySelector<HTMLElement>("[data-testid=folder-pick]")?.addEventListener("click", () => void pickFolder());
  document.querySelector<HTMLElement>("[data-testid=folder-clear]")?.addEventListener("click", () => { if (!state.folder) return; state.folder = null; state.folderLabel = ""; render(); });
  document.querySelector<HTMLElement>("[data-testid=date-pick]")?.addEventListener("click", () => void pickDate());
  document.querySelectorAll<HTMLElement>("[data-day]").forEach((button) => button.addEventListener("click", () => {
    state.date = shortcutDate(Number(button.dataset.day));
    render();
  }));
  document.querySelector<HTMLElement>("[data-testid=date-clear]")?.addEventListener("click", () => { state.date = ""; state.time = ""; render(); });
  const timeButton = document.querySelector<HTMLElement>("[data-testid=time-pick]");
  timeButton?.addEventListener("click", () => void pickTime(timeButton));
  document.querySelector<HTMLElement>("[data-testid=time-clear]")?.addEventListener("click", () => { state.time = ""; render(); });
  document.querySelector<HTMLElement>("[data-testid=save]")?.addEventListener("click", () => void submit());
  document.querySelector<HTMLElement>("[data-testid=cancel]")?.addEventListener("click", () => void nt.ui.close());
}

function init(): void {
  void initTheme();
  args();
  state.language = nt.context.language === "en" ? "en" : "zh";
  render();
  const initial = state.folder;
  if (initial) void nt.data().then(data => {
    const name = data.folders.find(f => f.id === initial)?.name;
    if (!name || state.folder !== initial) return;
    state.folderLabel = paths(data).get(initial) ?? name;
    const field = app?.querySelector<HTMLElement>('[data-testid=folder-value]');
    if (field) field.title = field.textContent = state.folderLabel;
  }).catch(() => {});
  nt.on("context", (context) => {
    state.language = context.language === "en" ? "en" : "zh";
    render();
  });
  const title = document.querySelector<HTMLInputElement>("#task-title");
  title?.focus();
}

init();
