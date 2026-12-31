/**
 * The item query (VAN-3042): one short text that names a set of items,
 * read here into clauses. `owner: me state: open sort: age` is three
 * clauses; a word with no field is searched for; a clause with a leading
 * `-` keeps the items it does not match. The word `or` between clauses
 * makes alternatives and parentheses group them: `a b or c` is (a and b)
 * or c. After a `|` comes a change, the command form, applied to each item
 * found. Parsing knows no database; `query-compile.ts` turns the clauses
 * into the hub's one filter.
 */
import { tooLong } from '@vantage/model/too-long';
import { badRequest } from '../http.ts';

/** The fields a clause may name, each to one column or link of an item. */
export const QUERY_FIELDS = ['kind', 'base', 'key', 'state', 'class', 'owner', 'holder', 'asker', 'ref', 'watcher', 'working', 'agent', 'scope', 'delegated', 'label', 'tag', 'type', 'priority', 'horizon', 'parent', 'epic', 'plan', 'under', 'around', 'rests-on', 'link', 'proof', 'showcase', 'due', 'is', 'start', 'created', 'updated', 'moved', 'forecast', 'saved', 'workspace'] as const;
export type QueryField = (typeof QUERY_FIELDS)[number];

/** The words that shape the answer, not the set. */
export const ANSWER_FIELDS = ['sort', 'columns', 'limit', 'page', 'after'] as const;
type AnswerField = (typeof ANSWER_FIELDS)[number];

/** What a command may change on each item it found. */
export const CHANGE_FIELDS = ['move', 'note', 'label', 'tag', 'owner', 'scope', 'parent', 'plan', 'delegate', 'watch', 'hold', 'release', 'discard', 'restore'] as const;
export type ChangeField = (typeof CHANGE_FIELDS)[number];

export const SORTS = ['rank', 'plan', 'updated', 'created', 'age', 'key', 'forecast', 'lineup', 'target', 'asked'] as const;
export type Sort = (typeof SORTS)[number];

/** The columns a query may ask for beside each row's own fields. */
export const COLUMNS = ['parent', 'epic', 'plan', 'parts', 'waits-on', 'toward', 'decision', 'relates', 'duplicates', 'came-from', 'proof', 'owner', 'scope', 'asker', 'ref', 'created', 'moved', 'forecast', 'asked'] as const;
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

/** Clauses and words that must all hold, and groups of alternatives that each must hold once. */
export interface QueryBranch {
  readonly clauses: readonly Clause[];
  readonly words: readonly string[];
  readonly any?: readonly QueryAlternatives[];
}

/** Alternatives joined by `or`: an item is found when any one of them holds. */
export type QueryAlternatives = readonly QueryBranch[];

export interface ParsedQuery extends QueryBranch {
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

type Token = { readonly field?: string; readonly value: string; readonly not: boolean; readonly mark?: '|' | '(' | ')' | 'or' };

/** The query's text split into tokens: `field: value`, a quoted phrase, a word, `or`, a parenthesis, or `|`. A value may be quoted, and holds a parenthesis only in quotes. */
function tokens(text: string): Token[] {
  const out: Token[] = [];
  const re = /\s*(?:(\|)|([()])|(-?)([a-z][a-z-]*):\s*(?:"([^"]*)"|([^\s()]*))|"([^"]*)"|([^\s()]+))/gy;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) && m[0].length) {
    if (m[1]) out.push({ value: '', not: false, mark: '|' });
    else if (m[2]) out.push({ value: '', not: false, mark: m[2] as '(' | ')' });
    else if (m[4]) out.push({ field: m[4], value: m[5] ?? m[6] ?? '', not: m[3] === '-' });
    else if (m[7] !== undefined) out.push({ value: m[7], not: false });
    else if (m[8]) out.push(m[8] === 'or' ? { value: '', not: false, mark: 'or' } : { value: m[8], not: false });
  }
  return out;
}

/** A field another tool names that means one of ours. */
const FIELD_ALIAS: Readonly<Record<string, QueryField>> = { space: 'workspace' };

