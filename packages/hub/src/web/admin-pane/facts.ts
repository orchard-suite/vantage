/**
 * What the Control room counts, from the one model the hub sends (VAN-5048):
 * who is in the scope, what they hold, use, and cost, and which needs and
 * changes are about them. Plain functions, so every part of the page, and
 * its text, say the same number for the same people.
 */
import { LISTS, NO_DEPARTMENT, NO_TEAM, ONLY_READS, READS_LISTS, type Across, type ListId, type Scope } from './paths.ts';
import { readsSentence, wrongOf } from './reads-facts.ts';
import { callsIn, failedIn, inTrouble, together, type Trend } from './trend.ts';
import type { About, Apart, CutId, PaneModel, PaneNeed, PanePerson } from './shape.ts';

export const sum = (v: readonly number[]): number => v.reduce((a, b) => a + b, 0);
export const pl = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
/** An id in words: weekly-status is Weekly status. */
export const titled = (id: string): string => id.charAt(0).toUpperCase() + id.slice(1).replace(/[-_]+/g, ' ');
/** Dollars at a glance: whole ones, and <$1 for what is under one. */
export const money = (v: number): string => (v < 0.005 ? '$0' : v < 1 ? '<$1' : `$${Math.round(v).toLocaleString('en-US')}`);
export const pct = (v: number): string => `${(v * 100).toFixed(1)}%`;

/** What a square says of a person and a tool: used, held and not used, failing, missing, not held, or held with a use nobody counted. */
export type Mark = 'use' | 'idle' | 'fail' | 'gap' | 'none' | 'held';
export function markOf(p: PanePerson, tool: string): Mark {
  const h = p.hold[tool];
  if (!h) return p.gaps.includes(tool) ? 'gap' : 'none';
  const [uses] = h;
  if (uses === null) return 'held';
  if (inTrouble(p.trend?.[tool])) return 'fail';
  return uses ? 'use' : 'idle';
}

export const used = (p: Pick<Apart, 'spend'>): number => sum(p.spend);
export const told = (p: Pick<Apart, 'rep'>): number => sum(p.rep);
export const untold = (p: Pick<Apart, 'spend' | 'rep'>): number => Math.max(0, used(p) - told(p));
export const calls = (p: PanePerson): number => sum(Object.values(p.hold).map(([n]) => n ?? 0));
export const fails = (p: PanePerson): number => sum(Object.values(p.hold).map(([, n]) => n));
/** They used AI in the month: spent on it, or asked something. */
export const active = (p: PanePerson): boolean => p.spend.some((v) => v > 0) || asks(p);
export const asks = (p: PanePerson): boolean => p.asked.some(Boolean);
/** The questions of the month's last seven days. */
export const lately = (p: PanePerson): boolean => p.asked.slice(-7).some(Boolean);

const NEAR = 0.8;
const IS: Readonly<Record<ListId, (p: PanePerson, m: PaneModel) => boolean>> = {
  words: (p, m) => wrongOf(m, p).some((w) => w.is === 'misses'),
  full: (p, m) => wrongOf(m, p).some((w) => w.is === 'full'),
  old: (p, m) => wrongOf(m, p).some((w) => w.is === 'old'),
  left: (p) => !!p.left && Object.keys(p.hold).length > 0,
  gap: (p) => p.gaps.length > 0,
  idle: (p) => !p.left && !p.invited && Object.keys(p.hold).length > 0 && Object.values(p.hold).every(([n]) => n === 0),
  mute: (p) => used(p) >= 1 && told(p) < used(p) * 0.1,
  near: (p) => !!p.limit && p.counted / p.limit > NEAR,
  none: (p) => !p.depts.length,
  new: (p) => !!p.invited,
};
/** The lists this hub has: nobody is without a department where it knows none. */
export const listsOf = (m: PaneModel, across: Across = 'tools'): readonly ListId[] => (Object.keys(LISTS) as ListId[]).filter((l) => (l !== 'none' || m.departments.length > 0) && (across === 'reads' ? READS_LISTS.has(l) : !ONLY_READS.has(l)));
export const inList = (m: PaneModel, p: PanePerson, l: ListId): boolean => IS[l](p, m);

