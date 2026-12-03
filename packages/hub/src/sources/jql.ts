/**
 * A Jira board's filter as an item query (VAN-3052, VAN-3042). Only a
 * filter that is clauses joined by AND translates, each on a field the
 * mirror maps: the project, the assignee, the status, its category, and
 * whether it is resolved. Anything else (OR, parentheses, functions but
 * currentUser(), a field the mirror does not map) does not, and the answer
 * says what stopped it; a board's filter is never guessed. The order a
 * filter asks for is the board's look, not its slice, and is left out.
 */

/** What the translation needs of the mirror: its project and how it names states and people. */
export interface JqlPlace {
  readonly project: string;
  /** A status by its name, lower case, to the state it maps to. */
  readonly states: ReadonlyMap<string, string>;
  /** A Jira account id to the person's email, or null when the mapping leaves them out. */
  readonly people: Readonly<Record<string, string | null>>;
}

export type JqlQuery =
  /** The query, empty when the filter is only the project; `person` when it is only one person's items. */
  | { readonly query: string; readonly person: boolean }
  | { readonly problem: string };

interface JqlClause {
  readonly field: string;
  readonly op: '=' | '!=' | 'in' | 'not in' | 'is' | 'is not';
  readonly values: readonly string[];
}

const unquote = (v: string): string => v.trim().replace(/^"(.*)"$/s, '$1').replace(/^'(.*)'$/s, '$1').replace(/\\"/g, '"');

/** The filter's clauses, or why it is not clauses joined by AND. */
function clausesOf(jql: string): JqlClause[] | string {
  const body = jql.replace(/\s+order\s+by\s+[\s\S]*$/i, '').trim();
  if (!body) return [];
  // Words inside quotes never split a clause.
  const parts: string[] = [];
  let at = 0;
  let quote: string | undefined;
  let depth = 0;
  for (let i = 0; i < body.length; i++) {
    const ch = body[i]!;
    if (quote) {
      if (ch === quote && body[i - 1] !== '\\') quote = undefined;
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '(') depth++;
    else if (ch === ')') depth--;
    else if (depth === 0 && /\s/.test(ch)) {
      const word = /^(and|or)\s/i.exec(body.slice(i + 1));
      if (word) {
        if (word[1]!.toLowerCase() === 'or') return 'it joins clauses with OR';
        parts.push(body.slice(at, i));
        at = i + 1 + word[0].length;
        i = at - 1;
      }
    }
  }
  parts.push(body.slice(at));
  const out: JqlClause[] = [];
  for (const raw of parts) {
    const part = raw.trim();
    const m = /^("[^"]+"|[\w.]+)\s*(not\s+in|is\s+not|!=|=|in|is)\s*([\s\S]+)$/i.exec(part);
    if (!m) return `it says ${part}, which is not a field compared with a value`;
    const op = m[2]!.toLowerCase().replace(/\s+/g, ' ') as JqlClause['op'];
    const rest = m[3]!.trim();
    const list = /^\(([\s\S]*)\)$/.exec(rest);
    if ((op === 'in' || op === 'not in') !== !!list) return `it says ${part}, which this reading does not follow`;
    const values = list ? list[1]!.split(',').map(unquote).filter(Boolean) : [unquote(rest)];
    out.push({ field: unquote(m[1]!).toLowerCase(), op, values });
  }
  return out;
}

const CATEGORIES: Readonly<Record<string, string>> = { 'to do': 'not-started', new: 'not-started', 'in progress': 'in-progress', indeterminate: 'in-progress', done: 'done' };

/** One clause as query words, and whether it names one person; a string says why it does not translate. */
function clauseQuery(c: JqlClause, at: JqlPlace): { words: string; person?: true } | string | undefined {
  const not = c.op === '!=' || c.op === 'not in' || c.op === 'is not';
  const say = `${c.field} ${c.op} ${c.values.join(', ')}`;
  switch (c.field) {
    case 'project':
      if (not || c.values.some((v) => v.toLowerCase() !== at.project.toLowerCase())) return `it names projects beyond ${at.project} (${say})`;
      return undefined;
    case 'assignee': {
      if (c.values.length !== 1 || c.op === 'is' || c.op === 'is not') return `its assignee clause names other than one person (${say})`;
      const v = c.values[0]!;
      const who = v.toLowerCase() === 'currentuser()' ? 'me' : at.people[v];
      if (!who) return `its assignee ${v} is nobody the mirror maps`;
      return { words: `${not ? '-' : ''}owner: ${who}`, ...(not ? {} : { person: true as const }) };
    }
    case 'status': {
      const ids = c.values.map((v) => at.states.get(v.toLowerCase()));
      if (ids.some((x) => x === undefined)) return `its status ${c.values.find((_, i) => ids[i] === undefined)} is not a state of the kind`;
      return { words: `${not ? '-' : ''}state: ${[...new Set(ids)].join(',')}` };
    }
    case 'statuscategory': {
      const classes = c.values.map((v) => CATEGORIES[v.toLowerCase()]);
      if (classes.some((x) => x === undefined)) return `its status category ${c.values.join(', ')} is not one Jira has`;
      return { words: `${not ? '-' : ''}state: ${[...new Set(classes)].join(',')}` };
    }
    case 'resolution':
      // Unresolved is open work; is EMPTY says the same.
      if (c.values.length === 1 && ((c.op === '=' && c.values[0]!.toLowerCase() === 'unresolved') || (c.op === 'is' && c.values[0]!.toLowerCase() === 'empty'))) return { words: 'state: open' };
      if (c.values.length === 1 && ((c.op === '!=' && c.values[0]!.toLowerCase() === 'unresolved') || (c.op === 'is not' && c.values[0]!.toLowerCase() === 'empty'))) return { words: '-state: open' };
      return `its resolution clause names a resolution (${say})`;
    default:
      return `it filters on ${c.field}, which the mirror does not map (${say})`;
  }
}

/** A board's filter as an item query, or what stops it. */
export function jqlQuery(jql: string, at: JqlPlace): JqlQuery {
  const clauses = clausesOf(jql);
  if (typeof clauses === 'string') return { problem: clauses };
  const words: string[] = [];
  let person = false;
  for (const c of clauses) {
    const q = clauseQuery(c, at);
    if (typeof q === 'string') return { problem: q };
    if (!q) continue;
    words.push(q.words);
    if (q.person) person = true;
  }
  return { query: words.join(' '), person: person && words.length === 1 };
}
