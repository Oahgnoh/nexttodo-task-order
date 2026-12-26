import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const html = fs.readFileSync(path.join(root, "add.html"), "utf8");
const source = fs.readFileSync(path.join(root, "src", "add.ts"), "utf8");
const choices = fs.readFileSync(path.join(root, "src", "choices.ts"), "utf8");
const shared = fs.readFileSync(path.join(root, "src", "shared.ts"), "utf8");
const css = fs.readFileSync(path.join(root, "src", "add.css"), "utf8");

const selectors = [
  "task-title", "star-toggle",
  "folder-pick", "folder-clear",
  "date-pick", "date-clear", "time-pick", "time-clear", "save", "cancel", "error",
];

test("add dialog is wired as an isolated HTML entry", () => {
  assert.match(html, /<main id="app"/);
  assert.match(html, /<script type="module" src="\.\/src\/add\.ts"><\/script>/);
  assert.doesNotMatch(html, /https?:\/\//);
});

test("stable headless selectors are present", () => {
  for (const selector of selectors) assert.match(source, new RegExp(`data-testid=\\"${selector}\\"`), selector);
  assert.match(source, /placementGrid\(state\.q\)/);
  assert.match(choices, /data-testid="quadrant-\$\{auto \? 'auto' : q\}"/);
});

test("Inbox is an explicit placement when passed by the host", () => {
  assert.match(source, /state\.q = normalizeQ\(input\.q\)/);
  assert.match(source, /Number\.isInteger\(q\) && q >= -1 && q <= 4 \? q : -1/);
  assert.match(choices, /\[0, 1, 2, 3, -1, 4\]/);
});

test("submit uses one task.create and guards duplicate creation", () => {
  assert.match(source, /Extract<PluginOp, \{ op: "task\.create" \}>/);
  assert.match(source, /const id = nt\.id\(\);/);
  assert.match(source, /await nt\.apply\(\[createOp\(id\)\]\);/);
  assert.match(source, /if \(state\.createdId\) return closeCreated\(\);/);
  assert.match(source, /if \(state\.submitting \|\| state\.folderPending\) return;/);
  assert.match(source, /setError\(t\("请先填写事项标题。", "Enter a task title first\."\), 'task-title'\)/);
  assert.match(source, /state\.createdId = id;/);
  assert.match(source, /await nt\.ui\.close\(\{ id: state\.createdId, q: state\.createdQ \?\? -1 \}\);/);
  assert.match(source, /setError\(errorText\(error, "create"\), 'save'\)/);
  assert.match(source, /Retry close/);
  assert.doesNotMatch(source, /nt\.apply\(\[.*storage/);
});

test("explicit quadrants are persisted only after creation", () => {
  assert.match(source, /if \(state\.q >= 0\) \{/);
  assert.match(source, /await nt\.storage\.set\(`q:\$\{id\}`, state\.q\);/);
  assert.match(source, /errorText\(error, \"classify\"\)/);
  assert.match(source, /classificationPending: false/);
  assert.match(source, /state\.classificationPending = true/);
  assert.match(source, /setError\(message, 'save'\)/);
  assert.match(source, /await nt\.storage\.set\(`q:\$\{state\.createdId\}`, state\.createdQ\)/);
});

test("task create keeps folder, due and starred optional", () => {
  assert.match(source, /maxlength="200"/);
  assert.match(source, /if \(state\.folder\) op\.folder_id = state\.folder;/);
  assert.match(source, /if \(state\.date\) op\.due = state\.time/);
  assert.match(source, /if \(state\.starred\) op\.starred = true;/);
  assert.match(source, /state\.folder = null;/);
  assert.match(source, /state\.date = \"\"; state\.time = \"\"/);
  assert.match(source, /state\.folder \? t\("已选择文件夹", "Folder selected"\)/);
  assert.match(source, /paths\(data\)\.get\(folder\)/);
  assert.match(source, /state\.folderPending = true/);
  assert.match(source, /request !== folderRequest/);
});

test("input-method Enter is protected and host pickers are used", () => {
  assert.match(source, /event\.key === \"Enter\" && !event\.isComposing/);
  assert.match(source, /nt\.ui\.pickFolder\(\)/);
  assert.match(source, /nt\.ui\.pickDate\(\)/);
  assert.match(source, /nt\.ui\.pickTime\(\{ at: target, value: state\.time \|\| undefined, optional: true \}\)/);
});

test("title validation survives rerenders and restores keyboard focus", () => {
  assert.match(source, /titleInvalid: boolean/);
  assert.match(source, /aria-invalid=\"\$\{state\.titleInvalid\}\"/);
  assert.match(source, /aria-describedby=\"add-error\"/);
  assert.match(source, /id=\"add-error\"/);
  assert.match(source, /state\.titleInvalid = true;/);
  assert.match(source, /setError\(t\("请先填写事项标题。", "Enter a task title first\."\), 'task-title'\)/);
  assert.match(source, /state\.titleInvalid = false;/);
});

test("async date and time results cannot overwrite newer edits", () => {
  assert.match(source, /let dateRequest = 0;/);
  assert.match(source, /let timeRequest = 0;/);
  assert.match(source, /request !== dateRequest \|\| date === null/);
  assert.match(source, /request !== timeRequest \|\| state\.date !== date \|\| time === null/);
  assert.match(source, /field\.isConnected && state\.date === date/);
});

test("styles use host theme variables and responsive layout", () => {
  assert.match(css, /var\(--nt-primary/);
  assert.match(css, /var\(--nt-surface/);
  assert.match(css, /var\(--nt-text/);
  assert.match(css, /@media \(max-width: 430px\)/);
  assert.match(css, /@media \(min-width: 600px\)/);
  assert.doesNotMatch(css, /#[0-9a-f]{3,8}/i);
});

test("the keyboard reduces the scrollable form rather than hiding the actions", () => {
  assert.match(html, /interactive-widget=resizes-content/);
  assert.match(source, /window\.visualViewport/);
  assert.match(source, /viewport\.addEventListener\(['"]resize['"]/);
  assert.match(css, /\.add-shell\s*\{[^}]*max-height:\s*var\(--visible-height, 100dvh\)/);
  assert.match(css, /\.add-content\s*\{[^}]*overflow-y:\s*auto/);
  assert.match(css, /\.actions\s*\{[^}]*flex:\s*none/);
  assert.match(css, /env\(safe-area-inset-bottom\)/);
});

test("keyboard navigation keeps the selected quadrant visible", () => {
  assert.match(shared, /target\.focus\(\{preventScroll:select\}\);/);
  assert.match(shared, /target\.scrollIntoView\(\{block:'nearest'\}\);/);
});
