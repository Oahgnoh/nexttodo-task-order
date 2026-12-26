import test from "node:test";
import assert from "node:assert/strict";
import { assign, group, collapsedLimit, overviewLimit, localDay } from "../src/model.ts";

const TODAY = "2026-12-26";
const base = {
  number: 0,
  title: "task",
  description: "",
  done_at: null,
  dropped: false,
  paused: false,
  starred: false,
  start: null,
  due: null,
  sort_key: "a",
  assignees: [],
  created_at: 0,
  updated_at: 0,
  created_by: "user",
  updated_by: "user",
  created_via: null,
  updated_via: null,
  status: "ready",
};

function item(id, patch = {}) {
  return { ...base, id, number: Number(id.replace(/\D/g, "")) || 0, title: id, ...patch };
}
function due(date, time) {
  return time ? { date, time } : { date };
}
function data(tasks, folders = [], completions = []) {
  return { user: "u", folders, tasks, dependencies: [], completions, shares: [], people: [], attachments: [] };
}
function criteria(patch = {}) {
  return {
    range: "all",
    folder: "",
    sort: "due",
    starOnly: false,
    done: false,
    days: 1,
    undatedInbox: true,
    ...patch,
  };
}
function ids(items) {
  return items.map((task) => task.id);
}

test("localDay uses local calendar components", () => {
  const date = new Date(2026, 11, 26, 23, 59, 58);
  assert.equal(localDay(date), "2026-12-26");
});

test("overview reserves space for both rows, adapts to density and respects larger fonts", () => {
  assert.equal(overviewLimit(360, false, 16), 1);
  assert.equal(overviewLimit(760, false, 16), 3);
  assert.ok(overviewLimit(760, true, 16) > 3);
  assert.ok(overviewLimit(760, false, 22) < 3);
  assert.ok(overviewLimit(1100, false, 16) > 3);
  assert.equal(overviewLimit(2000, true, 16), 10);
});

test("the 11th quadrant row and 7th inbox row are recognized as collapsed", () => {
  const plan = Array.from({ length: 11 }, (_, index) => item(`plan-${index}`, {
    due: due(`2027-01-${String(index + 1).padStart(2, "0")}`),
  }));
  const inbox = Array.from({ length: 7 }, (_, index) => item(`inbox-${index}`));
  const result = group(data([...plan, ...inbox]), new Map(), criteria(), TODAY);
  const planIndex = result.groups[3].findIndex((task) => task.id === "plan-10");
  const inboxIndex = result.groups[4].findIndex((task) => task.id === "inbox-6");
  assert.equal(planIndex, 10);
  assert.equal(inboxIndex, 6);
  assert.ok(planIndex >= collapsedLimit(3, 10));
  assert.ok(inboxIndex >= collapsedLimit(4, 10));
});

test("assign maps importance, urgency, and undated inbox", () => {
  assert.equal(assign(item("star-today", { starred: true, due: due(TODAY) }), TODAY, 1, true), 0);
  assert.equal(assign(item("star-future", { starred: true, due: due("2026-12-29") }), TODAY, 1, true), 1);
  assert.equal(assign(item("urgent", { due: due("2026-12-25") }), TODAY, 1, true), 2);
  assert.equal(assign(item("normal", { due: due("2026-12-27") }), TODAY, 1, true), 3);
  assert.equal(assign(item("within-three", { due: due("2026-12-28") }), TODAY, 3, true), 2);
  assert.equal(assign(item("no-date-inbox"), TODAY, 1, true), 4);
  assert.equal(assign(item("no-date-board"), TODAY, 1, false), 3);
  assert.equal(assign(item("tomorrow-with-days-one", { due: due("2026-12-27") }), TODAY, 1, true), 3);
});

test("group filters, classifies, counts, and excludes old completed rows", () => {
  const todayDoneAt = new Date(2026, 11, 26, 11, 30).getTime();
  const oldDoneAt = new Date(2026, 11, 25, 11, 30).getTime();
  const folders = [
    { id: "work", parent_id: null, plugin: undefined },
    { id: "work-child", parent_id: "work", plugin: undefined },
    { id: "hidden", parent_id: null, plugin: { id: "other/plugin", access: "hidden" } },
    { id: "hidden-child", parent_id: "hidden", plugin: undefined },
  ];
  const tasks = [
    item("q0", { starred: true, due: due(TODAY), folder_id: "work", created_at: 1 }),
    item("q1", { starred: true, due: due("2027-01-10"), folder_id: "work", created_at: 2 }),
    item("q2", { due: due("2026-12-20"), folder_id: "work-child", created_at: 3 }),
    item("q3", { due: due("2027-01-15"), folder_id: "work", created_at: 4 }),
    item("q4", { folder_id: "work", created_at: 5 }),
    item("done-today", { status: "done", done_at: todayDoneAt, due: due("2026-12-01"), folder_id: "work", created_at: 6 }),
    item("done-old", { status: "done", done_at: oldDoneAt, due: due(TODAY), folder_id: "work", created_at: 7 }),
    item("paused", { paused: true, due: due(TODAY), folder_id: "work" }),
    item("dropped", { dropped: true, due: due(TODAY), folder_id: "work" }),
    item("hidden-root", { due: due(TODAY), folder_id: "hidden" }),
    item("hidden-child", { due: due(TODAY), folder_id: "hidden-child" }),
    item("waiting", { status: "waiting", due: due("2027-02-01"), folder_id: "work" }),
  ];
  const result = group(data(tasks, folders), new Map(), criteria({ done: true }), TODAY);
  assert.deepEqual(result.groups.map(ids), [["q0"], ["q1"], ["q2", "done-today"], ["q3", "waiting"], ["q4"]]);
  assert.deepEqual(result.counts, [1, 1, 1, 2, 1]);
  assert.equal(result.total, 7);
  assert.equal(result.completed, 1);
  const hidden = group(data(tasks, folders), new Map(), criteria(), TODAY);
  assert.equal(hidden.completed, 1);
  assert.equal(hidden.total, result.total);
  assert.deepEqual(ids(hidden.groups[2]), ["q2"]);
});

