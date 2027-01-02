/**
 * What a filter of the work list and of the map picks by (VAN-5073,
 * VAN-3180), pure: the fields, what each offers with how many rows a
 * choice would leave, and the words a chip reads as. A count is shown only
 * where the rows in hand can say it for sure; where only the hub knows,
 * the choice stands with no number.
 */
import { chipsIn, judged, leavesAside, OPEN, picked, readQuery, rowsIn, ticked, viewNamed, type Chip } from '../../../../hub/src/web/orchestrate-filter.ts';
import { LOOK_TEXT } from '../../../../hub/src/tracking/look-shape.ts';
import type { OrchestratePage } from '../../../../hub/src/web/orchestrate-page-model.ts';
import type { WorkRow } from '../../../../hub/src/web/orchestrate-work-model.ts';
import { PRIORITIES, STAND_WORD } from '../../../../hub/src/web/worklist-model.ts';
import { byName, cap, dayText, isNarrowed, namesOf, sizeWord, typeWord, type InView } from '../orchestrate-model.ts';

export const FIELDS = ['start', 'type', 'priority', 'size', 'plan', 'epic', 'scope', 'tag', 'link', 'site', 'owner', 'due', 'holder', 'asker', 'created', 'updated', 'kind', 'ref'] as const;
export type Field = (typeof FIELDS)[number];
export const FIELD_WORD: Readonly<Record<Field, string>> = { start: 'State', type: 'Type', priority: 'Priority', size: 'Size', plan: 'In plan', epic: 'Epic', scope: 'Program', tag: 'Tag', link: 'Goal', site: 'Domain and feature', owner: 'Owner', due: 'Due', holder: 'Working on it', asker: 'Filed by', created: 'Filed', updated: 'Updated', kind: 'Kind', ref: 'Outside link' };
/** What the map is picked by: it draws open work alone, so it asks less. */
export const MAP_FIELDS: readonly Field[] = ['type', 'priority', 'size', 'start', 'tag', 'scope', 'epic', 'plan', 'asker', 'ref', 'updated', 'link'];
/** Lists that take several picks; in any other, one takes the place of another. */
export const SEVERAL: ReadonlySet<Field> = new Set(['start', 'type', 'priority', 'size', 'tag']);

/** The facts a row in hand says of itself. */
const LOCAL: ReadonlySet<string> = new Set(['freed', 'needs-look']);
const DAY_MS = 86_400_000;
const back = (today: string, days: number): string => new Date(Date.parse(`${today}T00:00:00Z`) - days * DAY_MS).toISOString().slice(0, 10);
const DAYS: readonly (readonly [string, string])[] = [['today', 'Today'], ['-7d', 'Last 7 days'], ['-30d', 'Last 30 days']];
/** The rows with nothing there, as the list of a field and its chip name them. */
const NONE: Readonly<Partial<Record<Field, readonly [string, string]>>> = {
  type: ['No type yet', 'No type'],
  priority: ['No priority', 'No priority'],
  size: ['Not sized', 'Not sized'],
  plan: ['In no plan', 'In no plan'],
  epic: ['In no epic', 'In no epic'],
  tag: ['No tag', 'No tag'],
  site: ['No feature yet', 'No feature'],
  owner: ['Nobody', 'No owner'],
  holder: ['Nobody', 'Nobody on it'],
  ref: ['Has none', 'No outside link'],
};

export interface Choice {
  readonly value: string;
  readonly text: string;
  /** How many rows it would leave; none where only the hub can count. */
  readonly n?: number;
  readonly on: boolean;
}

/** What a field's choices are read against: the query its ticks are in, and the one the rest of the filter makes, with a view's own rule beside it. */
export interface ChoiceAt {
  readonly on: string;
  readonly rest: string;
  readonly rule?: string | undefined;
}

const refStem = (ref: string): string => /^[A-Za-z]+-/.exec(ref)?.[0] ?? ref;

