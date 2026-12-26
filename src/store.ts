import type { Data, Nt } from '@nexttodo/plugin';
import type { Q, Item } from './model';

export type Rules = { days: number; undatedInbox: boolean };
export const ruleKey = 'rules';
export const keyFor = (id: string) => `q:${id}`;

export function readRules(value: unknown): Rules {
  const { days, undatedInbox } = (value || {}) as Partial<Rules>;
  return {
    days: typeof days === 'number' && Number.isInteger(days) && days >= 1 && days <= 30 ? days : 1,
    undatedInbox: undatedInbox !== false,
  };
}

export async function readBoard(host: Pick<Nt, 'data' | 'storage'>, cached?: ReadonlyMap<string, Q>) {
  const [data, keys, settings] = await Promise.all([
    host.data(), host.storage.keys(), host.storage.get(ruleKey),
  ]);
  const stored = new Set(keys);
  const ids: string[] = [];
  const pinned = new Map<string, Q>();
  for (const { id } of data.tasks) {
    if (!stored.has(keyFor(id))) continue;
    const previous = cached?.get(id);
    if (previous === undefined) ids.push(id);
    else pinned.set(id, previous);
  }
  // Bound outstanding iframe calls. Don't erase missing IDs: a permission scope can hide a task.
  for (let i = 0; i < ids.length; i += 16) {
    await Promise.all(ids.slice(i, i + 16).map(async id => {
      const q = await host.storage.get(keyFor(id));
      if (typeof q === 'number' && Number.isInteger(q) && q >= 0 && q <= 4) pinned.set(id, q as Q);
    }));
  }
  return { data, pinned, rules: readRules(settings) };
}

export function setPin(storage: Nt['storage'], id: string, value: Q | undefined) {
  return value === undefined ? storage.remove(keyFor(id)) : storage.set(keyFor(id), value);
}

export function markDone(host: Pick<Nt, 'apply'>, t: Item, day: string) {
  const done = t.status !== 'done' && t.done_at == null;
  const occurrence = done && t.due?.repeat ? {
    due: t.due.date, completions: t.completions?.count ?? 0,
  } : undefined;
  return host.apply([{ op: 'task.update', id: t.id, done,
    ...(occurrence ? { today: day, occurrence } : {}),
  }]);
}

// Render full paths in the picker, disambiguating folders with identical names.
export function paths(data: Data) {
  const folders = new Map(data.folders.map(f => [f.id, f]));
  const result = new Map<string, string>();
  for (const f of data.folders) {
    const names: string[] = [];
    const seen = new Set<string>();
    let current = folders.get(f.id);
    while (current && !seen.has(current.id) && current.plugin?.access !== 'hidden') {
      seen.add(current.id);
      names.push(current.name);
      current = current.parent_id ? folders.get(current.parent_id) : undefined;
    }
    if (!current) result.set(f.id, names.reverse().join(' / '));
  }
  return result;
}
