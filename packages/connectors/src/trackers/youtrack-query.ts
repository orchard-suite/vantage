/**
 * A YouTrack search as JQL, the one filter language the hub reads
 * (VAN-3052): a board's own query and a saved search. It reads `field:
 * value, value`, a minus before a value, `has:`, `#Resolved` and
 * `#Unresolved`, days, `and`, `or`, and parentheses. Anything else is said,
 * never guessed. The order a search asks for is its look, and is left out.
 */

/** A search as JQL, or what in it has no form there. */
export type QueryRead = { readonly jql: string } | { readonly problem: string };

/** The two names a search may give a project. */
interface ProjectNames {
  readonly shortName: string;
  readonly name: string;
}
const names = (p: ProjectNames, v: string): boolean => [p.shortName, p.name].some((n) => n.toLowerCase() === v.toLowerCase());

class Stop extends Error {}

const TERM = /(-)?(\{[^{}]+\}|[A-Za-z][\w ]*?)\s*:\s*((?:-?(?:\{[^{}]*\}|[^\s(),{}]+)(?:\s*\.\.\s*(?:\{[^{}]*\}|[^\s(),{}]+))?)(?:\s*,\s*-?(?:\{[^{}]*\}|[^\s(),{}]+))*)/y;
const bare = (v: string): string => v.trim().replace(/^\{(.*)\}$/, '$1').trim();
const quote = (v: string): string => `"${v.replace(/["\\]/g, '')}"`;

const TYPE = '"Issue Type"';

/** The names a search gives the fields JQL has its own word for. */
const FIELDS: Readonly<Record<string, string>> = { project: 'project', in: 'project', state: 'status', type: TYPE, assignee: 'assignee', for: 'assignee', 'assigned to': 'assignee', reporter: 'reporter', by: 'reporter', 'reported by': 'reporter', 'created by': 'reporter', created: 'created', updated: 'updated', 'resolved date': 'resolved', tag: '"Tags"', 'tagged as': '"Tags"', 'subtask of': 'parent' };
const DAYS: ReadonlySet<string> = new Set(['created', 'updated', 'resolved']);

/** A field and its values, as one JQL clause. */
function clause(field: string, values: readonly string[], not: boolean, say: string): string {
  if (field === 'status') {
    const settled = values.map((v) => (/^resolved$/i.test(v) ? true : /^unresolved$/i.test(v) ? false : undefined));
    if (values.length === 1 && settled[0] !== undefined) return `statusCategory ${settled[0] === not ? '!=' : '='} Done`;
    if (settled.some((x) => x !== undefined)) throw new Stop(`${say} mixes a state with whether it is resolved`);
  }
  if (DAYS.has(field)) {
    const v = values[0]!.toLowerCase();
    const back = /^\{?minus (\d+)([dw])\}?\s*\.\.\s*(?:\*|\{?(?:today|now)\}?)$/.exec(v);
    const from = back ? `-${back[1]}${back[2]}` : v === 'today' ? 'startOfDay()' : v === 'this week' ? '-7d' : undefined;
    if (values.length !== 1 || not || !from) throw new Stop(`${say} asks for a time this reading does not follow`);
    return `${field} >= ${from}`;
  }
  if (field === 'assignee' && values.length === 1 && /^unassigned$/i.test(values[0]!)) return `assignee is ${not ? 'not ' : ''}EMPTY`;
  const person = field === 'assignee' || field === 'reporter';
  const jql = `${field} ${not ? 'not in' : 'in'} (${values.map((v) => (person && /^me$/i.test(v) ? 'currentUser()' : quote(v))).join(', ')})`;
  // Leaving out a value keeps an issue whose field is empty, which JQL drops.
  return not && field.startsWith('"') && field !== TYPE ? `(${jql} OR ${field} is EMPTY)` : jql;
}

class Reader {
  private at = 0;
  constructor(private readonly text: string, private readonly project: ProjectNames | undefined) {}