/** The rows the rest of the filter leaves, and whether they are all of them for sure. */
function left(p: OrchestratePage, field: Field, at: ChoiceAt, today: string): { readonly rows: readonly WorkRow[]; readonly sure: boolean } {
  const w = p.work!;
  const q = readQuery(at.rest);
  const answered = w.filter.query === at.rest && w.filter.keys !== undefined;
  // Work set aside is a choice of State only once something asks for it.
  const rows = [...rowsIn(w.rows, { query: at.rest, ...(at.rule ? { view: at.rule } : {}), ...(p.program ? { program: p.program } : {}), who: w.askers }, answered ? new Set(w.filter.keys) : undefined, today), ...(w.filter.query === at.rest ? (w.filter.extra ?? []).filter((r) => !p.program || r.lane === p.program) : [])];
  const open = !!q && q.clauses.some((c) => !c.not && (c.field === 'state' || c.field === 'start' || (c.field === 'is' && LOCAL.has(c.value))));
  const sure = answered || at.rest === OPEN ? !w.filter.more || at.rest === OPEN : open && rows.every((r) => judged(r, q!, today, w.askers) !== undefined);
  return { rows: field === 'start' && leavesAside(q) ? rows.filter((r) => r.state !== 'aside') : rows, sure };
}

/** What a list of the filter offers: each value the rows hold, with how many of them it would leave. */
export function choicesOf(p: OrchestratePage, field: Field, at: ChoiceAt, today: string): readonly Choice[] {
  const w = p.work;
  if (!w) return [];
  const n = namesOf(p);
  const { rows, sure } = left(p, field, at, today);
  const on = new Set((field === 'start' ? [...ticked(at.on, 'start'), ...ticked(at.on, 'state')] : ticked(at.on, field)).map((x) => x.toLowerCase()));
  const said = (c: Omit<Choice, 'on' | 'n'> & { readonly n?: number }): Choice => ({ value: c.value, text: c.text, ...(sure && c.n !== undefined ? { n: c.n } : {}), on: c.value.split(',').some((v) => on.has(v.toLowerCase())) });
  const [none] = NONE[field] ?? [];
  /** Each value of the rows, by its words: values said with one word are one choice, which ticks them all, as a bug and the problem a request asks about are. */
  const each = (of: (r: WorkRow) => readonly (string | undefined)[] | string | undefined, say: (v: string) => string, order?: readonly string[]): Choice[] => {
    const held = new Map<string, { values: Set<string>; rows: number }>();
    let bare = 0;
    for (const r of rows) {
      const got = of(r);
      const values = [...new Set((typeof got === 'string' ? [got] : (got ?? [])).filter((v): v is string => !!v))];
      if (!values.length) bare++;
      for (const word of new Set(values.map(say))) {
        const at = held.get(word) ?? held.set(word, { values: new Set(), rows: 0 }).get(word)!;
        at.rows++;
        for (const v of values) if (say(v) === word) at.values.add(v);
      }
    }
    const known = new Set([...held.values()].flatMap((x) => [...x.values].map((v) => v.toLowerCase())));
    for (const v of on) if (v !== 'none' && v !== 'me' && !known.has(v)) held.set(say(v), { values: new Set([v]), rows: 0 });
    const place = (word: string): number => (order ? (order.indexOf(word) + 1 || order.length + 1) : 0);
    const list = [...held].sort((a, b) => place(a[0]) - place(b[0]) || b[1].rows - a[1].rows || byName(a[0], b[0])).map(([text, x]) => said({ value: [...x.values].join(','), text, n: x.rows }));
    return none && (bare || on.has('none')) ? [...list, said({ value: 'none', text: none, n: bare })] : list;
  };
  /** People by the address a filter names them by, the reader first. */
  const people = (of: (r: WorkRow) => string | undefined, mine: (r: WorkRow) => boolean): Choice[] => {
    const me = rows.filter(mine).length;
    const rest = each((r) => (mine(r) ? 'me' : of(r) === undefined ? undefined : (w.askers[of(r)!] ?? of(r))), (v) => (v === 'me' ? 'Me' : nameAt(p, v)));
    return [said({ value: 'me', text: 'Me', n: me }), ...rest.filter((c) => c.value !== 'me')];
  };
  const days = (f: 'created' | 'updated'): Choice[] => {
    const before = `<${back(today, 30)}`;
    const count = (v: string): number => rows.filter((r) => judged(r, readQuery(`${f}: ${v}`)!, today)).length;
    return [...DAYS, [before, 'Before that'] as const].map(([value, text]) => said({ value, text, n: count(value) }));
  };
  switch (field) {
    case 'start':
      return each((r) => (r.off ? undefined : r.closed ? 'done' : r.ready), (v) => STAND_WORD[v as keyof typeof STAND_WORD] ?? v, Object.values(STAND_WORD));
    case 'type':
      return each((r) => r.type, typeWord);
    case 'priority':
      return each((r) => r.priority?.toLowerCase(), cap, PRIORITIES.map(cap));
    case 'size':
      return each((r) => r.size?.toLowerCase(), sizeWord, ['xs', 's', 'm', 'l', 'xl'].map(sizeWord));
    case 'plan':
      return each((r) => r.plan, (v) => n.plan[v.toUpperCase()]?.title ?? v);
    case 'epic':
      return each((r) => r.epic, (v) => n.epic.get(v.toUpperCase()) ?? v);
    case 'scope':
      return each((r) => (p.lanes.some((l) => l.id === r.lane && l.program) ? r.lane : undefined), (v) => n.lane.get(v) ?? v);
    case 'tag':
      return each((r) => r.tags, (v) => v);
    case 'link':
      return p.goals.map((g) => said({ value: `toward=${g.key}`, text: g.title }));
    case 'site':
      return each((r) => r.site, (v) => w.sites[v]?.name ?? v);
    case 'owner':
      return people((r) => r.owner, (r) => r.owns === true);
    case 'holder':
      return people((r) => r.holder, (r) => r.holds === true);
    case 'asker':
      return each((r) => (r.asker ? w.askers[r.asker] : undefined), (v) => nameAt(p, v));
    case 'due':
      return [said({ value: 'overdue', text: 'Overdue', n: rows.filter((r) => r.due === 'late').length }), said({ value: 'soon', text: 'Due soon', n: rows.filter((r) => r.due === 'soon').length })];
    case 'created':
    case 'updated':
      return days(field);
    case 'kind': {
      const asks = rows.filter((r) => r.request).length;
      const name = (v: string): string => {
        const k = w.kinds[v]?.name ?? v;
        return Object.values(w.kinds).filter((x) => x.name === k).length > 1 ? `${k}, ${v.split('/')[0]}` : k;
      };
      return [...(asks || on.has('request') ? [said({ value: 'request', text: 'Request', n: asks })] : []), ...each((r) => (r.request ? undefined : r.kind), name).filter((c) => c.value !== 'request')];
    }
    case 'ref': {
      const has = rows.filter((r) => r.ref).length;
      const stems = each((r) => (r.ref ? `${refStem(r.ref)}*` : undefined), (v) => v.replace(/-?\*$/, '')).filter((c) => c.value !== 'none' && c.value !== '*');
      return [said({ value: '*', text: 'Has one', n: has }), said({ value: 'none', text: 'Has none', n: rows.length - has }), ...(stems.length > 1 || stems.some((c) => c.on) ? stems : [])];
    }
  }
}

