/**
 * A Jira board's filter as an item query (VAN-3052, VAN-3042). The filter
 * is read as Jira reads it, AND binding tighter than OR, with parentheses,
 * and written back with `or` and groups. Each clause names a field the
 * mirror maps: the project, the assignee, the status, its category,
 * whether it is resolved, or a field the mapping fills as a label (a
 * client program, a project number), each value as the mapping maps it.
 * A day a ticket was resolved is the day its item came
 * to the state that closed it. A clause on another project holds none of this mirror's items, so it
 * falls away from an OR and empties an AND; what the filter shows of other
 * projects is named, never guessed. A status the project's workflow lacks
 * is another project's too, since Jira keeps no filter that names a status
 * it does not have. A parent is the item its ticket became. A person or a
 * parent the hub does not hold is left out of a list that names others,
 * and the answer says so. Anything else (NOT, a function but
 * currentUser(), a field the mirror does not map, an operator such as ~, a
 * time finer than a day)
 * stops the translation, and the answer says what stopped it. The order a
 * filter asks for is the board's look, not its slice, and is left out.
 */

/** A field a filter names, as the label it fills here: its values to the label's, and each of its values, in lower case, that is any of several here. */
export interface JqlLabel {
  readonly label: string;
  readonly values?: Readonly<Record<string, string>> | undefined;
  readonly several?: Readonly<Record<string, readonly string[]>> | undefined;
}

/** What a value of the field is here; a value may name its place in brackets, as a request type does its portal. */
const meant = (l: JqlLabel, v: string): readonly string[] => l.several?.[v.toLowerCase()] ?? l.several?.[v.toLowerCase().replace(/\s*\([^()]*\)$/, '')] ?? [l.values?.[v] ?? v];

/** What the translation needs of the mirror: its project and how it names states, people, and the fields it keeps as labels. */
export interface JqlPlace {
  readonly project: string;
  /** The project's other names in a filter: its id and its name. */
  readonly alias?: readonly string[];
  /** A status by its name, lower case, to the state it maps to. */
  readonly states: ReadonlyMap<string, string>;
  /** Statuses, lower case, that no state clause tells apart from another's. */
  readonly unclear?: ReadonlySet<string>;
  /** Each of Jira's status categories (not-started, in-progress, done) to the states of the statuses it files there, whatever class the mapping gave them; a category missing here is one no state clause tells apart. */
  readonly categories?: ReadonlyMap<string, readonly string[]>;
  /** A Jira account id to the person's email, or null when the mapping leaves them out. */
  readonly people: Readonly<Record<string, string | null>>;
  /** The key of the item each parent a filter names became, by its ticket's key in upper case; without it, no parent is read. */
  readonly parents?: ReadonlyMap<string, string>;
  /** A field the mapping fills as a label, by its name in lower case: the label, and its values to the label's where the mapping maps them. */
  readonly labels?: ReadonlyMap<string, JqlLabel>;
  /** The ticket types the items this is asked of come from, in lower case; without them, a type is a field like any other. */
  readonly types?: ReadonlySet<string>;
  /** Asked of items as the hub keeps them once the tracker no longer does (a rule), so an item with no owner is one nobody holds. */
  readonly live?: true;
}

export type JqlQuery =
  /** The query, empty when the filter is only the project; `person` when it is only one person's items; `others`, the projects it also shows; `partly`, what of a list it leaves out. */
  | { readonly query: string; readonly person: boolean; readonly others: readonly string[]; readonly partly?: readonly string[] }
  /** Why it does not translate; `never` when it does, and holds none of this mirror's items. */
  | { readonly problem: string; readonly never?: true };

type Tok = { readonly t: 'word' | 'str' | 'fn' | '(' | ')' | ','; readonly v: string };

class Stop extends Error {}
const stop = (why: string): never => {
  throw new Stop(why);
};