test("completed completion records use the selected day and overrides win", () => {
  const tasks = [
    item("record-done", { status: "done", due: due("2026-01-01"), created_at: 1 }),
    item("override-zero", { due: due("2027-01-20"), created_at: 2 }),
    item("override-four", { starred: true, due: due(TODAY), created_at: 3 }),
  ];
  const result = group(
    data(tasks, [], [{ task_id: "record-done", done: TODAY, due: "2026-01-01", again: 0 }]),
    new Map([["override-zero", 0], ["override-four", 4]]),
    criteria({ done: true }),
    TODAY,
  );
  assert.deepEqual(result.groups.map(ids), [["override-zero"], [], ["record-done"], [], ["override-four"]]);
  assert.equal(result.total, 3);
  assert.equal(result.completed, 1);
});

test("the daily list counts each finished task once, including Inbox, independently of board filters", () => {
  const done = { status: 'done', done_at: new Date(2026, 11, 26, 9).getTime() };
  const tasks = [item('inbox', done), item('pinned', {...done, starred:true}),
    item('open', {starred:true}), item('hidden', {...done, folder_id:'private'}),
    item('old', {status:'done'}), item('paused', {...done, paused:true}),
    item('repeat', {completions:{count:1, last:TODAY}})];
  const snapshot = data(tasks, [{id:'private',plugin:{access:'hidden'}}],
    ['inbox','pinned','repeat'].map(task_id => ({task_id,done:TODAY})));
  const pins = new Map([['pinned',4]]);
  const all = group(snapshot, pins, criteria({done:true}), TODAY);
  assert.deepEqual(ids(all.groups[4]), ['repeat','inbox','pinned']);
  assert.deepEqual(all.finished.map(ids), [[],[],[],[],['inbox','pinned']]);
  assert.deepEqual([all.todayCount, all.allTotal, all.completed, all.total], [2,4,2,4]);
  const filtered = group(snapshot, pins, criteria({starOnly:true}), TODAY);
  assert.deepEqual(filtered.finished, all.finished);
  assert.deepEqual([filtered.todayCount, filtered.allTotal, filtered.completed, filtered.total], [2,4,1,2]);
  const empty = group(snapshot, pins, criteria({range:'today'}), TODAY);
  assert.deepEqual([empty.todayCount, empty.total], [2,0]);
});

test("folder scope includes descendants, root is direct-only, and hidden descendants stay excluded", () => {
  const folders = [
    { id: "p", parent_id: null, plugin: undefined },
    { id: "c", parent_id: "p", plugin: undefined },
    { id: "h", parent_id: null, plugin: { id: "other", access: "hidden" } },
    { id: "hc", parent_id: "h", plugin: undefined },
  ];
  const tasks = [
    item("parent", { folder_id: "p" }),
    item("child", { folder_id: "c" }),
    item("root", { folder_id: null }),
    item("hidden", { folder_id: "h" }),
    item("hidden-child", { folder_id: "hc" }),
  ];
  const all = data(tasks, folders);
  assert.deepEqual(ids(group(all, new Map(), criteria(), TODAY).groups.flat()), ["parent", "child", "root"]);
  assert.deepEqual(ids(group(all, new Map(), criteria({ folder: "p" }), TODAY).groups.flat()), ["parent", "child"]);
  assert.deepEqual(ids(group(all, new Map(), criteria({ folder: "root" }), TODAY).groups.flat()), ["root"]);
});

test("range and sort criteria are deterministic", () => {
  const tasks = [
    item("late", { due: due("2026-12-20"), created_at: 1 }),
    item("today", { due: due(TODAY, "09:00"), created_at: 2 }),
    item("week", { due: due("2026-12-30"), created_at: 3 }),
    item("later", { due: due("2027-01-10"), created_at: 4 }),
    item("undated", { created_at: 5 }),
  ];
  const all = data(tasks);
  assert.deepEqual(ids(group(all, new Map(), criteria({ range: "today" }), TODAY).groups.flat()), ["late", "today"]);
  assert.deepEqual(ids(group(all, new Map(), criteria({ range: "week" }), TODAY).groups.flat()), ["late", "today", "week"]);
  assert.deepEqual(ids(group(all, new Map(), criteria({ range: "none" }), TODAY).groups.flat()), ["undated"]);
  assert.deepEqual(ids(group(all, new Map(), criteria({ sort: "new" }), TODAY).groups.flat()), ["today", "late", "later", "week", "undated"]);
  assert.deepEqual(ids(group(all, new Map(), criteria({ sort: "star" }), TODAY).groups.flat()), ["late", "today", "week", "later", "undated"]);
});

test("due sorting puts timed tasks before missing or blank times", () => {
  const tasks = [
    item("blank", { due: due(TODAY, "") }),
    item("untimed", { due: due(TODAY) }),
    item("late-time", { due: due(TODAY, "23:00") }),
    item("early-time", { due: due(TODAY, "08:00") }),
  ];
  assert.deepEqual(ids(group(data(tasks), new Map(), criteria(), TODAY).groups.flat()),
    ["early-time", "late-time", "blank", "untimed"]);
});
