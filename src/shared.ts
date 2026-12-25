export const tr = (zh: string, en: string) => nt.context.language === 'zh' ? zh : en;

// Indices are the saved quadrant IDs, shared by the board, menus and add dialog.
export const quadrantNames = () => [
  tr('立即处理', 'Do now'), tr('计划安排', 'Plan'), tr('尽快协调', 'Coordinate'),
  tr('暂时搁置', 'Later'), tr('待分配', 'Inbox'),
];

export function localize() {
  document.documentElement.lang = tr('zh-CN', 'en');
}

/** A single Tab stop per choice group; arrow keys select as well as focus. */
export function navigateChoices(event: KeyboardEvent, current: HTMLButtonElement, columns?: number) {
  if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const buttons = [...current.parentElement!.querySelectorAll('button')];
  const index = buttons.indexOf(current);
  let next: number;
  switch (event.key) {
    case 'Home': next = 0; break;
    case 'End': next = buttons.length - 1; break;
    case 'ArrowLeft': next = index - 1; break;
    case 'ArrowRight': next = index + 1; break;
    case 'ArrowUp': if (!columns) return; next = index - columns; break;
    case 'ArrowDown': if (!columns) return; next = index + columns; break;
    default: return;
  }
  event.preventDefault();
  const target = buttons[(next + buttons.length) % buttons.length];
  target.focus({preventScroll:true});
  target.click();
}

export function escape(text: string) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

export function problem(error: unknown) {
  switch ((error as { code?: string } | null)?.code) {
    case 'forbidden': return tr('没有操作权限，请检查共享文件夹或插件的授权范围。', 'Check shared folder permissions and the plugin’s access scope.');
    case 'too_fast': return tr('操作太频繁，请稍后重试。', 'Too many changes. Try again in a moment.');
    case 'not_found': case 'conflict': return tr('事项已发生变化，请刷新后重试。', 'This task has changed. Refresh and try again.');
    default: return tr('操作未成功，请重试。', 'Could not finish. Please try again.');
  }
}