function lex(text: string): Tok[] {
  const out: Tok[] = [];
  const re = /\s*(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|([(),])|([^\s(),"']+)(\((?:[^()"]|"[^"]*")*\))?)/gy;
  let m: RegExpExecArray | null;
  while (re.lastIndex < text.length && (m = re.exec(text)) && m[0].length) {
    if (m[1] !== undefined || m[2] !== undefined) out.push({ t: 'str', v: (m[1] ?? m[2]!).replace(/\\(.)/g, '$1') });
    else if (m[3]) out.push({ t: m[3] as '(' | ')' | ',', v: m[3] });
    else if (m[5]) out.push({ t: 'fn', v: `${m[4]}${m[5]}` });
    else out.push({ t: 'word', v: m[4]! });
  }
  if (re.lastIndex < text.trimEnd().length) stop(`it says ${text.slice(re.lastIndex).trim()}, which this reading does not follow`);
  return out;
}

/** A translated part: query text, alternatives, or always (true) or never (false) for this mirror's items. */
type Part = string | boolean | { readonly or: readonly string[] };

const OPS = ['=', '!=', 'in', 'not in', 'is', 'is not', '<', '<=', '>', '>='] as const;
type Op = (typeof OPS)[number];

const CATEGORIES: Readonly<Record<string, string>> = { 'to do': 'not-started', new: 'not-started', 'in progress': 'in-progress', indeterminate: 'in-progress', done: 'done' };

/** A part as query text: alternatives in one group. */
const textOf = (p: Part): string => (typeof p === 'object' ? `(${p.or.join(' or ')})` : typeof p === 'string' ? p : '');

/** Alternatives as one group, nested ones flattened; a branch that always holds makes the group hold always. */
function anyOf(parts: readonly Part[]): Part {
  if (parts.includes(true)) return true;
  const branches = parts.flatMap((p) => (typeof p === 'object' ? p.or : typeof p === 'string' ? [p] : []));
  if (!branches.length) return false;
  return branches.length === 1 ? branches[0]! : { or: branches };
}

function allOfParts(parts: readonly Part[]): Part {
  if (parts.includes(false)) return false;
  const kept = parts.filter((p) => p !== true && p !== '');
  // One part alone stays as it is, so alternatives in it join the alternatives around it.
  if (kept.length === 1) return kept[0]!;
  const texts = kept.map(textOf);
  return texts.length ? texts.join(' ') : true;
}

const EMPTY = /^(empty|null)$/i;

/** The fields Jira names a ticket's parent by: its own, and the two older ones. */
const PARENT_FIELDS: readonly string[] = ['parent', 'epic link', 'parent link'];

const quoted = (v: string): string => (/[\s"()]/.test(v) || v === 'or' ? `"${v.replace(/"/g, '')}"` : v);

class Reader {
  private i = 0;
  readonly others = new Set<string>();
  readonly partly = new Set<string>();
  private persons = 0;
  private clauses = 0;
  constructor(private readonly toks: readonly Tok[], private readonly at: JqlPlace) {}

  private peek(): Tok | undefined {
    return this.toks[this.i];
  }
  private word(v: string): boolean {
    const t = this.peek();
    return t?.t === 'word' && t.v.toLowerCase() === v;
  }

  read(): { part: Part; person: boolean } {
    const part = this.or();
    if (this.i < this.toks.length) stop(`it says ${this.toks.slice(this.i).map((t) => t.v).join(' ')}, which this reading does not follow`);
    return { part, person: this.persons === 1 && this.clauses === 1 };
  }

  private or(): Part {
    const parts = [this.and()];
    while (this.word('or')) {
      this.i++;
      parts.push(this.and());
    }
    return anyOf(parts);
  }

  private and(): Part {
    const parts = [this.unary()];
    while (this.word('and')) {
      this.i++;
      parts.push(this.unary());
    }
    return allOfParts(parts);
  }

  private unary(): Part {
    if (this.word('not')) stop('it uses NOT, which this reading does not follow');
    if (this.peek()?.t === '(') {
      this.i++;
      const inner = this.or();
      if (this.peek()?.t !== ')') stop('a ( is never closed');
      this.i++;
      return inner;
    }
    return this.clause();
  }

  private value(): string[] {
    const t = this.peek();
    if (t?.t === '(') {
      this.i++;
      const out: string[] = [];
      while (this.peek() && this.peek()!.t !== ')') {
        const v = this.peek()!;
        if (v.t === ',') {
          this.i++;
          continue;
        }
        if (v.t === '(') stop('a list holds a list, which this reading does not follow');
        out.push(v.v);
        this.i++;
      }
      if (this.peek()?.t !== ')') stop('a list is never closed');
      this.i++;
      return out;
    }
    if (!t || t.t === ')' || t.t === ',') stop('a clause has no value');
    this.i++;
    return [t!.v];
  }

  private op(): Op {
    const t = this.peek();
    if (!t || (t.t !== 'word' && t.t !== 'fn')) return stop('a clause has no operator');
    const w = t.v.toLowerCase();
    this.i++;
    if ((w === 'not' || w === 'is') && this.word(w === 'not' ? 'in' : 'not')) {
      this.i++;
      return w === 'not' ? 'not in' : 'is not';
    }
    if ((OPS as readonly string[]).includes(w)) return w as Op;
    return stop(`it compares with ${t.v}, which this reading does not follow`);
  }

  private clause(): Part {
    const f = this.peek();
    if (!f || (f.t !== 'word' && f.t !== 'str')) return stop(`it says ${f?.v ?? 'nothing'} where a field belongs`);
    this.i++;
    // An = written against its field (status=Done) is the field and the operator.
    const glued = f.t === 'word' ? /^(.+?)(!=|<=|>=|=|<|>)(.*)$/.exec(f.v) : null;
    const named = (glued ? glued[1]! : f.v).trim();
    // cf[11242] is a custom field by its id; Name[Dropdown] names a field with its type.
    const cf = /^cf\[(\d+)\]$/i.exec(named);
    const field = cf ? `customfield_${cf[1]}` : named.replace(/\[[^\]]*\]$/, '').trim().toLowerCase();
    let op: Op;
    let values: string[];
    if (glued) {
      op = glued[2] as Op;
      values = glued[3] ? [glued[3]] : this.value();
    } else {
      op = this.op();
      values = this.value();
    }
    if (field !== 'project') this.clauses++;
    return this.translate(field, op, values);
  }

  /** A clause on a day: `updated <= -14d` is what nothing touched in the last 14 days. */
  private day(field: string, op: Op, value: string, say: string): Part {
    const back = /^-(\d{1,4})([dw])$/.exec(value);
    if (back && ['<', '<=', '>', '>='].includes(op)) return `${op.startsWith('<') ? '-' : ''}${field}: -${Number(back[1]) * (back[2] === 'w' ? 7 : 1)}d`;
    const at = /^startofday\(\)$/i.test(value) ? 'today' : /^(\d{4})[-/](\d{2})[-/](\d{2})$/.exec(value)?.slice(1).join('-');
    if (at === 'today' && (op === '>=' || op === '<')) return `${op === '<' ? '-' : ''}${field}: -0d`;
    if (at && at !== 'today' && (op === '>=' || op === '<')) return `${field}: ${op}${at}`;
    return stop(`its clause ${say} asks for a time this reading does not follow`);
  }

  private parent(parents: ReadonlyMap<string, string>, op: Op, values: readonly string[], say: string): Part {
    const not = op === '!=' || op === 'not in' || op === 'is not';
    if (values.length === 1 && EMPTY.test(values[0]!)) return `${not ? '-' : ''}parent: none`;
    if (op === 'is' || op === 'is not') return stop(`its parent clause says ${say}`);
    const none = values.some((v) => EMPTY.test(v));
    const named = values.filter((v) => !EMPTY.test(v));
    const lost = named.filter((v) => !parents.has(v.toUpperCase()));
    if (lost.length === values.length) return stop(`it names the parent ${lost.join(', ')}, which no mirror here holds yet`);
    if (lost.length) this.partly.add(`what sits under ${lost.join(', ')}, which no mirror here holds yet`);
    const each = [...named.flatMap((v) => parents.get(v.toUpperCase()) ?? []).map((k) => `parent: ${k}`), ...(none ? ['parent: none'] : [])];
    // Jira's != leaves out a ticket whose field is empty.
    return not ? [...each.map((x) => `-${x}`), ...(none ? [] : ['-parent: none'])].join(' ') : anyOf(each);
  }

  private translate(field: string, op: Op, values: readonly string[]): Part {
    const not = op === '!=' || op === 'not in' || op === 'is not';
    const say = `${field} ${op} ${values.join(', ')}`;
    const many = op === 'in' || op === 'not in';
    if (!many && values.length !== 1) stop(`its clause ${say} names a list where one value belongs`);
    switch (field) {
      case 'project': {
        if (op === 'is' || op === 'is not') return stop(`its project clause says ${say}`);
        const names = new Set([this.at.project, ...(this.at.alias ?? [])].map((n) => n.toLowerCase()));
        const mine = values.some((v) => names.has(v.toLowerCase()));
        for (const v of values) if (!names.has(v.toLowerCase())) this.others.add(v);
        return not ? !mine : mine;
      }
      case 'assignee': {
        const none = values.some((v) => EMPTY.test(v));
        if (none && !this.at.live) return stop(`it asks who has no assignee (${say}), and an item here keeps the last person its ticket named`);
        if ((op === 'is' || op === 'is not') && !(none && values.length === 1)) return stop(`its assignee clause says ${say}`);
        const me = (v: string): boolean => v.toLowerCase() === 'currentuser()';
        const group = values.find((v) => v.endsWith(')') && !me(v));
        if (group !== undefined) return stop(`it names people by ${group}, which this reading does not follow`);
        const who = [...new Set(values.flatMap((v) => (me(v) ? 'me' : EMPTY.test(v) ? 'none' : (this.at.people[v] ?? []))))];
        const lost = values.filter((v) => !me(v) && !EMPTY.test(v) && !this.at.people[v]).length;
        if (!who.length) return stop(values.length === 1 ? `its assignee ${values[0]} is nobody the mirror maps` : `it names ${values.length} people, none of them anyone the mirror maps`);
        if (lost) this.partly.add(`${lost} of the ${values.length} people it names, whom the mirror does not map`);
        if (!not && !none && values.length === 1) this.persons++;
        // Jira's != leaves out a ticket whose field is empty.
        return not ? [...new Set([...who.map((w) => `-owner: ${w}`), '-owner: none'])].join(' ') : anyOf(who.map((w) => `owner: ${w}`));
      }
      case 'status': {
        if (op === 'is' || op === 'is not') return stop(`its status clause says ${say}`);
        const unclear = values.find((v) => this.at.unclear?.has(v.toLowerCase()));
        if (unclear !== undefined) return stop(`its status ${unclear} shares a state here with another status`);
        const ids = values.flatMap((v) => this.at.states.get(v.toLowerCase()) ?? []);
        // No ticket of this project is ever in a status its workflow lacks.
        if (!ids.length) return not;
        return `${not ? '-' : ''}state: ${[...new Set(ids)].join(',')}`;
      }
      case 'statuscategory': {
        const classes = values.map((v) => CATEGORIES[v.toLowerCase()]);
        if (classes.some((x) => x === undefined)) return stop(`its status category ${values.join(', ')} is not one Jira has`);
        // Jira's own category, as its statuses: Done's holds Canceled, whatever class the mapping gave it.
        const unclear = values.find((_, i) => !this.at.categories?.has(classes[i]!));
        if (unclear !== undefined) return stop(`its status category ${unclear} shares a state here with a status of another`);
        const ids = [...new Set(classes.flatMap((c) => this.at.categories?.get(c!) ?? []))];
        if (!ids.length) return not;
        return `${not ? '-' : ''}state: ${ids.join(',')}`;
      }
      case 'resolution': {
        const v = values[0]!.toLowerCase();
        if (values.length === 1 && ((op === '=' && v === 'unresolved') || (op === 'is' && v === 'empty'))) return 'state: open';
        if (values.length === 1 && ((op === '!=' && v === 'unresolved') || (op === 'is not' && v === 'empty'))) return '-state: open';
        return stop(`its resolution clause names a resolution (${say})`);
      }
      case 'reporter': {
        const who = values.map((v) => (v.toLowerCase() === 'currentuser()' ? 'me' : this.at.people[v]));
        if (op === 'is' || op === 'is not' || who.some((w) => !w)) return stop(`its reporter clause names nobody the mirror maps (${say})`);
        return not ? who.map((w) => `-asker: ${w!}`).join(' ') : anyOf(who.map((w) => `asker: ${w!}`));
      }
      case 'resolved':
        // An item that is done, or that ended another way, and came there since.
        return values.length === 1 && op.startsWith('>') ? `-state: open ${this.day('moved', op, values[0]!, say)}` : stop(`its clause ${say} asks for a time this reading does not follow`);
      case 'created':
      case 'updated':
        return this.day(field, op, values[0]!, say);
      default: {
        if (PARENT_FIELDS.includes(field) && this.at.parents) return this.parent(this.at.parents, op, values, say);
        if (this.at.types && (field === 'issuetype' || field === 'type') && op !== 'is' && op !== 'is not') {
          const named = new Set(values.map((v) => v.toLowerCase()));
          const held = [...this.at.types].filter((t) => named.has(t)).length;
          if (!held) return not;
          if (held === this.at.types.size) return !not;
        }
        const l = this.at.labels?.get(field === 'issuetype' || field === 'type' ? 'issue type' : field);
        if (!l) return stop(`it filters on ${field}, which the mirror does not map (${say})`);
        if (op === 'is' || op === 'is not') {
          if (values[0]!.toLowerCase() !== 'empty') return stop(`its clause ${say} names no value this reading follows`);
          return `${op === 'is' ? '-' : ''}label: ${l.label}=*`;
        }
        if (!['=', '!=', 'in', 'not in'].includes(op)) return stop(`its clause ${say} asks for more or less than a value, which this reading does not follow`);
        const each = [...new Set(values.flatMap((v) => meant(l, v)))].map((v) => `label: ${quoted(`${l.label}=${v}`)}`);
        return not ? [...each.map((x) => `-${x}`), `label: ${l.label}=*`].join(' ') : anyOf(each);
      }
    }
  }
}

/** A board's filter, or what a rule asks, as an item query, or what stops it. */
export function jqlQuery(jql: string, at: JqlPlace): JqlQuery {
  const body = jql.replace(/\s+order\s+by\s+[^"]*$/i, '').replace(/^\s*order\s+by\s+[^"]*$/i, '').trim();
  try {
    if (!body) return { query: '', person: false, others: [] };
    const r = new Reader(lex(body), at);
    const { part, person } = r.read();
    if (part === false) return { problem: `it holds none of ${at.project}'s items`, never: true };
    return { query: part === true ? '' : textOf(part), person, others: [...r.others], ...(r.partly.size ? { partly: [...r.partly] } : {}) };
  } catch (err) {
    if (err instanceof Stop) return { problem: err.message };
    throw err;
  }
}

/** What a filter may name that only the hub can look up: each word that reads as a ticket's key, and every word, any of which may be a person's account. */
export function namedIn(jql: string): { readonly keys: readonly string[]; readonly words: readonly string[] } {
  let toks: Tok[];
  try {
    toks = lex(jql);
  } catch (err) {
    if (err instanceof Stop) return { keys: [], words: [] };
    throw err;
  }
  const words = toks.flatMap((t) => (t.t === 'word' || t.t === 'str' ? (/^(?:[^=]*=)?(.*)$/s.exec(t.v)?.[1] ?? []) : [])).filter(Boolean);
  return { keys: words.filter((w) => /^[A-Za-z][A-Za-z0-9_]*-\d+$/.test(w)).map((w) => w.toUpperCase()), words };
}