export const scoped = (s: Scope): boolean => !!(s.dept || s.team || s.person || s.tool || s.space || s.list);
const inDept = (p: PanePerson, dept: string): boolean => (dept === NO_DEPARTMENT ? !p.depts.length : p.depts.includes(dept));
export const inTeam = (p: PanePerson, team: string): boolean => (team === NO_TEAM ? !p.teams.length : p.teams.includes(team));
/** Whether the page shows this person: everyone who is here or left something behind, and whoever was searched for. */
export const inScope = (m: PaneModel, p: PanePerson, s: Scope): boolean =>
  (!p.away || p.id === s.person) && (!s.list || inList(m, p, s.list)) && (!s.dept || inDept(p, s.dept)) && (!s.team || inTeam(p, s.team)) && (!s.person || p.id === s.person) && (!s.tool || !!p.hold[s.tool]) && (!s.space || !!p.spaces[s.space]);

export interface Shown {
  readonly m: PaneModel;
  readonly s: Scope;
  readonly people: readonly PanePerson[];
  /** Money no person stands for: only where nothing narrows the page. */
  readonly apart: readonly Apart[];
  readonly needs: readonly PaneNeed[];
}

/** Whether a need or a change is about whom and what the page shows. */
function about(x: About | PaneNeed, m: PaneModel, s: Scope, people: readonly PanePerson[]): boolean {
  if (!scoped(s)) return true;
  if (s.space && !x.spaces?.includes(s.space)) return false;
  // What is wrong with a holder is about the tool too; what they only ask for is not.
  if (s.tool && x.tool !== s.tool && !(x.person && 'tone' in x && x.tone === 'bad')) return false;
  if (x.person) return people.some((p) => p.id === x.person);
  if (x.tool) return people.some((p) => markOf(p, x.tool!) === 'fail') || x.tool === s.tool;
  if (s.person) return false;
  if (x.spaces) return s.space ? true : m.people.some((p) => inScope(m, p, s) && x.spaces!.some((w) => p.spaces[w] && p.spaces[w] !== 'read'));
  return (!!s.team && x.team === s.team) || (!!s.dept && x.dept === s.dept);
}

export function shownOf(m: PaneModel, s: Scope): Shown {
  const reads = s.across === 'reads' ? m.reads : undefined;
  const people = m.people.filter((p) => inScope(m, p, s) && (!reads || !!reads.people[p.id]));
  return { m, s, people, apart: scoped(s) || reads ? [] : m.apart, needs: m.needs.filter((n) => about(n, m, s, people)) };
}
/** How many people shown have money that is on no line here, since it is not the reader's to see (VAN-3094): a total leaves them out, and is never said as if it were whole. */
export const leftOut = ({ people, apart }: Pick<Shown, 'people' | 'apart'>): number => (apart.some((a) => a.people) ? 0 : people.filter((p) => p.hidden).length);
/** Whether what this one person used is here to show. */
export const showsOwn = (m: PaneModel, p: PanePerson): boolean => !p.hidden && (!m.everybody || !!m.team);
/** Whether anybody's is. */
export const showsUse = (m: PaneModel): boolean => m.people.some((p) => showsOwn(m, p));
/** Whom the counts of everybody together stand for. */
export const countedIn = (m: PaneModel): readonly PanePerson[] => m.people.filter((p) => !p.away && !(m.everybody?.few && p.hidden));
export const changesOf = ({ m, s, people }: Shown): PaneModel['changes'] => m.changes.filter((c) => about(c, m, s, people));