const nameAt = (p: OrchestratePage, address: string): string => (address === 'me' ? 'me' : (Object.entries(p.work?.askers ?? {}).find(([, a]) => a.toLowerCase() === address.toLowerCase())?.[0] ?? address));

/** The fields worth offering: a goal where there are goals, a program where there are several. */
export const fieldsOf = (p: OrchestratePage, of: readonly Field[] = FIELDS): readonly Field[] => of.filter((f) => (f !== 'link' || p.goals.length > 0) && (f !== 'scope' || p.lanes.filter((l) => l.program).length > 1));

/** How many values a chip names before it counts the rest. */
const NAMED = 2;

/** The words a clause's values read as, one for each value. */
function wordsOf(p: OrchestratePage, field: string, value: string, today: string): readonly string[] {
  const n = namesOf(p);
  const each = (say: (v: string) => string): string[] => [...new Set(value.split(',').map((v) => say(v.trim())))];
  switch (field) {
    case 'state':
    case 'start':
      return each((v) => (v === 'open' ? 'open' : v === 'aside' ? 'set aside' : (STAND_WORD[v as keyof typeof STAND_WORD] ?? v)));
    case 'type':
      return each(typeWord);
    case 'priority':
      return each(cap);
    case 'size':
      return each(sizeWord);
    case 'scope':
      return each((v) => n.lane.get(v) ?? v);
    case 'epic':
      return each((v) => n.epic.get(v.toUpperCase()) ?? v);
    case 'plan':
      return each((v) => n.plan[v.toUpperCase()]?.title ?? v);
    case 'site':
      return each((v) => p.work?.sites[v]?.name ?? v);
    case 'owner':
    case 'holder':
    case 'asker':
      return each((v) => nameAt(p, v));
    case 'kind':
      return each((v) => (v === 'request' ? 'Request' : (p.work?.kinds[v]?.name ?? v)));
    case 'ref':
      return each((v) => v.replace(/-?\*$/, ''));
    case 'due':
    case 'created':
    case 'updated': {
      const known: Readonly<Record<string, string>> = { today: 'today', overdue: 'overdue', soon: 'soon' };
      const ago = /^-(\d+)d$/.exec(value)?.[1];
      const cut = /^(<=?|>=?)?(\d{4}-\d{2}-\d{2})$/.exec(value);
      return [known[value] ?? (ago ? `last ${ago} days` : cut ? `${{ '<': 'before ', '<=': 'by ', '>': 'after ', '>=': 'from ' }[cut[1] ?? ''] ?? ''}${dayText(cut[2]!, today)}` : value)];
    }
    case 'link':
      return each((v) => (v.startsWith('toward=') ? (p.goals.find((g) => g.key === v.slice(7).toUpperCase())?.title ?? v.slice(7)) : v));
    default:
      return [value];
  }
}

