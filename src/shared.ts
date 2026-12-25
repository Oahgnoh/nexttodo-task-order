export const tr = (zh: string, en: string) => nt.context.language === 'zh' ? zh : en;

// Indices are the saved quadrant IDs, shared by the board, menus and add dialog.
export const quadrantNames = () => [
  tr('立即处理', 'Do now'), tr('计划安排', 'Plan'), tr('尽快协调', 'Coordinate'),
  tr('暂时搁置', 'Later'), tr('待分配', 'Inbox'),
];

export function localize() {
  document.documentElement.lang = tr('zh-CN', 'en');
  document.documentElement.classList.toggle('host-dark', nt.context.theme.dark);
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