const named = (list: readonly { readonly id: string; readonly name: string }[], id: string | undefined): string | undefined => (id === undefined ? undefined : list.find((x) => x.id === id)?.name);
export type Named = 'dept' | 'team' | 'person' | 'tool' | 'space';
export const nameOf = (m: PaneModel, k: Named, id: string | undefined): string | undefined => (k === 'dept' && id === NO_DEPARTMENT ? LISTS.none : named({ dept: m.departments, team: m.teams, person: m.people, tool: m.tools, space: m.spaces }[k], id));
/** A person's department and those over it, from the top: Finance › Applied Technology. Empty where they have none. */
export const deptPath = (m: PaneModel, p: Pick<PanePerson, 'depts'>): string => p.depts.flatMap((d) => nameOf(m, 'dept', d) ?? []).reverse().join(' › ');
/** Whom a missing tool is judged by: a person's department, or their team on a hub that knows no departments. */
export const kin = (m: PaneModel): 'department' | 'team' => (m.departments.length ? 'department' : 'team');

/** What the page is narrowed to, as a name. */
export const scopeName = (m: PaneModel, s: Scope): string => [s.list && LISTS[s.list], nameOf(m, 'person', s.person), ...(s.person ? [] : [nameOf(m, 'dept', s.dept), nameOf(m, 'team', s.team)]), nameOf(m, 'tool', s.tool), nameOf(m, 'space', s.space)].filter(Boolean).join(', ');

/** The page's first sentence: how many, how much, and what waits. */
export function sentence(x: Shown): string {
  const { m, s, people } = x;
  if (s.across === 'reads' && m.reads) return readsSentence(m, people, scopeName(m, s));
  const bad = x.needs.filter((n) => n.tone === 'bad').length;
  const waits = x.needs.length - bad;
  const whom = m.team === undefined ? 'you' : 'an admin';
  const tail = [bad ? `${pl(bad, 'thing')} ${bad === 1 ? 'is' : 'are'} broken` : '', waits ? `${bad ? waits.toLocaleString('en-US') : pl(waits, 'thing')} ${waits === 1 ? 'waits' : 'wait'} for ${whom}` : ''].filter(Boolean).join(' and ');
  const tools = m.tools.filter((t) => people.some((p) => p.hold[t.id])).length;
  const spent = money(sum([...people, ...x.apart].map(used)));
  const name = scopeName(m, s) || m.team;
  const when = m.month === m.months[0]?.key ? 'this month' : `in ${m.monthName}`;
  return `${name ? `${name}: ` : ''}${pl(people.length, 'person', 'people')}, ${pl(tools, 'tool')}${leftOut(x) ? '' : `, ${spent} ${when}`}. ${tail ? `${tail}.` : `Nothing is broken and nothing waits for ${whom}.`}`;
}

/** Each day of the month, added up over the rows given. */
export const perDay = (m: PaneModel, rows: readonly (readonly number[])[]): number[] => m.days.map((_, i) => sum(rows.map((r) => r[i] ?? 0)));

/** What the month comes to: what its whole days used, and an average one of them for each day left, where today counts for what it used already when that is more. None on its first day, or once it ended. */
export function paceOf(m: Pick<PaneModel, 'runs'>, days: readonly number[]): number | undefined {
  const whole = days.slice(0, -1);
  if (!m.runs || m.runs <= days.length || !whole.length) return undefined;
  const each = sum(whole) / whole.length;
  return sum(whole) + Math.max(days.at(-1)!, each) + each * (m.runs - days.length);
}

/** The most a cut of the money lists. */
const CUT = 6;
/** The month's money by one of its cuts, the most first; what nobody named stands as its own line, last. */
export function cutOf(rows: readonly { readonly spend: readonly number[]; readonly cuts?: Partial<Readonly<Record<CutId, Readonly<Record<string, number>>>>> }[], cut: CutId): readonly { readonly name: string; readonly usd: number; readonly rest?: true }[] {
  const by = new Map<string, number>();
  for (const r of rows) for (const [k, v] of Object.entries(r.cuts?.[cut] ?? {})) by.set(k, (by.get(k) ?? 0) + v);
  const all = [...by].filter(([, v]) => v >= 0.005).sort((a, b) => b[1] - a[1]);
  const top = all.slice(0, all.length > CUT ? CUT - 1 : CUT);
  const others = all.slice(top.length);
  const unknown = sum(rows.map((r) => sum(r.spend))) - sum(all.map(([, v]) => v));
  return [...top.map(([name, usd]) => ({ name, usd })), ...(others.length ? [{ name: `${others.length} more`, usd: sum(others.map(([, v]) => v)), rest: true as const }] : []), ...(unknown >= 0.5 ? [{ name: 'Not known', usd: unknown, rest: true as const }] : [])];
}

