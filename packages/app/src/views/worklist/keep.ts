/**
 * How each view of the work list is drawn, kept as the reader's own
 * (VAN-5073): a choice goes in their preferences under the list's place and
 * the view, and shows at once, before the page is read again.
 */
import { useSyncExternalStore } from 'react';
import type { ViewDisplay } from '../../../../hub/src/prefs/display.ts';
import type { Kept } from '../../../../hub/src/web/orchestrate-page-model.ts';
import { get, send } from '../../lib/api.ts';
import type { MineByView } from './model.ts';

type ByPlace = Readonly<Record<string, unknown>>;
const NAME = 'display.list';
const slot = (k: Kept, view: string): string => `${k.place}@${view}`;

/** Choices made since the page was read, by place and view; nothing for one put back. */
let since: ReadonlyMap<string, ViewDisplay | undefined> = new Map();
const listeners = new Set<() => void>();

/** One write at a time, so two quick choices never undo each other. */
let last: Promise<unknown> = Promise.resolve();
function write(change: (prefs: ByPlace) => ByPlace): Promise<unknown> {
  last = last
    .catch(() => undefined)
    .then(() => get<{ readonly prefs?: ByPlace }>('/api/v1/me/prefs'))
    .then((r) => send('PUT', '/api/v1/me/prefs', change(r.prefs ?? {})));
  return last;
}
const at = (prefs: ByPlace, name: string): Record<string, unknown> => ({ ...((prefs[name] as ByPlace | undefined) ?? {}) });

/** Keeps a choice for a view, over what is kept of it already, or lets all of it go. */
export function keep(k: Kept, view: string, change: ViewDisplay | undefined, had: ViewDisplay | undefined): Promise<unknown> {
  const next = change && { ...had, ...change };
  since = new Map([...since, [slot(k, view), next]]);
  for (const l of listeners) l();
  return write((prefs) => {
    const { [slot(k, view)]: _was, ...rest } = at(prefs, NAME);
    return { [NAME]: next ? { ...rest, [slot(k, view)]: next } : rest };
  });
}

/** Remembers that the reader left the board for the list, so the place opens on it next. */
export const rememberList = (k: Kept): Promise<unknown> => write((prefs) => ({ 'display.view': { ...at(prefs, 'display.view'), [k.place]: 'list' } }));

/** The reader's own choices for a list's views, with what they chose since the page was read. */
export function mineNow(k: Kept): MineByView {
  const over = [...since].filter(([s]) => s.startsWith(`${k.place}@`)).map(([s, d]) => [s.slice(k.place.length + 1), d] as const);
  return over.length ? Object.fromEntries(Object.entries({ ...k.mine, ...Object.fromEntries(over) }).filter((e): e is [string, ViewDisplay] => e[1] !== undefined)) : k.mine;
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => void listeners.delete(l);
}
export function useMine(k: Kept): MineByView {
  useSyncExternalStore(subscribe, () => since, () => since);
  return mineNow(k);
}
