/**
 * What one person's page says (VAN-5048), worked out from the pane's own
 * model, the page's own read, and the stack of the agent that was asked
 * for: what is wrong and what fixes it, each source with the tools that
 * come with it, and each tool with where it comes from. Plain functions,
 * so the page and its text say the same.
 */
import { deptPath, kin, lastWords, markOf, nameOf, pl, showsOwn, titled } from './facts.ts';
import { BUILDER } from './paths.ts';
import type { PersonFixes, PersonPage, PersonStack } from './person-shape.ts';
import { hueOf, isFull, missedBy, readsOf, type Hue } from './reads-facts.ts';
import type { PaneSource } from './reads-shape.ts';
import type { PaneModel, PanePerson, PaneTool } from './shape.ts';
import { callsIn, failedIn, standSays, type Trend } from './trend.ts';

const ORG = 'org';
const HAND = 'hand';
const OWN = 'own';
const n = (v: number): string => v.toLocaleString('en-US');
export const firstOf = (p: Pick<PanePerson, 'name'>): string => p.name.split(' ')[0] ?? p.name;
export const both = (list: readonly string[]): string => (list.length < 2 ? (list[0] ?? '') : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`);
export const toolName = (m: PaneModel, id: string): string => m.tools.find((t) => t.id === id)?.name ?? titled(id);

/** The app whose logo a tool wears. */
export const appOf = (m: PaneModel, id: string): string => m.tools.find((t) => t.id === id)?.app ?? id;

/** The line under a person's name: Engineer. Technology › Platform. Member. Used AI today. */
export function factsLine(m: PaneModel, p: PanePerson): string {
  const place = m.departments.length ? deptPath(m, p) || 'No department' : p.teams.flatMap((t) => nameOf(m, 'team', t) ?? []).join(', ');
  const last = p.left ? 'Left' : p.invited ? 'Never signed in' : showsOwn(m, p) ? (p.last === null ? 'Never used AI' : `Used AI ${lastWords(p)}`) : '';
  return `${[p.title, place, p.role, last].filter(Boolean).join('. ')}.`;
}

export interface Flag {
  readonly is: 'fails' | 'taken' | 'misses' | 'gap' | 'full' | 'old' | 'none' | 'left';
  readonly tone: 'bad' | 'warn';
  readonly text: string;
  /** What fixes it: an act of the page's, or tools given or taken back by hand. */
  readonly fix?: { readonly act: Exclude<keyof PersonFixes, 'words'> } | { readonly give: readonly string[]; readonly label: string } | { readonly take: 'all'; readonly label: string };
}

/** What is wrong for one person's agent, each with what fixes it, the worst first. */
export function flagsOf(m: PaneModel, p: PanePerson, page: PersonPage | undefined): readonly Flag[] {
  const first = firstOf(p);
  const r = readsOf(m, p);
  const held = Object.keys(p.hold).length;
  const mayGive = (ids: readonly string[]): readonly string[] => (m.gives ? ids.filter((id) => m.tools.some((t) => t.id === id && t.gives) && p.waits?.[id] === undefined) : []);
  const spaces = Object.keys(p.spaces).length;
  if (p.left) return held || spaces ? [{ is: 'left', tone: 'bad', text: `${first} left and still holds ${both([...(held ? [pl(held, 'tool')] : []), ...(spaces ? [pl(spaces, 'space')] : [])])}.`, ...(m.gives && held ? { fix: { take: 'all' as const, label: 'Take them all' } } : {}) }] : [];
  const fails = m.tools.filter((t) => markOf(p, t.id) === 'fail').map((t): Flag => {
    const days = p.trend![t.id]!;
    const why = page?.why[t.id.toLowerCase()];
    return { is: 'fails', tone: 'bad', text: `${t.name} ${standSays(days, m.lately).toLowerCase()}: ${n(failedIn(days))} of ${pl(callsIn(days), 'call')} failed in two weeks.${why ? ` ${why}` : ''}`, ...(why && page?.fixes.signin ? { fix: { act: 'signin' as const } } : {}) };
  });
  // What a source hands out, or somebody took, says so itself.
  const said = new Set([...(r?.taken.map((x) => x.tool) ?? []), ...missedBy(m, p).flatMap((s) => s.tools)]);
  const lack = p.gaps.filter((t) => !said.has(t));
  const give = mayGive(lack);
  const gaps: readonly Flag[] = lack.length ? [{ is: 'gap', tone: 'warn', text: `The rest of ${kin(m) === 'department' ? (nameOf(m, 'dept', p.depts[0]) ?? 'their department') : 'their team'} has ${both(lack.map((t) => toolName(m, t)))}. ${first} does not.`, ...(give.length ? { fix: { give, label: give.length > 1 ? 'Give them' : 'Give it' } } : {}) }] : [];
  if (!m.reads || !r) return [...fails, ...gaps];
  const group = nameOf(m, 'dept', p.depts[0]);
  const taken = new Map<string, string[]>();
  for (const x of r.taken) {
    const key = JSON.stringify([x.by ?? '', x.on ?? '']);
    taken.set(key, [...(taken.get(key) ?? []), x.tool]);
  }
  const left = Math.max(0, m.reads.budget - r.total);
  const over = r.from.flatMap((id) => m.reads!.sources.find((s) => s.id === id && s.chars) ?? []).map((s) => s.name);
  const olds = new Map<string, string[]>();
  for (const o of r.old) olds.set(o.machine, [...(olds.get(o.machine) ?? []), `version ${o.version} of ${m.reads.sources.find((s) => s.id === o.source)?.name ?? 'one of them'}`]);
  return [
    ...fails,
    ...[...taken].map(([key, tools]): Flag => {
      const [by, on] = JSON.parse(key) as [string, string];
      const lacks = tools.filter((t) => p.gaps.includes(t));
      const back = mayGive(tools);
      return {
        is: 'taken',
        tone: 'warn',
        text: `${by || 'Somebody'} took ${both(tools.map((t) => toolName(m, t)))} away${on ? ` on ${on}` : ''}.${group && lacks.length === tools.length ? ` The rest of ${group} has ${tools.length > 1 ? 'them' : 'it'}.` : ''}`,
        ...(back.length ? { fix: { give: back, label: back.length > 1 ? `Give ${back.length === 2 ? 'both' : 'them'} back` : 'Give it back' } } : {}),
      };
    }),
    ...(isFull(m.reads, r) ? [{ is: 'full' as const, tone: 'warn' as const, text: `${left ? `${n(left)} characters are left` : 'No room is left'}.${r.own ? ` ${first}'s own words take ${n(r.own)}.` : ''}${over.length ? ` If ${over.length > 1 ? `${over.slice(0, -1).join(', ')} or ${over.at(-1)}` : over[0]} writes more, it may not all fit.` : ''}`, ...(r.own && page?.fixes.trim ? { fix: { act: 'trim' as const } } : {}) }] : []),
    ...missedBy(m, p).map((s): Flag => {
      const give = mayGive(s.tools.filter((t) => !p.hold[t]));
      return { is: 'misses', tone: 'warn', text: `${first} is in ${nameOf(m, 'dept', s.dept) ?? s.name} and does not get ${s.name === nameOf(m, 'dept', s.dept) ? 'what it hands out' : s.name}: ${s.chars ? 'no words' : 'nothing'}${s.tools.length ? ', no tools' : ''}.`, ...(give.length ? { fix: { give, label: 'Give the tools' } } : {}) };
    }),
    ...gaps,
    ...[...olds].map(([machine, what]): Flag => ({ is: 'old', tone: 'warn', text: `${machine} still reads ${both(what)}. It asks again when a session starts there.`, ...(page?.fixes.reread && !page.copies.find((c) => c.machine === machine)?.asked ? { fix: { act: 'reread' as const } } : {}) })),
    ...(m.departments.length && !p.depts.length ? [{ is: 'none' as const, tone: 'warn' as const, text: `${first} has no department, so ${first} gets only what everyone gets, and what comes by name.`, ...(page?.fixes.dept ? { fix: { act: 'dept' as const } } : {}) }] : []),
  ];
}

/** How a tool stands for them, as its pill shows: used, not used, failing, taken away, or held with a use nobody counts. */
export type PillMark = 'use' | 'idle' | 'fail' | 'taken' | 'held';
export interface Pill {
  readonly id: string;
  readonly name: string;
  /** The app whose logo it wears. */
  readonly app: string;
  readonly mark: PillMark;
  /** What stands beside the name: 23, or 5 of 5 fail. */
  readonly says?: string;
  /** How it did a day at a time, where some of it failed. */
  readonly trend?: Trend;
}

export interface SourceRow {
  readonly key: string;
  readonly hue: Hue;
  readonly name: string;
  readonly sub: string;
  readonly chars?: number;
  /** The words, where the reader may read them; never the person's own. */
  readonly text?: string;
  readonly tools: readonly Pill[];
  readonly skills: number;
  /** The source of the pane's model whose sheet it opens. */
  readonly source?: string;
  /** Their own words, for whoever may open them. */
  readonly own?: true;
  /** This agent never reads it. */
  readonly off?: true;
}

const isBuilder = (agent: string | undefined): boolean => !!agent?.startsWith(BUILDER);
const pillOf = (m: PaneModel, p: PanePerson, id: string): Pill => {
  const [uses] = p.hold[id] ?? [null];
  const days = p.trend?.[id] ?? [];
  const trend = failedIn(days) ? { trend: days } : {};
  const mark = markOf(p, id);
  const own = { id, name: toolName(m, id), app: appOf(m, id) };
  if (mark === 'fail') return { ...own, mark: 'fail', says: `${n(failedIn(days))} of ${n(callsIn(days))} fail`, ...trend };
  return uses === null ? { ...own, mark: 'held' } : { ...own, mark: uses ? 'use' : 'idle', says: n(uses), ...trend };
};

/** Where each tool they hold comes from: the broadest source that brings it, and nothing where the hub was not told. */
export function toolFrom(m: PaneModel, p: PanePerson): ReadonlyMap<string, string> {
  const r = readsOf(m, p);
  const out = new Map<string, string>();
  if (!m.reads || !r) return out;
  for (const g of r.given) out.set(g.tool, HAND);
  for (const s of m.reads.sources) if (r.from.includes(s.id)) for (const t of [...s.tools, ...s.skills]) if (!out.has(t)) out.set(t, s.id);
  return out;
}

/** What a source hands a builder: not what the hub turns on for a person's own chats. */
const builderTools = (s: PaneSource | undefined): readonly string[] => (s?.tools ?? []).filter((t) => !s!.live?.includes(t));

/** What the sources bring as a skill, and none of them as a tool. */
const skillsOnly = (m: PaneModel): ReadonlySet<string> => new Set((m.reads?.sources ?? []).flatMap((s) => s.skills).filter((x) => !m.reads!.sources.some((s) => s.tools.includes(x))));

/** What one agent of theirs starts with, a row for each source in the order it reads them, with the tools each brings. */
export function sourceRows(m: PaneModel, p: PanePerson, stack: PersonStack, page: PersonPage | undefined, agent?: string): readonly SourceRow[] {
  const reads = m.reads;
  const r = readsOf(m, p);
  if (!reads || !r) return [];
  const builder = isBuilder(agent);
  const first = firstOf(p);
  const of = (id: string | undefined): PaneSource | undefined => (id ? reads.sources.find((s) => s.id === id) : undefined);
  const from = toolFrom(m, p);
  // A skill is one of its source's count, and never a tool beside it.
  const skill = skillsOnly(m);
  const placed = new Set<string>();
  const toolsOf = (id: string): readonly Pill[] => {
    const s = of(id);
    if (builder) return builderTools(s).filter((t) => !placed.has(t) && (placed.add(t), true)).map((t) => ({ id: t, name: toolName(m, t), app: appOf(m, t), mark: 'held' as const }));
    // A tool the hub was not told the source of stands with the organization's.
    const held = Object.keys(p.hold).filter((t) => !skill.has(t) && (from.get(t) ?? ORG) === id);
    const taken = r.taken.filter((x) => s?.tools.includes(x.tool) && !placed.has(x.tool) && (placed.add(x.tool), true));
    return [...held.map((t) => pillOf(m, p, t)), ...taken.map((x): Pill => ({ id: x.tool, name: toolName(m, x.tool), app: appOf(m, x.tool), mark: 'taken' }))].sort((a, b) => place(s, a.id) - place(s, b.id) || a.name.localeCompare(b.name));
  };
  const subOf = (s: PaneSource): string => {
    const old = r.old.filter((o) => o.source === s.id);
    return `${s.whom}${s.version ? `. Version ${s.version}` : ''}${old.length ? `. ${both(old.map((o) => o.machine))} still ${old.length > 1 ? 'have' : 'has'} version ${old[0]!.version}` : ''}`;
  };
  const rowOf = (s: PaneSource, chars: number, text?: string): SourceRow => ({ key: s.id, hue: hueOf(s), name: s.name, sub: subOf(s), chars, ...(text ? { text } : {}), tools: toolsOf(s.id), skills: s.skills.length, source: s.id });
  const rows: SourceRow[] = [];
  let mine = 0;
  for (const x of stack.parts) {
    const s = of(x.source);
    const said = x.text ? { text: x.text } : {};
    if (x.layer === 'person') mine += x.chars;
    else if (s && (s.kind === 'org' || s.kind === 'domain')) rows.push(rowOf(s, x.chars, x.text));
    else if (x.layer === 'persona') rows.push({ key: 'persona', hue: 'sty', name: `${titledName(x.name)} persona`, sub: builder ? 'Named by the builder' : (page?.setup.find((l) => l.k === 'Persona')?.sub ?? ''), chars: x.chars, ...said, tools: [], skills: 0, source: 'personas' });
    else if (x.layer === 'space' || x.layer === 'area') rows.push({ key: `${x.layer}:${x.name}`, hue: 'spc', name: x.name, sub: `The ${x.layer} the work is in. Its owner writes it`, chars: x.chars, ...said, tools: [], skills: 0, source: 'spaces' });
    else rows.push({ key: `${x.layer}:${x.name}`, hue: 'sty', name: titledName(x.name), sub: x.layer === 'role' ? (builder ? "This builder's own words" : 'What a chief of staff is told it is for') : `Version ${x.version ?? ''}`, chars: x.chars, ...said, tools: [], skills: 0 });
  }
  // A persona that says nothing is still the one they start on.
  if (!builder && !rows.some((x) => x.key === 'persona')) rows.splice(rows.findIndex((x) => x.key === ORG) + 1, 0, { key: 'persona', hue: 'sty', name: `${titledName(r.persona ?? 'default')} persona`, sub: `${page?.setup.find((l) => l.k === 'Persona')?.sub ?? 'Nobody picked another'}. It adds no words`, chars: 0, tools: [], skills: 0, source: 'personas' });
  // A source that brings tools and says nothing yet stands where it would be read.
  const silent = [...new Set([...stack.from, ...(builder ? [] : r.from)])].filter((id) => !rows.some((x) => x.source === id)).flatMap((id) => of(id) ?? []);
  const last = rows.reduce((at, x, i) => (x.source && of(x.source)?.kind === 'domain' ? i : at), rows.findIndex((x) => x.key === 'persona'));
  // One that hands out tools alone says nothing where a broader one already brought them all.
  rows.splice(last + 1, 0, ...silent.map((s) => rowOf(s, 0)).filter((x) => x.tools.length || x.skills || !of(x.source)?.bare));
  if (!builder && r.given.length) {
    const by = [...new Set(r.given.map((x) => [x.by ? `By ${x.by}` : 'By hand', x.on].filter(Boolean).join(', ')))];
    rows.push({ key: HAND, hue: 'none', name: `Given to ${first}`, sub: by.join('. '), tools: r.given.filter((x) => p.hold[x.tool]).map((x) => pillOf(m, p, x.tool)), skills: 0, source: HAND });
  }
  rows.push(builder ? { key: OWN, hue: 'you', name: `${first}'s own words`, sub: 'A builder never reads these', chars: 0, tools: [], skills: 0, off: true } : { key: OWN, hue: 'you', name: `${first}'s own words`, sub: page?.own ?? '', chars: mine, tools: [], skills: 0, own: true });
  return rows;
}
/** A source's tools stand as it lists them, and what it does not list after. */
const place = (s: PaneSource | undefined, id: string): number => ((s?.tools.indexOf(id) ?? -1) + 1 || 1e6);
/** What fails, then what was taken, then the rest. */
const rank = (mark: PillMark): number => (mark === 'fail' ? 0 : mark === 'taken' ? 1 : 2);
const titledName = (name: string): string => (name.includes('-') ? name : name.charAt(0).toUpperCase() + name.slice(1));

export interface ToolRow {
  readonly id: string;
  readonly name: string;
  /** The app whose logo it wears. */
  readonly app: string;
  readonly from: string;
  /** Taken away Dec 4 by Ada Example. */
  readonly sub?: string;
  readonly mark: PillMark;
  /** Its uses in 30 days; none where nothing counts them. */
  readonly uses?: number;
  /** How it did in their chats, a day at a time; none where the reader may not see it. */
  readonly trend?: Trend;
  readonly where: string;
  readonly act?: { readonly give: string } | { readonly take: string } | { readonly signin: true };
}
const WHERE = { both: 'Chat, computer', sprout: 'Chat', computer: 'Computer' } as const;
const press = (x: { readonly by?: string; readonly on?: string }): string => `${x.on ? ` ${x.on}` : ''}${x.by ? ` by ${x.by}` : ''}`;

/** Each tool they hold or had taken, what fails first, then what was taken, then each source's own in the order it is read, with where it comes from; for a builder, what its own entries give it. */
export function toolRows(m: PaneModel, p: PanePerson, page: PersonPage | undefined, stack?: PersonStack, agent?: string): readonly ToolRow[] {
  const r = readsOf(m, p);
  const named = (id: string | undefined): string => (id === HAND ? `Given to ${firstOf(p)}` : (m.reads?.sources.find((s) => s.id === id)?.name ?? 'Not known'));
  const on = (id: string): string => WHERE[m.tools.find((t) => t.id === id)?.on ?? 'both'];
  const gives = (id: string): boolean => m.gives && !p.left && !!m.tools.find((t) => t.id === id)?.gives;
  if (isBuilder(agent)) {
    const seen = new Set<string>();
    return (stack?.from ?? []).flatMap((id) => builderTools(m.reads?.sources.find((s) => s.id === id)).flatMap((t): ToolRow[] => (seen.has(t) ? [] : (seen.add(t), [{ id: t, name: toolName(m, t), app: appOf(m, t), from: named(id), mark: 'held', where: 'Where the builder runs' }]))));
  }
  const from = toolFrom(m, p);
  const given = new Map((r?.given ?? []).map((x) => [x.tool, x]));
  const read = [...(m.reads?.sources.filter((s) => r?.from.includes(s.id)) ?? [])];
  const skills = skillsOnly(m);
  const at = (id: string): readonly [number, number] => {
    const s = read.findIndex((x) => x.id === from.get(id));
    return [skills.has(id) ? 2e6 : s < 0 ? 1e6 : s, place(read[s], id)];
  };
  return [
    ...m.tools.filter((t) => p.hold[t.id]).map((t): ToolRow => {
      const pill = pillOf(m, p, t.id);
      const [uses] = p.hold[t.id]!;
      const hand = given.get(t.id);
      return { id: t.id, name: t.name, app: t.app, from: named(from.get(t.id)), ...(hand ? { sub: `Given${press(hand)}` } : skills.has(t.id) ? { sub: 'A skill' } : m.reads?.sources.some((s) => s.live?.includes(t.id)) ? { sub: 'Turned on for chats, at Tools' } : {}), mark: pill.mark, ...(uses === null ? {} : { uses, trend: p.trend?.[t.id] ?? [] }), where: on(t.id), ...(page?.why[t.id.toLowerCase()] && page.fixes.signin ? { act: { signin: true as const } } : gives(t.id) ? { act: { take: t.id } } : {}) };
    }),
    ...(r?.taken ?? []).map((x): ToolRow => ({ id: x.tool, name: toolName(m, x.tool), app: appOf(m, x.tool), from: named(m.reads?.sources.find((s) => s.tools.includes(x.tool) && (r!.from.includes(s.id) || s.kind === 'domain'))?.id), sub: `Taken away${press(x)}`, mark: 'taken', where: on(x.tool), ...(gives(x.tool) ? { act: { give: x.tool } } : {}) })),
  ].sort((a, b) => rank(a.mark) - rank(b.mark) || at(a.id)[0] - at(b.id)[0] || at(a.id)[1] - at(b.id)[1] || a.name.localeCompare(b.name));
}

/** The tools they could be given, and do not hold. */
export const lacks = (m: PaneModel, p: PanePerson): readonly { readonly id: string; readonly name: string }[] => {
  const taken = new Set(readsOf(m, p)?.taken.map((x) => x.tool));
  return m.tools.filter((t) => !p.hold[t.id] && !taken.has(t.id));
};
