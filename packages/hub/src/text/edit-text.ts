/**
 * One edit applied to a text: an exact string swapped, new Markdown placed
 * by a part, or a header's field changed by its path. Pure text in, text
 * out; what may change is judged when the thing is saved.
 */
import { markdownRange, type Edit, type Range } from '@vantage/mcp';
import { applyEdits, EditOperationSchema, pathLines } from '../documents/edit.ts';
import { badRequest } from '../http.ts';
import { isPlace, place } from './place.ts';

/** A text's header: the lines between two --- lines at its top. */
const HEADER = /^---\n([\s\S]*?)\n---(?:\n|$)/;

/** Fields of a header no edit by old text can mean while the same words stand elsewhere: those the hub keeps, then those that quote a person. */
export interface Kept {
  readonly hub: readonly string[];
  readonly quoted: readonly string[];
}

const NONE_KEPT: Kept = { hub: [], quoted: [] };

/** Where `old` sits in `text`, as offsets, inside `scope` when one is given. */
function occurrences(text: string, old: string, scope: { start: number; end: number }): number[] {
  const out: number[] = [];
  for (let i = text.indexOf(old, scope.start); i >= 0 && i + old.length <= scope.end; i = text.indexOf(old, i + Math.max(1, old.length))) out.push(i);
  return out;
}

const lineAt = (text: string, offset: number): number => text.slice(0, offset).split('\n').length;

function offsets(text: string, range: Range | undefined): { start: number; end: number } {
  if (!range) return { start: 0, end: text.length };
  const lines = text.split('\n');
  const start = lines.slice(0, range.from - 1).reduce((s, l) => s + l.length + 1, 0);
  const end = lines.slice(0, range.to).reduce((s, l) => s + l.length + 1, 0);
  return { start, end: Math.min(text.length, end) };
}

/** The lines of `text` most like the first line of `old`, for a patch that missed. */
export function nearest(text: string, old: string): string {
  const probe = (old.split('\n').find((l) => l.trim()) ?? '').trim().toLowerCase();
  const words = probe.split(/\W+/).filter((w) => w.length > 2);
  if (!words.length) return '';
  const scored = text
    .split('\n')
    .map((l, i) => ({ l, i, score: words.filter((w) => l.toLowerCase().includes(w)).length }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .slice(0, 3);
  return scored.length ? ` Nearest lines: ${scored.map((x) => `L${x.i + 1}: ${x.l.trim().slice(0, 160)}`).join(' | ')}` : '';
}

/** A change to Markdown: placed by a part, or swapped for old. */
export function markdownEdit(text: string, e: Edit, range: Range | undefined, where: string, refusal: string, kept: Kept = NONE_KEPT): string {
  if (isPlace(e.op)) return place(text, { ...e, op: e.op, new: e.new ?? (typeof e.value === 'string' ? e.value : undefined) }, range);
  if (e.op) throw badRequest(refusal);
  return swap(text, e, range, where, kept, true);
}

/** A change to YAML: by path, or swapped for old. */
export function yamlOp(e: Edit): asserts e is Edit & { op?: 'set' | 'add' | 'remove' } {
  if (isPlace(e.op)) throw badRequest('before and after are for Markdown; YAML changes by set, add, or remove at a path, or by old and new');
}

/** The offsets of the header lines that hold these fields. */
function fieldSpans(text: string, fields: readonly string[]): { start: number; end: number }[] {
  const head = HEADER.exec(text)?.[1];
  if (head === undefined) return [];
  return fields.flatMap((f) => {
    const at = pathLines(`${head}\n`, f);
    return at ? [offsets(text, { from: at.from + 1, to: at.to + 1 })] : [];
  });
}

/** Where one edit's old text sits when it is there more than once: the one place a writer can mean, since the rest is text the hub keeps, then a quote of its person. */
function meant(text: string, hits: readonly number[], kept: Kept): number[] {
  let left = [...hits];
  for (const fields of [kept.hub, kept.quoted]) {
    if (left.length < 2) break;
    const spans = fieldSpans(text, fields);
    const out = left.filter((h) => !spans.some((s) => h >= s.start && h < s.end));
    if (out.length) left = out;
  }
  return left;
}

/** Where old sits when only its spaces and line breaks differ from the text, as Markdown wraps them freely. */
function wrapped(text: string, old: string, scope: { start: number; end: number }): { at: number; length: number }[] {
  const words = old.trim().split(/\s+/);
  if (words.length < 4) return [];
  const pattern = new RegExp(words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+'), 'g');
  return [...text.slice(scope.start, scope.end).matchAll(pattern)].map((m) => ({ at: scope.start + m.index, length: m[0].length }));
}

export function swap(text: string, e: Edit, range: Range | undefined, where: string, kept: Kept = NONE_KEPT, prose = false): string {
  if (e.old === undefined || e.old === '') throw badRequest('an edit gives old, the text as it stands, and new');
  const scope = offsets(text, range);
  const found = occurrences(text, e.old, scope);
  if (!found.length) {
    const near = prose ? wrapped(text, e.old, scope) : [];
    if (near.length === 1) return text.slice(0, near[0]!.at) + (e.new ?? '').trim() + text.slice(near[0]!.at + near[0]!.length);
    throw badRequest(`old was not found in ${where}; it must match exactly, spaces and line breaks included.${nearest(text, e.old)}`);
  }
  const hits = e.all ? found : meant(text, found, kept);
  if (hits.length > 1 && !e.all) throw badRequest(`old is in ${where} ${hits.length} times (lines ${hits.slice(0, 8).map((h) => lineAt(text, h)).join(', ')}); give more of the text around it, name a part, or set all: true`);
  let out = text;
  for (const h of [...hits].reverse()) out = out.slice(0, h) + (e.new ?? '') + out.slice(h + e.old.length);
  return out;
}

/**
 * A field of a header set, added to, or removed by its path, as a document's
 * YAML is (`touches`, `labels.size`, `said`); or a section of the body set
 * whole by its heading. The lines it does not touch stay as they were.
 */
export function headerEdit(text: string, op: 'set' | 'add' | 'remove', path: string | undefined, value: unknown): string {
  if (!path) throw badRequest('set, add, and remove take a path: title, labels.size, said');
  const head = HEADER.exec(text);
  if (!head) throw badRequest('this text has no header between two --- lines; change it by old and new');
  const yaml = `${head[1]!}\n`;
  const section = path.includes('.') || pathLines(yaml, path) ? undefined : markdownRange(text, path);
  if (section && op === 'set' && typeof value === 'string') {
    const lines = text.split('\n');
    const rest = lines.slice(section.to).join('\n').trimStart();
    return `${[...lines.slice(0, section.from), '', value.trim()].join('\n')}\n${rest ? `\n${rest}` : ''}`;
  }
  if (section) throw badRequest(`${path} is a section, not a field: set it to its new text, or change it by old and new`);
  // A map added where the header has none yet is that map, never a list of one.
  const as = op === 'add' && value !== null && typeof value === 'object' && !pathLines(yaml, path) ? 'set' : op;
  const next = applyEdits(yaml, [EditOperationSchema.parse({ op: as, path, ...(as === 'remove' ? {} : { value }) })]);
  return `---\n${next.replace(/\n$/, '')}\n---\n${text.slice(head[0].length)}`;
}
