/**
 * What a tool answered, as a person can read it: the things in it, each a
 * few lines of label and value, or lines of text. The peek beside a chat
 * shows it, and a number's popover the few lines around the words a fact
 * rests on. The hub reads the same shape to tell what a turn read and
 * whether the words a mark gives are really there (sources.ts). Pure, for
 * the app and the hub both.
 */
import { readThings } from '../text/read-lines.ts';

export interface SeenLine {
  readonly label?: string;
  readonly text: string;
  /** For a machine, such as an id: it shows only where it is what the fact rests on. */
  readonly raw?: true;
}

/** One thing in an answer. */
export interface SeenThing {
  readonly title?: string;
  readonly address?: string;
  readonly link?: string;
  readonly version?: string;
  readonly lines: readonly SeenLine[];
}

type Fields = Record<string, unknown>;
export const fieldsOf = (v: unknown): Fields | undefined => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Fields) : undefined);
const parsed = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

/** An answer out of what carried it: the line of its status, an event stream, and the MCP message around a tool's own text. */
export interface Answered {
  readonly status?: number;
  readonly text: string;
  /** The text as JSON, where it is that. */
  readonly json?: unknown;
}

export function answered(output: string): Answered {
  const head = /^(\d{3})(?: [A-Za-z' -]+)?\r?\n/.exec(output);
  const status = head ? { status: Number(head[1]) } : {};
  const text = (head ? output.slice(head[0].length) : output).trim().replace(/^(?:event: ?\S+\r?\n)?data: ?(?=\{)/, '');
  const json = /^[[{]/.test(text) ? parsed(text) : undefined;
  const result = fieldsOf(fieldsOf(json)?.['result']);
  // Some hosts hand on the message's content alone: a list of its parts, each saying what it is.
  const parts = Array.isArray(result?.['content']) ? result['content'] : Array.isArray(json) && json.length && json.every((c) => fieldsOf(c)?.['type'] === 'text' && typeof fieldsOf(c)?.['text'] === 'string') ? json : undefined;
  const inner = parts?.flatMap((c: unknown) => (typeof fieldsOf(c)?.['text'] === 'string' ? [String(fieldsOf(c)!['text'])] : [])).join('\n');
  if (inner !== undefined) return { ...answered(inner), ...status };
  return { ...status, text, ...(json === undefined ? {} : { json }) };
}

/** A name a program gives a thing, as words: `azure_network_rule` is Azure network rule. */
export function wordsOf(name: string): string {
  const said = name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  const low = said.replace(/\b[A-Z][a-z]+\b/g, (w) => w.toLowerCase());
  return low.charAt(0).toUpperCase() + low.slice(1);
}

const GUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
/** Whether a value is for a machine: an id, an address, a token. */
const isRaw = (key: string, v: string): boolean => /^(id|key|etag|@odata\..*|.*[a-z]Id|.*_id)$/.test(key) || GUID.test(v) || /^https?:\/\/\S+$/.test(v) || (v.length > 40 && !/\s/.test(v));

/** A title a person reads. A path of ids and folders is its words, with the ids gone. */
export function plainTitle(title: string): string {
  const said = title.replace(/\s+/g, ' ').trim();
  if (/\s/.test(said) || !(said.split('/').length > 3 || GUID.test(said))) return said;
  const parts = said.replace(/^[a-z_]+:/, '').split('/').filter((p) => p && !GUID.test(p));
  return parts.map((p) => p.replace(/_/g, ' ')).join(', ') || said;
}

const first = (o: Fields, keys: readonly string[]): string | undefined => {
  for (const k of keys) if (typeof o[k] === 'string' && o[k].trim()) return o[k].trim();
  return undefined;
};
const words = (html: string): string => html.replace(/<(style|script)[\s\S]*?<\/\1>/gi, '').replace(/<(?:br|\/p|\/div|\/tr|\/li|\/h\d)[^>]*>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

const LINES_MAX = 60;

/** An object's values as lines, the ones inside its own objects after them. */
function linesIn(o: Fields, skip: ReadonlySet<string>, depth = 0): SeenLine[] {
  const own: SeenLine[] = [];
  const inside: SeenLine[] = [];
  for (const [key, v] of Object.entries(o)) {
    if (v === null || v === undefined || v === '' || skip.has(key)) continue;
    const label = wordsOf(key.replace(/^@odata\./, ''));
    if (typeof v === 'string') {
      const said = (/<\/?[a-z][^>]*>/i.test(v) ? words(v) : v).trim();
      const parts = said.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      if (parts.length > 1) own.push(...parts.map((text, i) => ({ ...(i ? {} : { label }), text })));
      else if (parts.length) own.push({ label, text: parts[0]!, ...(isRaw(key, parts[0]!) ? { raw: true as const } : {}) });
    } else if (typeof v === 'number' || typeof v === 'boolean') own.push({ label, text: typeof v === 'boolean' ? (v ? 'yes' : 'no') : String(v) });
    else if (Array.isArray(v)) {
      const plain = v.filter((x) => typeof x === 'string' || typeof x === 'number');
      if (plain.length) own.push({ label, text: plain.join(', ') });
      else if (depth < 2) for (const x of v) inside.push(...lineOfNamed(label, x));
    } else if (depth < 3) inside.push(...(depth < 2 && lineOfNamed(label, v).length ? lineOfNamed(label, v) : linesIn(v as Fields, new Set(), depth + 1)));
  }
  return [...own, ...inside];
}

/** A small object that only names somebody or something is one line: From, and the name. */
function lineOfNamed(label: string, v: unknown): SeenLine[] {
  const o = fieldsOf(v);
  if (!o || Object.keys(o).length > 3) return [];
  const name = first(o, ['name', 'displayName', 'title', 'dateTime', 'content']);
  const more = first(o, ['address', 'email']);
  return name ? [{ label, text: more && more !== name ? `${name}, ${more}` : words(name).trim() }] : [];
}

const TITLES = ['title', 'subject', 'displayName', 'name'];
const LINKS = ['webLink', 'webUrl', 'url', 'link', 'html_url'];

/** One object of an answer as a thing. */
function thingOf(o: Fields): SeenThing {
  const card = fieldsOf(o['card']);
  const title = first(o, TITLES) ?? (card && first(card, TITLES));
  const link = first(o, LINKS);
  const address = first(o, ['key', 'id']) ?? (card && first(card, ['key', 'id']));
  const skip = new Set([...TITLES.filter((k) => o[k] === title), 'changes', 'writes']);
  return { ...(title ? { title: words(title) } : {}), ...(address ? { address } : {}), ...(link && /^https?:\/\//.test(link) ? { link } : {}), lines: linesIn(o, skip).slice(0, LINES_MAX) };
}

/** The list an answer holds, wherever it keeps it: the first list of objects among its own values, or an empty one where none has any. */
export function listIn(json: unknown): readonly unknown[] | undefined {
  if (Array.isArray(json)) return json;
  const o = fieldsOf(json);
  if (!o) return undefined;
  let none: readonly unknown[] | undefined;
  for (const [key, v] of Object.entries(o)) if (Array.isArray(v) && !['columns', 'schema', 'kinds', 'outgoing', 'incoming', 'changes', 'toRecipients', 'ccRecipients', 'attendees'].includes(key) && (v.length === 0 || fieldsOf(v[0]))) {
    if (v.length) return v;
    none ??= v;
  }
  return none;
}

/** The rows of a table whose columns are told once: each row's values under their columns' names. */
function tableIn(json: unknown): SeenThing[] | undefined {
  const o = fieldsOf(json);
  if (!o || !Array.isArray(o['columns']) || !Array.isArray(o['rows'])) return undefined;
  const columns = o['columns'].map((c: unknown) => (typeof c === 'string' ? c : (first(fieldsOf(c) ?? {}, ['title', 'name', 'id']) ?? '')));
  return o['rows'].flatMap((r: unknown) => {
    const values: unknown = Array.isArray(r) ? r : fieldsOf(r)?.['values'];
    if (!Array.isArray(values)) return [];
    const lines = values.flatMap((v: unknown, i): SeenLine[] => {
      if (v === null || v === undefined || v === '') return [];
      const text = typeof v === 'object' ? (first(v as Fields, TITLES) ?? JSON.stringify(v)) : String(v);
      return [{ ...(columns[i] ? { label: wordsOf(columns[i]) } : {}), text, ...(isRaw('', text) ? { raw: true as const } : {}) }];
    });
    return [{ lines }];
  });
}

const LABELED = /^([A-Za-z][\w /()'-]{0,38}?):\s+(\S.*)$/;
/** A line of text without the marks of its writing. */
const unmarked = (l: string): string => l.replace(/^\s*(?:#{1,6}\s+|[-*+]\s+|>\s?|\d+[→\t])/, '').replace(/\[([^\]]+)\]\([^)\s]+\)/g, '$1').replace(/(\*\*|__|`)/g, '').replace(/^[|\s]+|[|\s]+$/g, '').replace(/\s*\|\s*/g, ', ').trim();
const NOISE = /^(?:-{3,}|={3,}|`{3}.*|[-:|\s]+|---? .*---)$/;

function textLines(text: string): SeenLine[] {
  return text.split(/\r?\n/).flatMap((l): SeenLine[] => {
    if (NOISE.test(l.trim())) return [];
    const said = unmarked(l);
    const m = LABELED.exec(said);
    return said ? [m ? { label: m[1]!, text: m[2]!, ...(isRaw('', m[2]!) ? { raw: true as const } : {}) } : { text: said }] : [];
  });
}

/** A read of the hub's own things: each under its head, which names it. */
function hubThings(text: string): SeenThing[] {
  const at = [...text.matchAll(/^=== .*$/gm)].map((m) => m.index);
  return at.flatMap((from, i) => {
    const part = text.slice(from, at[i + 1]);
    const [head = '', ...rest] = part.split('\n');
    const thing = readThings(head)[0];
    const version = /  version (\S+)/.exec(head)?.[1];
    if (!thing) return [];
    const heading = /^title: (.+)$/m.exec(part)?.[1] ?? /^#{1,3} (.+)$/m.exec(part)?.[1];
    const title = thing.title ?? heading?.replace(/^["']|["']$/g, '').replace(/\s*\{#[\w-]+\}$/, '');
    return [{ address: thing.address, link: thing.link, ...(title ? { title } : {}), ...(version ? { version } : {}), lines: textLines(rest.join('\n')) }];
  });
}

/** What a tool answered, as its things. */
export function seenOf(output: string): SeenThing[] {
  const { text, json } = answered(output);
  if (json !== undefined) {
    const o = fieldsOf(json);
    // The hub's API answers a read as its address and its text.
    if (o && typeof o['text'] === 'string' && typeof o['address'] === 'string') return [{ address: o['address'], ...(typeof o['version'] === 'string' ? { version: o['version'] } : {}), ...titleIn(o['text']), lines: textLines(o['text']) }];
    const table = tableIn(json);
    if (table) return table;
    const list = o && first(o, TITLES) ? undefined : listIn(json);
    if (list) return list.flatMap((x) => (fieldsOf(x) ? [thingOf(fieldsOf(x)!)] : typeof x === 'string' ? [{ lines: textLines(x) }] : []));
    return o ? [thingOf(o)] : [];
  }
  const own = hubThings(text);
  return own.length ? own : [{ lines: textLines(text) }];
}

const titleIn = (text: string): { title?: string } => {
  const t = /^title: (.+)$/m.exec(text)?.[1] ?? /^# (.+)$/m.exec(text)?.[1];
  return t ? { title: t.replace(/^["']|["']$/g, '') } : {};
};

/** Text without what differs between how an answer is written and how it is quoted: case, quote marks, escapes, brackets, runs of space. Each character keeps where it stood. */
function bare(text: string): { readonly said: string; readonly from: readonly number[] } {
  let said = '';
  const from: number[] = [];
  for (let i = 0; i < text.length; i++) {
    let c = text[i]!;
    if (c === '\\' && /[ntr"\\/]/.test(text[i + 1] ?? '')) {
      c = /[ntr]/.test(text[i + 1]!) ? ' ' : '';
      i++;
    }
    if (/["'`*{}[\]_“”‘’]/.test(c)) continue;
    if (/\s/.test(c) || c === '\u00a0') {
      if (said === '' || /[ :,]/.test(said.at(-1)!)) continue;
      c = ' ';
    }
    if ((c === ':' || c === ',') && said.endsWith(' ')) {
      said = said.slice(0, -1);
      from.pop();
    }
    for (const x of c.toLowerCase()) {
      said += x;
      from.push(i);
    }
  }
  return { said: said.trimEnd(), from };
}

const bareOf = (text: string): string => bare(text).said;

/** Whether an answer has these words. */
export function hasWords(output: string, says: string): boolean {
  const want = bareOf(says);
  return want.length >= 3 && bareOf(answered(output).text).includes(want);
}

/** Where words stand in what was seen: the thing, its line, and the part of the line. */
export interface Spot {
  readonly thing: number;
  readonly line: number;
  readonly from: number;
  readonly to: number;
}

function spotIn(line: SeenLine, want: string): { from: number; to: number } | undefined {
  const { said, from } = bare(line.text);
  if (!said) return undefined;
  const at = said.indexOf(want);
  if (at >= 0) return { from: from[at]!, to: (from[at + want.length - 1] ?? line.text.length - 1) + 1 };
  // The words quote the label with the value: the value is what the fact rests on.
  if (line.label && said.length >= 1 && want.includes(said) && want.includes(bareOf(line.label).split(' ')[0]!)) return { from: 0, to: line.text.length };
  return undefined;
}

/** Where the words a fact rests on stand; none when no line has them. `part` looks in one thing alone. */
export function spotOf(things: readonly SeenThing[], says: string, part?: number): Spot | undefined {
  const want = bareOf(says);
  for (const [t, thing] of things.entries()) {
    if (part !== undefined && t !== part) continue;
    for (const [i, line] of thing.lines.entries()) {
      const at = spotIn(line, want);
      if (at) return { thing: t, line: i, ...at };
    }
  }
  return undefined;
}
