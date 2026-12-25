import type { Data } from "@nexttodo/plugin";

export type Item = Data["tasks"][number];
export type Q = 0 | 1 | 2 | 3 | 4;
export type Criteria = {
  range: "all" | "today" | "week" | "none";
  folder: string;
  sort: "due" | "new" | "star";
  starOnly: boolean;
  done: boolean;
  days: number;
  undatedInbox: boolean;
};

/** Number of rows shown before a collapsed bucket offers an expand action. */
export function collapsedLimit(q: Q): number {
  return q === 4 ? 6 : 10;
}

/** Whether an item index is hidden by the default collapsed view. */
export function isCollapsed(index: number, q: Q, selection: Q | null): boolean {
  return selection !== q && index >= collapsedLimit(q);
}

const DAY_MS = 86_400_000;
const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Return a local calendar date in the form YYYY-MM-DD. */
export function localDay(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** Parse a YYYY-MM-DD value to a UTC day number, rejecting rollover dates. */
function dayNumber(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const match = DAY_RE.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utc = Date.UTC(year, month - 1, day);
  const check = new Date(utc);
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
  return Math.floor(utc / DAY_MS);
}

function dueDay(item: Item): number | null {
  return dayNumber(item.due?.date);
}

function isDone(item: Item): boolean {
  return item.status === "done" || item.done_at !== null && item.done_at !== undefined;
}

function timestampDay(timestamp: unknown): string | null {
  if (typeof timestamp !== "number" || !Number.isFinite(timestamp)) return null;
  // API timestamps are milliseconds. Accept seconds too so imported test/legacy data is harmless.
  const milliseconds = Math.abs(timestamp) < 100_000_000_000 ? timestamp * 1000 : timestamp;
  const date = new Date(milliseconds);
  return Number.isNaN(date.getTime()) ? null : localDay(date);
}

function doneToday(item: Item, today: string, completionDays: ReadonlySet<string>): boolean {
  if (completionDays.has(item.id)) return true;
  return timestampDay(item.done_at) === today;
}

/**
 * Assign a task to an Eisenhower quadrant.
 * A star means important; an overdue/today/task-within-days due date means urgent.
 */
export function assign(item: Item, today: string, days: number, undatedInbox: boolean): Q {
  const important = item.starred === true;
  const due = dueDay(item);
  if (!important && due === null && undatedInbox) return 4;

  const todayNumber = dayNumber(today);
  const windowDays = Number.isFinite(days) ? Math.max(1, Math.floor(days)) : 1;
  // Invalid `today` cannot make a future date urgent; an invalid/missing due is simply undated.
  const urgent = due !== null && todayNumber !== null && due <= todayNumber + windowDays - 1;
  if (important) return urgent ? 0 : 1;
  return urgent ? 2 : 3;
}

function hiddenFolderIds(data: Data): ReadonlySet<string> {
  const hiddenRoots = new Set<string>();
  for (const folder of data.folders ?? []) {
    if (folder.plugin?.access === "hidden") hiddenRoots.add(folder.id);
  }
  if (!hiddenRoots.size) return hiddenRoots;

  const children = new Map<string | null, string[]>();
  for (const folder of data.folders ?? []) {
    const list = children.get(folder.parent_id) ?? [];
    list.push(folder.id);
    children.set(folder.parent_id, list);
  }
  const hidden = new Set<string>();
  const queue = [...hiddenRoots];
  while (queue.length) {
    const id = queue.pop()!;
    if (hidden.has(id)) continue;
    hidden.add(id);
    for (const child of children.get(id) ?? []) queue.push(child);
  }
  return hidden;
}

function folderScope(data: Data, selected: string): ReadonlySet<string> | null {
  if (!selected || selected === "root") return selected === "root" ? new Set() : null;
  const byParent = new Map<string | null, string[]>();
  for (const folder of data.folders ?? []) {
    const list = byParent.get(folder.parent_id) ?? [];
    list.push(folder.id);
    byParent.set(folder.parent_id, list);
  }
  const scope = new Set<string>();
  const queue = [selected];
  while (queue.length) {
    const id = queue.pop()!;
    if (scope.has(id)) continue;
    scope.add(id);
    for (const child of byParent.get(id) ?? []) queue.push(child);
  }
  return scope;
}

function inFolder(item: Item, selected: string, scope: ReadonlySet<string> | null): boolean {
  if (!selected) return true;
  if (selected === "root") return item.folder_id === null;
  return item.folder_id !== null && scope?.has(item.folder_id) === true;
}

function rangeMatches(item: Item, criteria: Criteria, today: string): boolean {
  const due = dueDay(item);
  if (criteria.range === "all") return true;
  if (criteria.range === "none") return due === null;
  if (due === null) return false;
  const todayNumber = dayNumber(today);
  if (todayNumber === null) return false;
  if (criteria.range === "today") return due <= todayNumber;
  return due <= todayNumber + 6;
}

function dueSortValue(item: Item): [number, string] {
  const due = dueDay(item);
  const time = typeof item.due?.time === "string" && /^\d{2}:\d{2}$/.test(item.due.time)
    ? item.due.time : "99:99";
  return [due ?? Number.POSITIVE_INFINITY, time];
}

function compareItems(a: Item, b: Item, sort: Criteria["sort"], order: ReadonlyMap<string, number>): number {
  const doneOrder = Number(isDone(a)) - Number(isDone(b));
  if (doneOrder) return doneOrder;
  if (sort === "new") {
    const created = Number(b.created_at ?? 0) - Number(a.created_at ?? 0);
    if (created) return created;
  } else if (sort === "star") {
    const starred = Number(b.starred === true) - Number(a.starred === true);
    if (starred) return starred;
  } else {
    const [aDay, aTime] = dueSortValue(a);
    const [bDay, bTime] = dueSortValue(b);
    if (aDay !== bDay) return aDay - bDay;
    if (aTime !== bTime) return aTime.localeCompare(bTime);
  }
  return (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0);
}

/**
 * Filter, classify and sort all visible tasks into five quadrant buckets.
 * The function never mutates `data`, its task objects, or the override map.
 */
export function group(
  data: Data,
  overrides: ReadonlyMap<string, Q>,
  criteria: Criteria,
  today: string,
): { groups: Item[][]; counts: number[]; total: number; completed: number } {
  const groups: Item[][] = [[], [], [], [], []];
  const counts = [0, 0, 0, 0, 0];
  const hidden = hiddenFolderIds(data);
  const scope = folderScope(data, criteria.folder);
  const completionDays = new Set<string>();
  for (const completion of data.completions ?? []) {
    if (completion.deleted || completion.done !== today) continue;
    completionDays.add(completion.task_id);
  }

  const order = new Map<string, number>();
  (data.tasks ?? []).forEach((item, index) => order.set(item.id, index));

  let total = 0, completed = 0;
  for (const item of data.tasks ?? []) {
    if (item.dropped || item.status === "dropped" || item.paused || item.status === "paused") continue;
    if (item.folder_id !== null && hidden.has(item.folder_id)) continue;
    if (!inFolder(item, criteria.folder, scope)) continue;
    const done = isDone(item);
    if (done && !doneToday(item, today, completionDays)) continue;
    if (criteria.starOnly && item.starred !== true) continue;
    if (!rangeMatches(item, criteria, today)) continue;

    const override = overrides.get(item.id);
    const q: Q = override !== undefined && override >= 0 && override <= 4 && Number.isInteger(override)
      ? override
      : assign(item, today, criteria.days, criteria.undatedInbox);
    // Hiding the finished rows must not reset the progress ring.
    if (q !== 4) {
      total++;
      if (done) completed++;
    }
    if (!done || criteria.done) groups[q].push(item);
    if (!done) counts[q] += 1;
  }

  for (const bucket of groups) bucket.sort((a, b) => compareItems(a, b, criteria.sort, order));
  return { groups, counts, total, completed };
}

/** List view uses the matrix's filtered items with a single global sort order. */
export function listItems(data: Data, groups: Item[][], sort: Criteria['sort']): Item[] {
  const order = new Map(data.tasks.map((t, i) => [t.id, i]));
  return groups.flat().sort((a, b) => compareItems(a, b, sort, order));
}

/** Folder shortcuts count open tasks in each subtree regardless of current filters. */
export function folderCounts(data: Data, visible: ReadonlyMap<string, string>) {
  const parents = new Map(data.folders.map(f => [f.id, f.parent_id]));
  const direct = new Map<string, number>();
  for (const item of data.tasks) {
    if (isDone(item) || item.dropped || item.paused || item.status === 'dropped' || item.status === 'paused') continue;
    if (item.folder_id) direct.set(item.folder_id, (direct.get(item.folder_id) ?? 0) + 1);
  }
  const counts = new Map<string, number>();
  for (const [id, n] of direct) {
    // paths() excludes hidden subtrees and cycles.
    for (let f: string | null | undefined = id; f && visible.has(f); f = parents.get(f)) {
      counts.set(f, (counts.get(f) ?? 0) + n);
    }
  }
  return counts;
}