export interface Failing {
  readonly id: string;
  readonly name: string;
  readonly n: number;
  readonly fails: number;
  /** Whom it fails for; none where the reader may not see each person's use. */
  readonly hit?: number;
  readonly trend: Trend;
}
/** Every tool that failed in the last two weeks for whom the page shows, what still gives trouble first and then the most, and the calls they made in all. */
export function failing(x: Shown): { readonly tools: readonly Failing[]; readonly n: number; readonly fails: number } {
  const all = x.m.tools
    .filter((t) => !x.s.tool || t.id === x.s.tool)
    .map((t): Failing => {
      const every = x.m.everybody;
      const theirs = every ? [every.trend[t.id] ?? []] : x.people.flatMap((p) => (p.hold[t.id] && p.trend?.[t.id] ? [p.trend[t.id]!] : []));
      const trend = every ? theirs[0]! : together(theirs);
      return { id: t.id, name: t.name, n: callsIn(trend), fails: failedIn(trend), ...(every ? {} : { hit: theirs.filter((d) => failedIn(d)).length }), trend };
    });
  return { tools: all.filter((t) => t.fails).sort((a, b) => Number(inTrouble(b.trend)) - Number(inTrouble(a.trend)) || b.fails - a.fails), n: sum(all.map((t) => t.n)), fails: sum(all.map((t) => t.fails)) };
}

/** When somebody last used AI, as a cell says it. */
export const lastSaid = (p: PanePerson): string => (p.left ? '' : p.last === null ? 'Never' : p.last === 0 ? 'Today' : `${p.last}d ago`);
/** They used AI in the last 30 days, as their row's own cell says. */
export const usedLately = (p: PanePerson): boolean => !p.left && p.last !== null && p.last <= 30;
/** The same, in a sheet's sentence. */
export const lastWords = (p: PanePerson): string => (p.last === null ? 'never' : p.last === 0 ? 'today' : p.last === 1 ? 'yesterday' : `${p.last} days ago`);

/** What a search finds, the ones that start with the words first. */
export function findIn(m: PaneModel, words: string): readonly { readonly key: Named | 'name'; readonly id: string; readonly name: string; readonly what: string }[] {
  const q = words.trim().toLowerCase();
  if (!q) return [];
  const all = [
    ...m.departments.map((x) => ({ key: 'dept' as const, id: x.id, name: x.name, what: 'Department' })),
    ...m.teams.map((x) => ({ key: 'team' as const, id: x.id, name: x.name, what: 'Team' })),
    ...m.people.map((x) => ({ key: 'person' as const, id: x.id, name: x.name, what: x.away ? 'Left' : (nameOf(m, 'dept', x.depts[0]) ?? '') })),
    ...m.tools.map((x) => ({ key: 'tool' as const, id: x.id, name: x.name, what: 'Tool' })),
    ...m.spaces.map((x) => ({ key: 'space' as const, id: x.id, name: x.name, what: 'Space' })),
    ...(m.names ?? []).map((x) => ({ key: 'name' as const, id: x.id, name: x.name, what: 'From a tracker' })),
  ];
  const at = (name: string): number => name.toLowerCase().indexOf(q);
  return all.filter((x) => at(x.name) >= 0).sort((a, b) => Number(at(a.name) > 0) - Number(at(b.name) > 0)).slice(0, 8);
}
