/**
 * The call an agent meant when it named an argument the tool does not take,
 * where only one call fits. An agent that never saw a tool's schema guesses
 * its shape: one entry of a list sent bare (`{address, old, new}` for a
 * patch), a word for the argument's own (`q` for `query`), or one where the
 * tool takes many. Each guess maps to one call or to none; a guess that
 * could be two calls, or names a word with no home, is still refused, so no
 * argument is ever dropped and no call asks what the agent did not.
 */
import type { Tool } from '@modelcontextprotocol/sdk/types.js';

interface Prop {
  readonly type?: unknown;
  readonly items?: { readonly type?: unknown; readonly properties?: Record<string, unknown> };
}

/** Other words agents send for an argument, each with the arguments it can mean, the first one a tool takes winning. */
const OTHER_WORDS: Readonly<Record<string, readonly string[]>> = {
  q: ['query'],
  query: ['address'],
  words: ['query'],
  args: ['arguments'],
  input: ['arguments'],
  name: ['tool'],
  address: ['addresses', 'in'],
  scope: ['in'],
  ref: ['addresses', 'address', 'item'],
  refs: ['addresses'],
  reads: ['addresses'],
  patches: ['edits'],
  changes: ['edits'],
  folder: ['dir'],
  content: ['text'],
  path: ['file'],
  key: ['item'],
};

/** The argument a word means among those a schema takes: itself, its singular or plural, or another word for it. */
function home(word: string, takes: readonly string[]): string | undefined {
  if (takes.includes(word)) return word;
  const near = [`${word}s`, `${word}es`, word.endsWith('s') ? word.slice(0, -1) : undefined, word.endsWith('es') ? word.slice(0, -2) : undefined, ...(OTHER_WORDS[word] ?? [])].filter((w): w is string => w !== undefined);
  return near.find((w) => takes.includes(w));
}

/** A value as the argument it lands on takes it: the one string of a list, a list of the one string, or nothing when it cannot be that argument's. */
export function shaped(type: unknown, value: unknown): unknown {
  if (type === 'string') return typeof value === 'string' ? value : Array.isArray(value) && value.length === 1 && typeof value[0] === 'string' ? value[0] : undefined;
  if (type === 'array') return Array.isArray(value) ? value : typeof value === 'string' ? [value] : undefined;
  return value;
}

/** Fields renamed to the words an entry's schema takes; undefined when one has no home or two land on one field. */
function renamed(fields: Record<string, unknown>, props: Record<string, unknown>): Record<string, unknown> | undefined {
  const takes = Object.keys(props);
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fields)) {
    const to = home(k, takes);
    if (!to || to in out) return undefined;
    const value = to === k ? v : shaped((props[to] as Prop | undefined)?.type, v);
    if (value === undefined) return undefined;
    out[to] = value;
  }
  return out;
}

/**
 * The arguments the call meant, or undefined when the tool takes them as
 * sent or no one call fits. A field of a list's entries sent at the top
 * fills every entry that lacks it, or becomes the one entry when the list
 * was not sent at all.
 */
export function meantArguments(t: Tool, args: Record<string, unknown>): Record<string, unknown> | undefined {
  const s = t.inputSchema as { properties?: Record<string, unknown>; additionalProperties?: unknown };
  if (s.additionalProperties !== undefined && s.additionalProperties !== false) return undefined;
  const props = s.properties ?? {};
  const takes = Object.keys(props);
  const lists = takes.filter((k) => {
    const p = props[k] as Prop;
    return p.type === 'array' && p.items?.type === 'object' && p.items.properties !== undefined;
  });
  const top: Record<string, unknown> = {};
  const loose: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(args)) {
    const to = home(k, takes);
    const value = to && (to === k ? v : shaped((props[to] as Prop).type, v));
    if (to && value !== undefined && !(to in top)) top[to] = value;
    else loose[k] = v;
  }
  if (Object.keys(loose).length) {
    // What is left belongs to the entries of the one list the tool takes.
    if (lists.length !== 1) return undefined;
    const list = lists[0]!;
    const entry = renamed(loose, (props[list] as Prop).items!.properties!);
    if (!entry) return undefined;
    const given = top[list];
    if (given === undefined) top[list] = [entry];
    else if (Array.isArray(given)) top[list] = given.map((e) => (e && typeof e === 'object' ? { ...entry, ...(e as Record<string, unknown>) } : e));
    else return undefined;
  }
  const same = Object.keys(top).length === Object.keys(args).length && Object.entries(top).every(([k, v]) => args[k] === v);
  return same ? undefined : top;
}
