/**
 * Which instructions everybody's agents start with (VAN-5048, VAN-2038),
 * for a system role alone: worked out in bulk from what the Toolshed says
 * each person is handed, the held lengths of the layers, and the kept
 * length of each person's own words. It holds no word of any of them.
 */
import { BUDGET } from '@vantage/mcp';
import type { AppContext } from '../../context.ts';
import { dayOf } from '../../day.ts';
import type { Db } from '../../db/db.ts';
import { listScopes, type Scope } from '../../scopes/repo.ts';
import { scopeSetting } from '../../scopes/setting.ts';
import { labelOf, personAt, type HeldPerson, type People } from '../../shared/facts.ts';
import { computerReads, layerRef, type ComputerRead } from '../../sprout/computer-reads.ts';
import { layerFacts, type LayerFact } from '../../sprout/layer-facts.ts';
import { ownTotal, ownWords } from '../../sprout/own-words.ts';
import { openTo, personas } from '../../sprout/personas.ts';
import { shedEntries, type Handed, type ShedEntry } from '../../toolshed/handed.ts';
import type { Holdings, PersonHolds, Press, ShedPack } from '../../toolshed/holdings.ts';
import { unitNames } from '../../toolshed/words.ts';
import { dayName } from '../money-days.ts';
import type { Departments } from './departments.ts';
import { gapsOf, type Held } from './held.ts';
import type { PaneReads, PaneSource, PersonReads, Pressed } from './reads-shape.ts';

export const ORG = 'org';
export const PERSONAS = 'personas';
export const SPACES = 'spaces';
export const HAND = 'hand';
export const OWN = 'own';
export const FROM = 'from:';
export const sourceOf = (entry: string): string => `${FROM}${entry}`;

/** An entry of the shed as a source: where it sits, the layer it names, and the pack that brings its tools. */
export interface Entry {
  readonly name: string;
  readonly unit: string;
  readonly above: readonly string[];
  readonly layer?: string;
  readonly persona?: string;
  readonly builders: readonly string[];
  readonly pack?: ShedPack;
}

/**
 * The entries of the shed in the order an agent reads them. While no entry
 * names a layer, the pack's own name does where a layer of that name lives,
 * as it does in the stack itself (toolshed/handed.ts).
 */
export function entriesOf(outline: readonly ShedEntry[], holds: Holdings | undefined, live: ReadonlySet<string>): readonly Entry[] {
  const named = outline.some((e) => e.layer);
  const known = new Map(outline.map((e) => [e.name, e]));
  const packs = [...(holds?.packs.values() ?? [])].filter((p) => !p.given);
  const names = [...new Set([...outline.map((e) => e.name), ...packs.map((p) => p.name)])];
  return names
    .map((name): Entry => {
      const e = known.get(name);
      const layer = named ? e?.layer : live.has(name) ? name : undefined;
      const pack = holds?.packs.get(name);
      return { name, unit: e?.unit ?? name, above: e?.above ?? [], ...(layer ? { layer } : {}), ...(e?.persona ? { persona: e.persona } : {}), builders: (e?.builders ?? []).map((b) => b.name), ...(pack && !pack.given ? { pack } : {}) };
    })
    .sort((a, b) => a.above.length - b.above.length);
}

/** What a unit of the shed is called, and its scope where the organization's tree has it. */
export function unitsOf(scopes: readonly Scope[]): (unit: string) => { readonly id: string; readonly name: string; readonly top: boolean } | undefined {
  const by = new Map([...unitNames(scopes)].map(([id, name]) => [name, id]));
  const tree = new Map(scopes.map((s) => [s.id, s]));
  return (unit) => {
    const s = tree.get(by.get(unit) ?? unit);
    return s ? { id: s.id, name: s.name, top: s.kind === 'organization' } : undefined;
  };
}