  private skip(re: RegExp): RegExpExecArray | null {
    re.lastIndex = this.at;
    const m = re.exec(this.text);
    if (m) this.at = re.lastIndex;
    return m;
  }

  read(): string {
    const all = this.or();
    if (this.rest()) throw new Stop(`it says ${this.rest()}, which this reading does not follow`);
    return all;
  }

  private rest(): string {
    return this.text.slice(this.at).trim();
  }

  private or(): string {
    const parts = [this.and()];
    while (this.skip(/\s*or\b/iy)) parts.push(this.and());
    return parts.join(' OR ');
  }

  private and(): string {
    const parts: string[] = [];
    let last: string | undefined;
    for (;;) {
      const joined = this.skip(/\s*and\b/iy) !== null;
      if (!joined && parts.length && (!this.rest() || /^(\)|or\b)/i.test(this.rest()))) return parts.join(' AND ');
      const { field, jql } = this.one();
      // Two terms of one field with nothing between them are either, not both.
      if (!joined && field !== undefined && field === last) throw new Stop(`it names ${field.replaceAll('"', '')} twice with no and or or between`);
      last = field;
      parts.push(jql);
    }
  }

  private one(): { field?: string; jql: string } {
    if (this.skip(/\s*\(/y)) {
      const jql = this.or();
      if (!this.skip(/\s*\)/y)) throw new Stop('a ( is never closed');
      return { jql: `(${jql})` };
    }
    const mark = this.skip(/\s*(-)?#(\{[^{}]+\}|[^\s(),]+)/y);
    if (mark) {
      const v = bare(mark[2]!);
      const not = mark[1] !== undefined;
      if (/^(un)?resolved$/i.test(v)) return { jql: clause('status', [v], not, `#${v}`) };
      if (/^unassigned$/i.test(v)) return { jql: clause('assignee', [v], not, `#${v}`) };
      throw new Stop(`it says #${v} and not which field that is of`);
    }
    this.skip(/\s*/y);
    const term = this.skip(TERM);
    if (!term) throw new Stop(this.rest() ? `it searches for the words ${this.rest()}` : 'it ends where a field belongs');
    const name = bare(term[2]!);
    const said = term[3]!.split(/\s*,\s*(?![^{}]*\})/);
    const nots = said.map((v) => (v.startsWith('-') ? 1 : 0) !== (term[1] ? 1 : 0));
    if (new Set(nots).size > 1) throw new Stop(`${term[0]} both asks for and leaves out values`);
    const values = said.map((v) => bare(v.replace(/^-/, '')));
    if (/^has$/i.test(name)) return { jql: values.map((v) => `${quote(v)} is ${nots[0] ? '' : 'not '}EMPTY`).join(' AND ') };
    const field = FIELDS[name.toLowerCase()] ?? quote(name);
    const at = this.project;
    return { field, jql: clause(field, field === 'project' && at ? values.map((v) => (names(at, v) ? at.shortName : v)) : values, nots[0]!, term[0].trim()) };
  }
}

/** A search as JQL, the project by its short name; an empty one asks for everything. */
export function jqlOf(query: string, project?: ProjectNames): QueryRead {
  const text = query.replace(/\s*\b(?:sort|order) by:.*$/is, '').trim();
  if (!text) return { jql: '' };
  try {
    return { jql: new Reader(text, project).read() };
  } catch (err) {
    if (err instanceof Stop) return { problem: err.message };
    throw err;
  }
}

/** Whether a search asks for this project by name. */
export const asksFor = (query: string, project: ProjectNames): boolean =>
  [...query.matchAll(/\b(?:project|in):\s*((?:\{[^{}]*\}|[^\s(),{}]+)(?:\s*,\s*(?:\{[^{}]*\}|[^\s(),{}]+))*)/gi)].some((m) => m[1]!.split(/\s*,\s*(?![^{}]*\})/).some((v) => names(project, bare(v))));
