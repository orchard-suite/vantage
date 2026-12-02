/**
 * The item query (VAN-3042): one short text that names a set of items,
 * read here into clauses. `owner: me state: open sort: age` is three
 * clauses; a word with no field is searched for; a clause with a leading
 * `-` keeps the items it does not match. After a `|` comes a change, the
 * command form, applied to each item found. Parsing knows no database;
 * `query-compile.ts` turns the clauses into the hub's one filter.
 */
import { badRequest } from '../http.ts';

/** The fields a clause may name, each to one column or link of an item. */
export const QUERY_FIELDS = ['kind', 'base', 'key', 'state', 'class', 'owner', 'holder', 'asker', 'watcher', 'working', 'agent', 'scope', 'delegated', 'label', 'parent', 'under', 'link', 'proof', 'due', 'is', 'created', 'updated', 'moved', 'forecast', 'saved', 'workspace'] as const;
export type QueryField = (typeof QUERY_FIELDS)[number];

/** The words that shape the answer, not the set. */
export const ANSWER_FIELDS = ['sort', 'columns', 'limit', 'page', 'after'] as const;
type AnswerField = (typeof ANSWER_FIELDS)[number];

/** What a command may change on each item it found. */
export const CHANGE_FIELDS = ['move', 'note', 'label', 'owner', 'scope', 'parent', 'delegate', 'watch', 'hold', 'release'] as const;
export type ChangeField = (typeof CHANGE_FIELDS)[number];

export const SORTS = ['rank', 'updated', 'created', 'age', 'key', 'forecast', 'lineup'] as const;
export type Sort = (typeof SORTS)[number];

/** The columns a query may ask for beside each row's own fields. */
export const COLUMNS = ['parent', 'parts', 'waits-on', 'toward', 'decision', 'relates', 'proof', 'owner', 'scope', 'asker', 'created', 'moved', 'forecast'] as const;
export type Column = (typeof COLUMNS)[number];

export interface Clause {
  readonly field: QueryField;
  readonly value: string;
  readonly not: boolean;
}

export interface ChangeClause {
  readonly field: ChangeField;
  readonly value: string;
}

export interface ParsedQuery {
  readonly clauses: readonly Clause[];
  readonly words: readonly string[];
  readonly sort?: { readonly by: Sort; readonly desc: boolean };
  readonly columns: readonly Column[];
  readonly limit?: number;
  readonly page?: number;
  /** Only items after this key, in key order: how a command reads on past the items it changed. */
  readonly after?: string;
  readonly change: readonly ChangeClause[];
}

/** The most a query's text may hold. */
export const QUERY_MAX = 2000;

/** The query's text split into tokens: `field: value`, a quoted phrase, or a word. A value may be quoted. */
function tokens(text: string): { field?: string; value: string; not: boolean; pipe?: true }[] {
  const out: { field?: string; value: string; not: boolean; pipe?: true }[] = [];
  const re = /\s*(?:(\|)|(-?)([a-z][a-z-]*):\s*(?:"([^"]*)"|(\S*))|"([^"]*)"|(\S+))/gy;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) && m[0].length) {
    if (m[1]) out.push({ value: '', not: false, pipe: true });
    else if (m[3]) out.push({ field: m[3], value: m[4] ?? m[5] ?? '', not: m[2] === '-' });
    else if (m[6] !== undefined) out.push({ value: m[6], not: false });
    else if (m[7]) out.push({ value: m[7], not: false });
  }
  return out;
}

const hint = 'fields: ' + QUERY_FIELDS.join(', ') + '; answer: ' + ANSWER_FIELDS.join(', ') + '; guide#queries';