/** Whom an entry is for, from the rings that hand it out. */
function whomOf(e: Entry, unit: string | undefined, has: number, here: number): string {
  const rings = e.pack?.rings ?? [];
  const list = rings.some((r) => r.people) && !rings.some((r) => r.groups);
  if (list) return unit && unit !== e.name ? `A list of people in ${unit}` : `A list of ${has.toLocaleString('en-US')} ${has === 1 ? 'person' : 'people'}`;
  return has >= here || !(rings.some((r) => r.groups) || e.above.length) ? 'Everyone' : `Everyone in ${unit ?? titled(e.name)}`;
}

export interface ReadsIn {
  readonly folk: People;
  readonly held: Held;
  readonly depts: Departments;
  /** The team spaces each person may open, by id. */
  readonly spaces: ReadonlyMap<string, Readonly<Record<string, unknown>>>;
  /** How many team spaces there are. */
  readonly teamSpaces: number;
  readonly persona: string;
}

/** The tree of the organization, where it is kept. */
export const treeOf = (db: Db, orgId: string): Promise<readonly Scope[]> => scopeSetting(db, orgId).then((s) => listScopes(db, orgId, s.source));

/** Somebody's name, as the page says it; never their address where they have a name. */
export const calledBy = (u: HeldPerson): string => u.displayName ?? labelOf(u);

/** A tool given or taken by hand, as the page says it: the day, and the name of whoever did it. */
export const pressSaid = (folk: People, x: Press): Pressed => {
  const by = x.by ? personAt(folk, x.by) : undefined;
  return { tool: x.tool, ...(x.by ? { by: by ? calledBy(by) : x.by } : {}), ...(x.at ? { on: dayName(dayOf(new Date(x.at))) } : {}) };
};

const grouped = (rows: readonly ComputerRead[]): ReadonlyMap<string, readonly ComputerRead[]> => {
  const out = new Map<string, ComputerRead[]>();
  for (const r of rows) out.set(r.user, [...(out.get(r.user) ?? []), r]);
  return out;
};

