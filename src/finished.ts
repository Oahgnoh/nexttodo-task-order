import type { View } from './view';
import { tr } from './shared';

// NextTodo owns the dialog shell; the separate page renders its content and returns a task ID.
export async function openFinished(view: View) {
  const result = await nt.ui.dialog('finished', {
    title: tr('今日完成', 'Done today'),
    args: { filter: { ...view.filter } },
  });
  if (!result || typeof result !== 'object' || Array.isArray(result)) return;
  const id = (result as { id?: unknown }).id;
  if (typeof id === 'string' && id) await nt.ui.open(id);
}
