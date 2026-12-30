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
  readonly anyOf?: readonly Prop[];
  readonly enum?: readonly unknown[];
  readonly properties?: Record<string, unknown>;
  readonly required?: readonly string[];
  readonly additionalProperties?: unknown;
  readonly items?: { readonly type?: unknown; readonly properties?: Record<string, unknown> };
}

/** Other words agents send for an argument, each with the arguments it can mean, the first one a tool takes winning. */
const OTHER_WORDS: Readonly<Record<string, readonly string[]>> = {
  q: ['query'],
  query: ['address'],
  words: ['query'],
  pattern: ['query'],
  args: ['arguments'],
  input: ['arguments'],
  name: ['tool'],
  address: ['addresses', 'in'],
  scope: ['in'],
  workspace: ['in'],
  space: ['in'],
  ref: ['addresses', 'address', 'item'],
  refs: ['addresses'],
  reads: ['addresses'],
  patches: ['edits'],
  changes: ['edits'],
  folder: ['dir'],
  prefix: ['dir'],
  content: ['text', 'page'],
  text: ['note', 'page', 'summary'],
  body: ['note', 'text', 'page'],
  comment: ['note'],
  message: ['note', 'summary'],
  note: ['summary'],
  reason: ['note'],
  status: ['move'],
  to: ['target'],
  item: ['target'],
  of: ['target'],
  path: ['file', 'dir'],
  file: ['path'],
  key: ['item'],
  state: ['move'],
  question: ['ask'],
  meet: ['tick'],
  criterion: ['tick'],
  criteria: ['tick'],
  steps: ['task'],
  evidence: ['note'],
  proof: ['note'],
  sha: ['commit'],
  type: ['rel'],
  relation: ['rel'],
};

/**
 * Words for the version a writer read. A tool that changes text by its old
 * words needs none: the old text is its guard (VAN-3066), so a version sent
 * to it is taken as read, not as an argument it lacks.
 */
const VERSION_WORDS = ['version', 'held', 'base', 'expected_version', 'expectedVersion', 'revision'] as const;

/** The arguments without the versions a tool that edits by old text has no use for: at the top and in each entry. */
function withoutVersions(props: Record<string, unknown>, args: Record<string, unknown>): Record<string, unknown> {
  const takes = Object.keys(props);
  const byOld = takes.some((k) => {
    const p = props[k] as Prop;
    return p.type === 'array' && !!p.items?.properties && 'old' in p.items.properties && !VERSION_WORDS.some((w) => w in p.items!.properties!);
  });
  if (!byOld || VERSION_WORDS.some((w) => takes.includes(w))) return args;
  const drop = (e: Record<string, unknown>): Record<string, unknown> => Object.fromEntries(Object.entries(e).filter(([k]) => !(VERSION_WORDS as readonly string[]).includes(k)));
  return Object.fromEntries(Object.entries(drop(args)).map(([k, v]) => [k, Array.isArray(v) ? v.map((e) => (isEntry(e) ? drop(e) : e)) : v]));
}

/** Words agents send for a link, each with the relation it is: `{parent: "SW-3"}` for `{link: {rel: "part-of", target: "SW-3"}}`, or `relates-to` for the relation `relates`. */
const LINK_WORDS: Readonly<Record<string, string>> = { parent: 'part-of', waits_on: 'waits-on', depends_on: 'waits-on', blocked_by: 'waits-on', relates_to: 'relates', duplicate_of: 'duplicates' };

/** An entry with a link word made the link it names, where the entry takes a link of that relation and sets none. */
function linked(entry: Record<string, unknown>, props: Record<string, unknown>): Record<string, unknown> {
  const rel = ((props['link'] as Prop | undefined)?.properties?.['rel'] as Prop | undefined)?.enum;
  if (rel && typeof entry['link'] === 'string' && rel.includes(entry['link'])) {
    // The relation named as the link, beside the one field that names its target.
    const at = ['target', 'to'].filter((k) => typeof entry[k] === 'string' && !(k in props && k !== 'to'));
    if (at.length !== 1) return entry;
    const { link, [at[0]!]: target, ...rest } = entry;
    return { ...rest, link: { rel: link, target } };
  }
  const words = Object.keys(entry).filter((k) => k in LINK_WORDS && !(k in props) && typeof entry[k] === 'string');
  if (!rel || words.length !== 1 || entry['link'] !== undefined || !rel.includes(LINK_WORDS[words[0]!])) return entry;
  const { [words[0]!]: target, ...rest } = entry;
  return { ...rest, link: { rel: LINK_WORDS[words[0]!], target } };
}