/** A chip's words, as a person says them: the field and the first of what it holds, and how many more. */
export function chipText(p: OrchestratePage, c: Pick<Chip, 'field' | 'value' | 'not'>, today: string): string {
  const { field, value } = c;
  const not = c.not ? 'Not ' : '';
  if (!field) return `Has “${value}”`;
  const none = NONE[field as Field]?.[1];
  if (none && value.toLowerCase() === 'none') return none;
  if (field === 'ref' && value === '*') return 'Has an outside link';
  if (field === 'kind' && value === 'insight') return 'Found by: machines';
  if (field === 'is' && value === 'freed') return 'Just came free';
  if (field === 'is' && value === 'needs-look') return `${not}${LOOK_TEXT}`;
  const words = wordsOf(p, field, value, today);
  const lead = field === 'state' ? 'State' : (FIELD_WORD[field as Field] ?? cap(field));
  return `${not}${lead}: ${words.slice(0, NAMED).join(', ')}${words.length > NAMED ? ` +${words.length - NAMED}` : ''}`;
}

/** The field a chip's press opens the picker at. */
export const fieldOf = (c: Pick<Chip, 'field'>): Field | undefined => (c.field === 'state' ? 'start' : FIELDS.find((f) => f === c.field));

/** What a tick makes of a query: a list that takes several adds to them or takes one off; any other changes its one. */
export function toggled(query: string, field: Field, c: Pick<Choice, 'value' | 'on'>): string {
  const on = ticked(query, field);
  if (!SEVERAL.has(field) || c.value === 'none' || on.includes('none')) return picked(query, field, c.on ? [] : [c.value]);
  const values = c.value.toLowerCase().split(',');
  return picked(query, field, c.on ? on.filter((x) => !values.includes(x.toLowerCase())) : [...on.filter((x) => x !== 'open'), ...c.value.split(',')]);
}

/** Views of all the work: what is picked in one is named by the pick, never by the view. */
export const isWhole = (view: string): boolean => ['start', 'open', 'all'].includes(view);

/** What a filter is called when nothing else names it: its view, or the one thing it picks by. */
export function filterName(p: OrchestratePage, v: Pick<InView, 'view' | 'query' | 'added'>, today: string): string | undefined {
  const named = viewNamed(v.view)?.name ?? p.saved.find((s) => s.slug === v.view)?.name;
  if (named && !isNarrowed(v)) return isWhole(v.view) ? undefined : named;
  const own = chipsIn(v.query).filter((c) => c.field && !c.not && c.field !== 'state' && c.field !== 'start');
  if (own.length !== 1) return undefined;
  const text = chipText(p, own[0]!, today);
  return cap(/^[^:]+: (.+)$/.exec(text)?.[1] ?? text);
}