export async function paneReads(ctx: AppContext, orgId: string, x: ReadsIn): Promise<PaneReads> {
  const db = ctx.dbRead;
  const holds = x.held.shed.state === 'read' ? x.held.shed.holds : undefined;
  const [facts, outline, scopes, own, computers, styles, picks, last] = await Promise.all([
    layerFacts(db, orgId),
    shedEntries(ctx, orgId),
    treeOf(db, orgId),
    ownWords(db, orgId),
    computerReads(db, orgId).then(grouped),
    personas(db, orgId),
    db.query<{ id: string; name: string }>("select p.user_id as id, p.value #>> '{}' as name from person_prefs p join users u on u.id = p.user_id where u.org_id = $1 and p.name = 'sprout.persona'", [orgId]).then((r) => new Map(r.map((v) => [v.id, v.name]))),
    // Where the Toolshed does not answer, what it last handed each person stands, as it does for their agents.
    holds ? [] : db.query<{ who: string; answer: Handed }>("select who, answer from handed_out where org_id = $1 and who like 'user:%'", [orgId]),
  ]);
  const said = new Map(facts.map((f) => [`${f.kind}:${f.name}`, f]));
  const live = new Set(facts.filter((f) => f.kind === 'domain' && f.chars).map((f) => f.name));
  const entries = entriesOf(outline, holds, live);
  const at = new Map(entries.map((e) => [e.name, e]));
  const kept = new Map(last.map((r) => [r.who.slice('user:'.length), r.answer]));
  const unit = unitsOf(scopes);
  const estate = said.get('estate:estate');
  /** The root entry is the organization itself: its tools stand with the organization's own words. */
  const root = entries.find((e) => !e.above.length && !e.layer && (unit(e.unit)?.top ?? false));
  const order = new Map(entries.map((e, i) => [e.name, i]));

  const everyone = x.folk.everyone;
  const named = outline.some((e) => e.layer);
  const holdsOf = (u: HeldPerson): PersonHolds | undefined => holds?.people.get(x.held.as.get(u.id) ?? '');
  const packsOf = (u: HeldPerson): readonly string[] => {
    if (u.disabled) return [];
    const has = holdsOf(u);
    const by = has ? [...has.from, ...(named ? [] : has.laptop)].map((p) => p.pack) : (kept.get(u.id)?.entries ?? []).map((e) => e.pack);
    return [...new Set(by)].filter((n) => at.has(n)).sort((a, b) => order.get(a)! - order.get(b)!);
  };
  /** What a computer of theirs holds and no session does: it brings tools, and no words a chat reads. */
  const computerOf = (u: HeldPerson): readonly string[] =>
    named && !u.disabled ? [...new Set(holdsOf(u)?.laptop.map((p) => p.pack))].filter((n) => at.has(n) && !at.get(n)!.layer).sort((a, b) => order.get(a)! - order.get(b)!) : [];
  const styleOf = (u: HeldPerson, packs: readonly string[]): string | undefined => {
    const given = [...packs].reverse().flatMap((n) => at.get(n)!.persona ?? [])[0];
    const teams = new Set(Object.keys(x.spaces.get(u.id) ?? {}));
    return [picks.get(u.id), given, x.persona].find((n) => {
      const row = n ? styles.find((s) => s.name === n) : undefined;
      return row && (openTo(row, teams) || (row.active && n === given));
    });
  };

  const pressedOf = (has: PersonHolds | undefined): Pick<PersonReads, 'taken' | 'given'> => {
    const some = (give: boolean): readonly Pressed[] => (has?.presses ?? []).filter((q, i, all) => q.give === give && has!.tools.has(q.tool) === give && all.findIndex((o) => o.tool === q.tool && o.give === give) === i).map((q) => pressSaid(x.folk, q));
    return { taken: some(false), given: some(true) };
  };

  const people: Record<string, PersonReads> = {};
  const holders = new Map<string, Set<string>>();
  for (const u of everyone) {
    if (u.disabled) continue;
    const packs = packsOf(u);
    const all = [...packs, ...computerOf(u).filter((n) => !packs.includes(n))];
    for (const n of all) holders.set(n, (holders.get(n) ?? new Set<string>()).add(u.id));
    const layers = [...new Set(packs.flatMap((n) => at.get(n)!.layer ?? []))];
    const persona = styleOf(u, packs);
    const style = persona ? (said.get(`persona:${persona}`)?.chars ?? 0) : 0;
    const mine = own.get(u.id);
    const old = (computers.get(u.id) ?? []).flatMap((c) =>
      [...(estate ? [{ source: ORG, f: estate }] : []), ...packs.flatMap((n) => {
        const f = said.get(`domain:${at.get(n)!.layer ?? ''}`);
        return f ? [{ source: sourceOf(n), f }] : [];
      })].flatMap(({ source, f }) => {
        const had = c.layers[layerRef({ layer: f.kind === 'estate' ? 'estate' : 'domain', name: f.name })];
        return had !== undefined && had < f.version ? [{ source, version: had, machine: c.machine }] : [];
      }),
    );
    people[u.id] = {
      from: [...(estate?.chars || root ? [ORG] : []), ...all.filter((n) => n !== root?.name).map(sourceOf)],
      ...(persona ? { persona } : {}),
      style,
      own: mine ? ownTotal(mine) : null,
      total: (estate?.chars ?? 0) + style + layers.reduce((n, l) => n + (said.get(`domain:${l}`)?.chars ?? 0), 0) + (mine ? ownTotal(mine) : 0),
      old,
      ...pressedOf(holdsOf(u)),
    };
  }

  const here = everyone.filter((u) => !u.disabled);
  const wrote = (f: LayerFact | undefined): Pick<PaneSource, 'version' | 'by' | 'on'> => {
    const who = f?.by ? x.folk.byId.get(f.by) : undefined;
    const by = who && calledBy(who);
    return f ? { version: f.version, ...(by ? { by } : {}), on: dayName(dayOf(new Date(f.at))) } : {};
  };
  const sources = entries.flatMap((e): PaneSource[] => {
    const has = holders.get(e.name) ?? new Set<string>();
    if (e === root || (!e.layer && !e.pack?.tools.length && !e.pack?.skills.length)) return [];
    const place = unit(e.unit);
    const f = e.layer ? said.get(`domain:${e.layer}`) : undefined;
    const team = place && !place.top ? here.filter((u) => x.depts.of.get(u.id)?.includes(place.id)) : [];
    // Tools alone are no instructions to miss: a tool that is missing says so itself.
    const gaps = e.layer ? gapsOf(team.map((u) => ({ id: u.id, tools: new Set(has.has(u.id) ? [e.name] : []) }))) : new Map<string, readonly string[]>();
    const name = place && entries.filter((o) => o.unit === e.unit).length === 1 ? place.name : titled(e.name);
    return [{ id: sourceOf(e.name), kind: 'domain', name, whom: whomOf(e, place?.name, has.size, here.length), ...(place && !place.top ? { dept: place.id } : {}), depth: Math.max(1, e.above.length), chars: f?.chars ?? 0, ...(e.layer ? (f?.chars ? {} : { silent: true as const }) : { bare: true as const }), ...wrote(f), tools: e.pack?.tools ?? [], skills: e.pack?.skills ?? [], has: has.size, miss: [...gaps].flatMap(([id, g]) => (g.length ? [id] : [])), builders: e.builders }];
  });
  const spaces = facts.filter((f) => f.kind === 'space' && f.chars);
  const all = Object.values(people);
  const presses = all.flatMap((r) => r.given.map((q) => q.tool));
  const hands = all.filter((r) => r.given.length).length;
  const rest = { depth: 0, tools: [], skills: [], miss: [], builders: [] } as const;
  const ours = x.held.own.filter((t) => !root?.pack?.tools.includes(t) && !sources.some((s) => s.tools.includes(t)));
  const top = scopes.find((s) => s.kind === 'organization');
  return {
    budget: BUDGET.standing.stack,
    sources: [
      { ...rest, id: ORG, kind: 'org', name: top?.name ?? 'The organization', whom: 'Everyone', chars: estate?.chars ?? 0, ...(estate?.chars ? {} : { silent: true as const }), ...wrote(estate), tools: [...(root?.pack?.tools ?? []), ...ours], ...(ours.length ? { live: ours } : {}), skills: root?.pack?.skills ?? [], has: here.length, builders: root?.builders ?? [] },
      { ...rest, id: PERSONAS, kind: 'personas', name: 'Personas', whom: `${styles.filter((s) => s.active).sort((a, b) => Number(a.name === 'default') - Number(b.name === 'default')).map((s) => titled(s.name)).join(', ')}. Each person picks one`, chars: Math.max(0, ...facts.filter((f) => f.kind === 'persona').map((f) => f.chars)), has: all.filter((r) => r.persona).length },
      ...sources,
      { ...rest, id: SPACES, kind: 'spaces', name: 'Spaces', whom: spaces.length ? `${spaces.length} of ${x.teamSpaces} ${x.teamSpaces === 1 ? 'space' : 'spaces'} ${spaces.length === 1 ? 'adds' : 'add'} words, only while an agent works there` : 'No space adds words of its own', chars: Math.max(0, ...spaces.map((f) => f.chars)), has: here.length },
      ...(hands ? [{ ...rest, id: HAND, kind: 'hand' as const, name: 'Given by hand', whom: `${presses.length} ${presses.length === 1 ? 'tool' : 'tools'} to ${hands === 1 ? 'one person' : `${hands} people`}`, chars: 0, tools: [...new Set(presses)], has: hands }] : []),
      { ...rest, id: OWN, kind: 'own', name: 'Their own words', whom: 'Each person writes theirs. Builders never read them', chars: Math.max(0, ...all.map((r) => r.own ?? 0)), has: all.filter((r) => r.own).length },
    ],
    people,
  };
}

export const titled = (name: string): string => name.charAt(0).toUpperCase() + name.slice(1).replace(/-/g, ' ');