/** Fields an agent names its act in, with the act as the value: `{action: "note", text: "..."}` for `{note: "..."}`. */
const VERBS = ['action', 'op', 'do', 'act', 'verb'] as const;

/** The argument a word means among those a schema takes: itself, its singular or plural, or another word for it. */
function home(word: string, takes: readonly string[]): string | undefined {
  if (takes.includes(word)) return word;
  const near = [`${word}s`, `${word}es`, word.endsWith('s') ? word.slice(0, -1) : undefined, word.endsWith('es') ? word.slice(0, -2) : undefined, ...(OTHER_WORDS[word] ?? [])].filter((w): w is string => w !== undefined);
  return near.find((w) => takes.includes(w));
}

/**
 * A value as the argument it lands on takes it: the one string of a list, a
 * list of the one string, the one field an object needs, the one string an
 * object of one field holds, a yes or a number written as words, a number
 * as its words, a flag object (`{last: true}`) as its one word, an
 * object's fields renamed to the words it takes, or each entry of a list so; nothing when it cannot be
 * that argument's.
 */
export function shaped(prop: Prop | undefined, value: unknown): unknown {
  if (prop?.anyOf) {
    for (const branch of prop.anyOf) {
      const fit = shaped(branch, value);
      if (fit !== undefined && (fit === value || !prop.anyOf.some((b) => shaped(b, value) === value))) return fit;
    }
    return undefined;
  }
  const type = prop?.type;
  if (type === 'string') {
    const word = typeof value === 'number' ? String(value) : isEntry(value) && Object.keys(value).length === 1 && Object.values(value)[0] === true ? Object.keys(value)[0]! : value;
    if (typeof word === 'string' && word !== value && (!prop?.enum || prop.enum.includes(word))) return word;
    if (typeof value === 'string') {
      if (!prop?.enum || prop.enum.includes(value)) return value;
      const rel = LINK_WORDS[value.replace(/-/g, '_')];
      return rel && prop.enum.includes(rel) ? rel : undefined;
    }
    if (Array.isArray(value) && value.length === 1 && typeof value[0] === 'string') return value[0];
    const strings = isEntry(value) ? Object.values(value).filter((v) => typeof v === 'string') : [];
    return isEntry(value) && Object.keys(value).length === 1 && strings.length === 1 ? strings[0] : undefined;
  }
  if (type === 'boolean') return typeof value === 'boolean' ? value : value === 'true' ? true : value === 'false' ? false : undefined;
  if (type === 'number' || type === 'integer') return typeof value === 'number' ? value : typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : undefined;
  if (type === 'array') {
    const list = Array.isArray(value) ? value : typeof value === 'string' ? [value] : undefined;
    if (!list || !prop?.items?.type) return list;
    const each = list.map((e) => shaped(prop.items as Prop, e));
    return each.some((e) => e === undefined) ? undefined : each;
  }
  if (type === 'object') {
    if (!isEntry(value)) return prop?.required?.length === 1 ? { [prop.required[0]!]: value } : undefined;
    if (prop?.properties) return entryMeant(value, prop.properties) ?? undefined;
    const each = prop?.additionalProperties;
    if (!each || typeof each !== 'object') return value;
    // A map's values, each as the one shape its values take.
    const out = Object.entries(value).map(([k, v]) => [k, shaped(each as Prop, v)] as const);
    return out.some(([, v]) => v === undefined) ? undefined : Object.fromEntries(out);
  }
  return value;
}

/** Fields renamed to the words an entry's schema takes; undefined when one has no home or two land on one field. */
function renamed(fields: Record<string, unknown>, props: Record<string, unknown>): Record<string, unknown> | undefined {
  const takes = Object.keys(props);
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fields)) {
    const to = home(k, takes);
    if (!to || to in out) return undefined;
    const fit = shaped(props[to] as Prop | undefined, v);
    const value = to === k ? (fit ?? v) : fit;
    if (value === undefined) return undefined;
    out[to] = value;
  }
  return out;
}

/**
 * An entry as its schema takes it: its fields renamed; an act named in a
 * verb field (`{action: "note", text: "..."}`) made the field it names,
 * with the one field that is its value, or true for an act that takes no
 * value; and a word that is no field of the entry but a part of the one
 * object field it sets put inside it (`{tick: 2, sha: "abc"}` is
 * `{tick: {criterion: 2, commit: "abc"}}`). Undefined when no one entry fits.
 */
