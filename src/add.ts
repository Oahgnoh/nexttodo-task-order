import "./add.css";
import type { PluginOp } from "@nexttodo/plugin";

const QUADRANTS = [
  { value: 0, zh: "立即处理", en: "Do now", hintZh: "重要且紧急", hintEn: "Important and urgent", tone: "urgent" },
  { value: 1, zh: "计划安排", en: "Plan", hintZh: "重要不紧急", hintEn: "Important, not urgent", tone: "important" },
  { value: 2, zh: "委托他人", en: "Delegate", hintZh: "紧急不重要", hintEn: "Urgent, not important", tone: "delegate" },
  { value: 3, zh: "暂时搁置", en: "Later", hintZh: "不重要不紧急", hintEn: "Not important, not urgent", tone: "later" },
  { value: 4, zh: "待分配", en: "Inbox", hintZh: "稍后再决定", hintEn: "Decide later", tone: "unassigned" },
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
  createdId: string | null;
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
  createdId: null,
};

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
    folder: '<path d="M3 7.5a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>',
    calendar: '<rect x="3" y="4.5" width="18" height="16" rx="2"/><path d="M7 2.5v4M17 2.5v4M3 9h18"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
    close: '<path d="m6 6 12 12M18 6 6 18"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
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

function args(): void {
  const value = nt.context.args;
  if (!value || typeof value !== "object" || Array.isArray(value)) return;
  const input = value as Record<string, unknown>;
  state.q = normalizeQ(input.q);
  state.folder = typeof input.folder === "string" && input.folder.length > 0 ? input.folder : null;
  state.date = normalizeDate(input.date);
  state.starred = input.starred === true;
}

function selectedLabel(item: { zh: string; en: string }): string {
  return language() === "en" ? item.en : item.zh;
}

function selectedQuadrant(): string {
  if (state.q === -1) return t("自动分类", "Auto classify");
  const item = QUADRANTS.find((quadrant) => quadrant.value === state.q);
  return item ? selectedLabel(item) : t("自动分类", "Auto classify");
}