/** Whether text names a set by its clauses and not only by words: it holds a field a clause may name, as `state: ready`. A sentence with a colon in it is not a query. */
export function readsAsQuery(text: string): boolean {
  return [...text.matchAll(/(?:^|[\s(])-?([a-z][\w-]*):/gi)].some((m) => {
    const f = m[1]!.toLowerCase();
    return (QUERY_FIELDS as readonly string[]).includes(f) || (ANSWER_FIELDS as readonly string[]).includes(f) || f in FIELD_ALIAS;
  });
}

const hint = 'fields: ' + QUERY_FIELDS.join(', ') + '; answer: ' + ANSWER_FIELDS.join(', ') + '; guide#queries';

interface Answer {
  sort?: ParsedQuery['sort'];
  columns: Column[];
  limit?: number;
  page?: number;
  after?: string;
}

/** An answer word, kept on the answer. */
function answerWord(t: Token, a: Answer): void {
  if (t.not) throw badRequest(`${t.field} shapes the answer and takes no -`);
  const f = t.field as AnswerField;
  if (f === 'sort') {
    const desc = t.value.startsWith('-');
    const by = desc ? t.value.slice(1) : t.value;
    if (!(SORTS as readonly string[]).includes(by)) throw badRequest(`sort is one of ${SORTS.join(', ')}, with - before it to turn it round`);
    a.sort = { by: by as Sort, desc };
  } else if (f === 'columns') {
    for (const c of t.value.split(',').map((x) => x.trim()).filter(Boolean)) {
      if (!(COLUMNS as readonly string[]).includes(c)) throw badRequest(`${c} is not a column; columns are ${COLUMNS.join(', ')}`);
      if (!a.columns.includes(c as Column)) a.columns.push(c as Column);
    }
  } else if (f === 'after') {
    if (!/^[A-Z][A-Z0-9]{1,11}-\d{1,9}$/.test(t.value.toUpperCase())) throw badRequest('after: names an item by its key, SW-12');
    a.after = t.value.toUpperCase();
  } else {
    const n = Number(t.value);
    if (!Number.isInteger(n) || n < 1) throw badRequest(`${f} is a whole number from 1`);
    if (f === 'limit') a.limit = n;
    else a.page = n;
  }
}

interface Branch {
  clauses: Clause[];
  words: string[];
  any: QueryAlternatives[];
}

const blank = (): Branch => ({ clauses: [], words: [], any: [] });
const isEmpty = (b: Branch): boolean => !b.clauses.length && !b.words.length && !b.any.length;
const branchOf = (b: Branch): QueryBranch => ({ clauses: b.clauses, words: b.words, ...(b.any.length ? { any: b.any } : {}) });

/** Reads alternatives up to a `)`, a `|`, or the end; `depth` is how many groups are open. */
function alternatives(toks: readonly Token[], at: { i: number }, depth: number, a: Answer): Branch[] {
  const out: Branch[] = [];
  let cur = blank();
  for (; at.i < toks.length; at.i++) {
    const t = toks[at.i]!;
    if (t.mark === '|') {
      if (depth) throw badRequest('a group closes before the | and its change');
      break;
    }
    if (t.mark === ')') {
      if (!depth) throw badRequest('a ) closes no group');
      break;
    }
    if (t.mark === 'or') {
      if (isEmpty(cur)) throw badRequest('or stands between two sets of clauses');
      out.push(cur);
      cur = blank();
      continue;
    }
    if (t.mark === '(') {
      at.i++;
      const inner = alternatives(toks, at, depth + 1, a);
      if (toks[at.i]?.mark !== ')') throw badRequest('a ( is never closed');
      if (inner.length === 1) {
        cur.clauses.push(...inner[0]!.clauses);
        cur.words.push(...inner[0]!.words);
        cur.any.push(...inner[0]!.any);
      } else cur.any.push(inner.map(branchOf));
      continue;
    }
    if (!t.field) {
      if (t.value.trim()) cur.words.push(t.value.trim());
      continue;
    }
    if ((ANSWER_FIELDS as readonly string[]).includes(t.field)) {
      if (depth) throw badRequest(`${t.field} shapes the answer; it stands outside parentheses`);
      answerWord(t, a);
      continue;
    }
    // The words people bring from other tools read as ours: space for workspace, @me and @today for me and today (VAN-5073).
    const field = FIELD_ALIAS[t.field] ?? t.field;
    if (!(QUERY_FIELDS as readonly string[]).includes(field)) throw badRequest(`${t.field} is not a field a query names; ${hint}`);
    if (!t.value) throw badRequest(`${t.field}: needs a value`);
    cur.clauses.push({ field: field as QueryField, value: /^@(me|today|yesterday)$/.test(t.value) ? t.value.slice(1) : t.value, not: t.not });
  }
  if (isEmpty(cur)) {
    if (out.length) throw badRequest('or stands between two sets of clauses');
    if (depth) throw badRequest('a group holds clauses: (state: open or owner: me)');
  }
  out.push(cur);
  return out;
}

/** Reads a query's text, or refuses it with what it may say. */
export function parseQuery(text: string): ParsedQuery {
  if (text.length > QUERY_MAX) throw badRequest(tooLong('query', text.length, `a query is at most ${QUERY_MAX} characters`));
  const toks = tokens(text);
  const a: Answer = { columns: [] };
  const at = { i: 0 };
  const top = alternatives(toks, at, 0, a);
  const change: ChangeClause[] = [];
  if (at.i < toks.length) {
    // What is left starts with the |.
    for (const t of toks.slice(at.i + 1)) {
      if (t.mark === '|') throw badRequest('a query has one | before its change');
      if (t.mark) throw badRequest(`after | comes a change as field: value; "${t.mark}" is not one`);
      // A discard and a restore need no value: the note says why (VAN-3109).
      const bare = t.value.trim();
      if (!t.field && (bare === 'discard' || bare === 'restore')) {
        change.push({ field: bare, value: '' });
        continue;
      }
      if (!t.field) throw badRequest(`after | comes a change as field: value; "${t.value}" is not one. A change is ${CHANGE_FIELDS.join(', ')}`);
      if (!(CHANGE_FIELDS as readonly string[]).includes(t.field) || t.not) throw badRequest(`${t.not ? '-' : ''}${t.field} is not a change; a change is ${CHANGE_FIELDS.join(', ')}`);
      change.push({ field: t.field as ChangeField, value: t.value });
    }
    if (!change.length) throw badRequest(`after | comes the change: ${CHANGE_FIELDS.join(', ')}`);
  }
  const set: QueryBranch = top.length === 1 ? branchOf(top[0]!) : { clauses: [], words: [], any: [top.map(branchOf)] };
  return { ...set, ...(a.sort ? { sort: a.sort } : {}), columns: a.columns, ...(a.limit !== undefined ? { limit: a.limit } : {}), ...(a.page !== undefined ? { page: a.page } : {}), ...(a.after ? { after: a.after } : {}), change };
}

/** One clause as a query writes it, its value quoted where it holds a space. */
export const clauseText = (c: { readonly field: string; readonly value: string; readonly not?: boolean }): string => `${c.not ? '-' : ''}${c.field}: ${quote(c.value)}`;

const quote = (v: string): string => (/[\s"|()]/.test(v) || v === '' || v === 'or' ? `"${v.replace(/"/g, '')}"` : v);

/** A branch written back as text: its clauses, its words, then each group of alternatives in parentheses. */
function branchText(b: QueryBranch): string {
  return [...b.clauses.map(clauseText), ...b.words.map(quote), ...(b.any ?? []).map((alts) => `(${alts.map(branchText).join(' or ')})`)].join(' ');
}

/** A query written back as text, in a fixed order, so the same set has one text and a page's call can be built from it. */
export function queryText(q: Omit<ParsedQuery, 'change'> & { readonly change?: readonly ChangeClause[] }, over: { readonly page?: number; readonly after?: string } = {}): string {
  const parts = [
    ...(q.clauses.length || q.words.length || q.any?.length ? [branchText(q)] : []),
    ...(q.sort ? [`sort: ${q.sort.desc ? '-' : ''}${q.sort.by}`] : []),
    ...(q.columns.length ? [`columns: ${q.columns.join(',')}`] : []),
    ...(q.limit !== undefined ? [`limit: ${q.limit}`] : []),
  ];
  const page = over.page ?? q.page;
  if (page !== undefined && page > 1) parts.push(`page: ${page}`);
  const after = over.after ?? q.after;
  if (after) parts.push(`after: ${after}`);
  if (q.change?.length) parts.push('|', ...q.change.map((c) => clauseText({ field: c.field, value: c.value })));
  return parts.join(' ');
}

/** A date clause's value: `>=2026-11-01`, `<2026-12-01`, `2026-11-01..2026-11-30`, a day alone, or `-7d` for the last seven days. */
export function dateRange(field: string, value: string, today: string): { from?: string; to?: string } {
  const day = /^\d{4}-\d{2}-\d{2}$/;
  const back = /^-(\d{1,4})d$/.exec(value);
  const shift = (d: string, n: number): string => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
  if (back) return { from: shift(today, -Number(back[1])) };
  if (value === 'today') return { from: today, to: shift(today, 1) };
  if (value === 'yesterday') return { from: shift(today, -1), to: today };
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
  throw badRequest(`${field}: takes today, yesterday, a day (2026-11-01), >=, >, <, or <= a day, a range (2026-11-01..2026-11-30), or -7d for the last seven days`);
}

/**
 * Queries that must all hold, as one text. A part whose alternatives stand
 * at its top is written with them in parentheses, so its `or` never reaches
 * past it into the next part. A part that does not read is kept as it is,
 * and the joined query refuses it with its own reason.
 */
export function allOf(...parts: readonly (string | undefined)[]): string {
  return parts
    .map((t) => t?.trim())
    .filter((t): t is string => !!t)
    .map((t) => {
      try {
        const q = parseQuery(t);
        return q.any?.length && !q.change.length ? queryText(q) : t;
      } catch {
        return t;
      }
    })
    .join(' ');
}