function entryMeant(given: Record<string, unknown>, props: Record<string, unknown>): Record<string, unknown> | undefined {
  const entry = linked(given, props);
  const takes = Object.keys(props);
  const verb = VERBS.find((v) => !takes.includes(v) && typeof entry[v] === 'string');
  const act = verb ? home(String(entry[verb]), takes) : undefined;
  if (verb && !act) return undefined;
  const rest = Object.entries(entry).filter(([k]) => k !== verb);
  const partsOf = (f: string): string[] | undefined => {
    const p = props[f] as Prop | undefined;
    return p?.type === 'object' && p.properties ? Object.keys(p.properties) : undefined;
  };
  // The object fields the entry sets: its act, and each field it names whose home has parts.
  const set = [...new Set([act, ...rest.map(([k]) => home(k, takes))])].filter((h): h is string => !!h && !!partsOf(h));
  const into = (k: string): string | undefined => {
    const hits = takes.includes(k) ? [] : set.filter((o) => home(k, partsOf(o)!));
    return hits.length === 1 ? hits[0] : undefined;
  };
  const loose: Record<string, unknown> = {};
  const inner = new Map<string, Record<string, unknown>>();
  const value: [string, unknown][] = [];
  for (const [k, v] of rest) {
    const o = into(k);
    const h = home(k, takes);
    if (o) inner.set(o, { ...inner.get(o), [k]: v });
    else if (act && (!h || h === act)) value.push([k, v]);
    else loose[k] = v;
  }
  const out = renamed(loose, props);
  if (!out) return undefined;
  if (act) {
    if (act in out) return undefined;
    const prop = props[act] as Prop | undefined;
    const given = prop?.type === 'object' && prop.properties && value.length ? renamed(Object.fromEntries(value), prop.properties)
      : value.length === 1 ? shaped(prop, value[0]![1])
      : value.length === 0 && prop?.type === 'boolean' ? true
      : value.length === 0 && inner.has(act) ? {}
      : undefined;
    if (given === undefined) return undefined;
    out[act] = given;
  }
  for (const [o, parts] of inner) {
    const base = out[o];
    if (base !== undefined && !isEntry(base)) return undefined;
    const more = renamed(parts, (props[o] as Prop).properties!);
    if (!more || Object.keys(more).some((k) => base && k in base)) return undefined;
    out[o] = { ...base, ...more };
  }
  return out;
}

/** An entry an agent sent as its JSON text; the text itself when it is none. */
function parsedEntry(text: string): unknown {
  if (!/^\s*\{/.test(text)) return text;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

const isEntry = (e: unknown): e is Record<string, unknown> => !!e && typeof e === 'object' && !Array.isArray(e);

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
  args = withoutVersions(props, args);
  const takes = Object.keys(props);
  const lists = takes.filter((k) => {
    const p = props[k] as Prop;
    return p.type === 'array' && p.items?.type === 'object' && p.items.properties !== undefined;
  });
  const top: Record<string, unknown> = {};
  const loose: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(args)) {
    const to = home(k, takes);
    const value = to && (to === k ? v : shaped(props[to] as Prop, v));
    if (to && value !== undefined && !(to in top)) top[to] = value;
    else loose[k] = v;
  }
  if (Object.keys(loose).length) {
    // What is left belongs to the entries of the one list the tool takes.
    if (lists.length !== 1) return undefined;
    const list = lists[0]!;
    const entry = entryMeant(loose, (props[list] as Prop).items!.properties!);
    if (!entry) return undefined;
    const given = top[list];
    if (given === undefined) top[list] = [entry];
    else if (Array.isArray(given)) top[list] = given.map((e) => (e && typeof e === 'object' ? { ...entry, ...(e as Record<string, unknown>) } : e));
    else return undefined;
  }
  // A pattern sent as its own argument is a pattern to match.
  if ('pattern' in args && !('pattern' in props) && 'regex' in props && top['query'] !== undefined && top['regex'] === undefined) top['regex'] = true;
  // Each entry of a list sent is taken as its schema takes it.
  for (const list of lists) {
    const given = top[list];
    if (!Array.isArray(given)) continue;
    const entries = given.map((e) => {
      const entry = typeof e === 'string' ? parsedEntry(e) : e;
      return isEntry(entry) ? entryMeant(entry, (props[list] as Prop).items!.properties!) : entry;
    });
    if (entries.some((e) => e === undefined)) return undefined;
    top[list] = entries;
  }
  const same = JSON.stringify(top) === JSON.stringify(args);
  return same ? undefined : top;
}