function render(): void {
  if (!app) return;
  document.documentElement.lang = language() === 'zh' ? 'zh-CN' : 'en';
  const folderName = state.folderLabel || (state.folder ? t("已选择文件夹", "Folder selected") : t("根目录", "Root folder"));
  const dateLabel = state.date || t("选择截止日期", "Choose due date");
  const timeLabel = state.time || t("添加时间（可选）", "Add time (optional)");
  const saveLabel = state.submitting ? t("正在添加…", "Adding…") : t("添加事项", "Add task");
  const error = app.dataset.error || "";
  app.innerHTML = `
    <section class="add-shell" data-testid="add-shell">
      <div class="field title-field">
        <label class="sr-only" for="task-title">${t("事项标题", "Task title")}</label>
        <input id="task-title" data-testid="task-title" autocomplete="off" maxlength="200" placeholder="${t("要做什么？", "What needs doing?")}" value="${esc(state.title)}" />
        <button type="button" class="star-button ${state.starred ? "is-on" : ""}" data-testid="star-toggle" aria-pressed="${state.starred}" title="${t("标星", "Star task")}">${icon("star")}<span class="sr-only">${t("标星", "Star task")}</span></button>
      </div>
      <section class="section" aria-labelledby="quadrant-label">
        <div class="section-head"><h2 id="quadrant-label">${t("放入象限", "Place in quadrant")}</h2><span class="selection-label" data-testid="quadrant-value">${esc(selectedQuadrant())}</span></div>
        <div class="quadrant-grid" role="radiogroup" aria-label="${t("选择象限", "Choose quadrant")}">
          <button type="button" class="quadrant-card auto ${state.q === -1 ? "is-selected" : ""}" data-testid="quadrant-auto" data-q="-1" role="radio" aria-checked="${state.q === -1}">
            <span class="quadrant-icon auto-icon">${icon("plus")}</span><span class="quadrant-copy"><strong>${t("自动分类", "Auto classify")}</strong><small>${t("根据星标和截止时间建议", "Suggest from star and due date")}</small></span>${state.q === -1 ? icon("check") : ""}
          </button>
          ${QUADRANTS.map((item) => `<button type="button" class="quadrant-card ${item.tone} ${state.q === item.value ? "is-selected" : ""}" data-testid="quadrant-${item.value}" data-q="${item.value}" role="radio" aria-checked="${state.q === item.value}"><span class="quadrant-icon">${item.value === 4 ? icon("plus") : `<span class="number">${item.value + 1}</span>`}</span><span class="quadrant-copy"><strong>${selectedLabel(item)}</strong><small>${language() === "en" ? item.hintEn : item.hintZh}</small></span>${state.q === item.value ? icon("check") : ""}</button>`).join("")}
        </div>
      </section>
      <section class="section details" aria-label="${t("事项属性", "Task details")}">
        <div class="detail-row">
          <span class="detail-icon">${icon("folder")}</span><div class="detail-copy"><strong>${t("文件夹", "Folder")}</strong><small data-testid="folder-value">${esc(folderName)}</small></div>
          <button type="button" class="row-action" data-testid="folder-pick">${t("选择", "Choose")}</button>
          <button type="button" class="clear-action" data-testid="folder-clear" ${state.folder ? "" : "disabled"}>${t("根目录", "Root")}</button>
        </div>
        <div class="detail-row">
          <span class="detail-icon">${icon("calendar")}</span><div class="detail-copy"><strong>${t("截止日期", "Due date")}</strong><small data-testid="date-value">${esc(dateLabel)}</small></div>
          <button type="button" class="row-action" data-testid="date-pick">${t("选择", "Choose")}</button>
          <button type="button" class="clear-action" data-testid="date-clear" ${state.date ? "" : "disabled"}>${t("清除", "Clear")}</button>
        </div>
        <div class="detail-row ${state.date ? "" : "is-disabled"}">
          <span class="detail-icon">${icon("clock")}</span><div class="detail-copy"><strong>${t("截止时间", "Due time")}</strong><small data-testid="time-value">${esc(timeLabel)}</small></div>
          <button type="button" class="row-action" data-testid="time-pick" ${state.date ? "" : "disabled"}>${t("选择", "Choose")}</button>
          <button type="button" class="clear-action" data-testid="time-clear" ${state.time ? "" : "disabled"}>${t("清除", "Clear")}</button>
        </div>
      </section>
      <p class="error" data-testid="error" role="alert" ${error ? "" : "hidden"}>${error ? `${icon("alert")}<span>${esc(error)}</span>` : ""}</p>
      <footer class="actions"><button type="button" class="secondary" data-testid="cancel">${t("取消", "Cancel")}</button><button type="button" class="primary" data-testid="save" ${state.submitting ? "disabled aria-busy=\"true\"" : ""}>${saveLabel}</button></footer>
    </section>`;
  if (state.submitting) {
    app.querySelectorAll<HTMLInputElement | HTMLButtonElement>('input,button').forEach(el => { el.disabled = true; });
  } else bind();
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
  if (state.submitting || state.createdId) return;
  const input = document.querySelector<HTMLInputElement>("#task-title");
  state.title = input?.value.trim() ?? state.title.trim();
  if (!state.title) {
    setError(t("请先填写事项标题。", "Enter a task title first."));
    input?.focus();
    return;
  }
  if ([...state.title].length > 200) {
    setError(t("标题不能超过 200 个字。", "The title must be 200 characters or fewer."));
    input?.focus();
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
  if (state.q >= 0) {
    try {
      await nt.storage.set(`q:${id}`, state.q);
    } catch (error) {
      state.submitting = false;
      const message = errorText(error, "classify");
      await toast(message);
      try {
        await nt.ui.close({ id, q: -1 });
      } catch {
        setError(message);
      }
      return;
    }
  }
  try {
    await nt.ui.close({ id, q: finalQ });
  } catch (error) {
    state.submitting = false;
    setError(t("事项已添加，但无法关闭窗口。", "Task added, but the dialog could not close."));
    await toast(errorText(error, "create"));
  }
}

async function pickFolder(): Promise<void> {
  try {
    const folder = await nt.ui.pickFolder();
    if (folder === null) return;
    state.folder = folder;
    state.folderLabel = "";
    try {
      const data = await nt.data();
      state.folderLabel = data.folders.find((item) => item.id === folder)?.name ?? t("已选择文件夹", "Folder selected");
    } catch { state.folderLabel = t("已选择文件夹", "Folder selected"); }
    render();
  } catch (error) {
    setError(t("无法选择文件夹，请稍后再试。", "Could not choose a folder. Please try again."));
    await toast(errorText(error, "create"));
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
  document.querySelector<HTMLElement>("[data-testid=date-clear]")?.addEventListener("click", () => { state.date = ""; state.time = ""; render(); });
  const timeButton = document.querySelector<HTMLElement>("[data-testid=time-pick]");
  timeButton?.addEventListener("click", () => void pickTime(timeButton));
  document.querySelector<HTMLElement>("[data-testid=time-clear]")?.addEventListener("click", () => { state.time = ""; render(); });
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
    state.folderLabel = name;
    const field = app?.querySelector('[data-testid=folder-value]');
    if (field) field.textContent = name;
  }).catch(() => {});
  nt.on("context", (context) => {
    state.language = context.language === "en" ? "en" : "zh";
    render();
  });
  const title = document.querySelector<HTMLInputElement>("#task-title");
  title?.focus();
}

init();