/** Reads a query's text, or refuses it with what it may say. */
export function parseQuery(text: string): ParsedQuery {
  if (text.length > QUERY_MAX) throw badRequest(`a query is at most ${QUERY_MAX} characters`);
  const clauses: Clause[] = [];
  const words: string[] = [];
  const columns: Column[] = [];
  const change: ChangeClause[] = [];
  let sort: ParsedQuery['sort'];
  let limit: number | undefined;
  let page: number | undefined;
  let after: string | undefined;
  let changing = false;
  for (const t of tokens(text)) {
    if (t.pipe) {
      if (changing) throw badRequest('a query has one | before its change');
      changing = true;
      continue;
    }
    if (changing) {
      if (!t.field) throw badRequest(`after | comes a change as field: value; "${t.value}" is not one. A change is ${CHANGE_FIELDS.join(', ')}`);
      if (!(CHANGE_FIELDS as readonly string[]).includes(t.field) || t.not) throw badRequest(`${t.not ? '-' : ''}${t.field} is not a change; a change is ${CHANGE_FIELDS.join(', ')}`);
      change.push({ field: t.field as ChangeField, value: t.value });
      continue;
    }
    if (!t.field) {
      if (t.value.trim()) words.push(t.value.trim());
      continue;
    }
    if ((ANSWER_FIELDS as readonly string[]).includes(t.field)) {
      if (t.not) throw badRequest(`${t.field} shapes the answer and takes no -`);
      const f = t.field as AnswerField;
      if (f === 'sort') {
        const desc = t.value.startsWith('-');
        const by = desc ? t.value.slice(1) : t.value;
        if (!(SORTS as readonly string[]).includes(by)) throw badRequest(`sort is one of ${SORTS.join(', ')}, with - before it to turn it round`);
        sort = { by: by as Sort, desc };
      } else if (f === 'columns') {
        for (const c of t.value.split(',').map((x) => x.trim()).filter(Boolean)) {
          if (!(COLUMNS as readonly string[]).includes(c)) throw badRequest(`${c} is not a column; columns are ${COLUMNS.join(', ')}`);
          if (!columns.includes(c as Column)) columns.push(c as Column);
        }
      } else if (f === 'after') {
        if (!/^[A-Z][A-Z0-9]{1,11}-\d{1,9}$/.test(t.value.toUpperCase())) throw badRequest('after: names an item by its key, SW-12');
        after = t.value.toUpperCase();
      } else {
        const n = Number(t.value);
        if (!Number.isInteger(n) || n < 1) throw badRequest(`${f} is a whole number from 1`);
        if (f === 'limit') limit = n;
        else page = n;
      }
      continue;
    }
    if (!(QUERY_FIELDS as readonly string[]).includes(t.field)) throw badRequest(`${t.field} is not a field a query names; ${hint}`);
    if (!t.value) throw badRequest(`${t.field}: needs a value`);
    clauses.push({ field: t.field as QueryField, value: t.value, not: t.not });
  }
  if (changing && !change.length) throw badRequest(`after | comes the change: ${CHANGE_FIELDS.join(', ')}`);
  return { clauses, words, ...(sort ? { sort } : {}), columns, ...(limit !== undefined ? { limit } : {}), ...(page !== undefined ? { page } : {}), ...(after ? { after } : {}), change };
}

const quote = (v: string): string => (/[\s"|]/.test(v) || v === '' ? `"${v.replace(/"/g, '')}"` : v);

/** A query written back as text, in a fixed order, so the same set has one text and a page's call can be built from it. */
export function queryText(q: Omit<ParsedQuery, 'change'> & { readonly change?: readonly ChangeClause[] }, over: { readonly page?: number; readonly after?: string } = {}): string {
  const parts = [
    ...q.clauses.map((c) => `${c.not ? '-' : ''}${c.field}: ${quote(c.value)}`),
    ...q.words.map(quote),
    ...(q.sort ? [`sort: ${q.sort.desc ? '-' : ''}${q.sort.by}`] : []),
    ...(q.columns.length ? [`columns: ${q.columns.join(',')}`] : []),
    ...(q.limit !== undefined ? [`limit: ${q.limit}`] : []),
  ];
  const page = over.page ?? q.page;
  if (page !== undefined && page > 1) parts.push(`page: ${page}`);
  const after = over.after ?? q.after;
  if (after) parts.push(`after: ${after}`);
  if (q.change?.length) parts.push('|', ...q.change.map((c) => `${c.field}: ${quote(c.value)}`));
  return parts.join(' ');
}

/** A date clause's value: `>=2026-11-01`, `<2026-12-01`, `2026-11-01..2026-11-30`, a day alone, or `-7d` for the last seven days. */
export function dateRange(field: string, value: string, today: string): { from?: string; to?: string } {
  const day = /^\d{4}-\d{2}-\d{2}$/;
  const back = /^-(\d{1,4})d$/.exec(value);
  const shift = (d: string, n: number): string => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
  if (back) return { from: shift(today, -Number(back[1])) };
  const range = /^(\d{4}-\d{2}-\d{2})?\.\.(\d{4}-\d{2}-\d{2})?$/.exec(value);
  if (range && (range[1] || range[2])) return { ...(range[1] ? { from: range[1] } : {}), ...(range[2] ? { to: shift(range[2], 1) } : {}) };
  const cmp = /^(>=|<=|>|<)(\d{4}-\d{2}-\d{2})$/.exec(value);
  if (cmp) {
    const d = cmp[2]!;
    switch (cmp[1]) {
      case '>=':
        return { from: d };
      case '>':
        return { from: shift(d, 1) };
      case '<':
        return { to: d };
      case '<=':
        return { to: shift(d, 1) };
    }
  }
  if (day.test(value)) return { from: value, to: shift(value, 1) };
  throw badRequest(`${field}: takes a day (2026-11-01), >=, >, <, or <= a day, a range (2026-11-01..2026-11-30), or -7d for the last seven days`);
}
