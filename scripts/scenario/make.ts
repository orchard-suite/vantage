/**
 * The scenario (DEV-3004): builds a hub's data through its own API, at the
 * size a shape gives, times a scale. Each replica is the shape again, with
 * people, workspaces, programs, and kinds of its own, so a hub at ten
 * times holds ten times of each. Every name and word is made up
 * (text.ts); only the counts come from the shape.
 *
 * In each workspace: a work kind on the hub's agentic base and a roadmap
 * kind; items, one in ten a roadmap item, asked and owned by the
 * replica's people in turn, moved along their lifecycle by hand, linked
 * part-of a roadmap item, and given history of notes and watches up to
 * the space's events per item; documents, one in three with a page;
 * comments on them; and a registry of decision records.
 */
import { chunks, inTurn, Person } from './door.ts';
import type { Shape, SpaceShape } from './shape.ts';
import { body, documentText, pageText, prose, recordText, title } from './text.ts';

export interface KindDefinition {
  readonly prefix: string;
  readonly states: readonly { readonly id: string }[];
  readonly moves: readonly Move[];
}

export interface Move {
  readonly from: string;
  readonly to: string;
  readonly who: readonly string[];
  readonly needs?: readonly string[];
  readonly approval?: boolean;
}

/** What a run of the scenario made, by the hub's own keys and the made-up names. */
export interface Built {
  /** The organization's admin, the first to sign in. */
  readonly lead: string;
  /** Every person, the one who owns the most first. */
  readonly people: readonly string[];
  readonly workspaces: readonly string[];
  /** Each workspace's registry prefix, in the order of `workspaces`. */
  readonly registries: readonly string[];
  readonly programs: readonly string[];
  readonly kinds: readonly { readonly prefix: string; readonly roadmap: boolean }[];
  readonly counts: { readonly items: number; readonly events: number; readonly documents: number; readonly records: number; readonly comments: number };
  readonly refused: readonly string[];
  readonly seconds: number;
}

/** Letters only, as a hub's prefixes are: A, B, ..., Z, AA, AB. */
export const letters = (n: number): string => (n <= 26 ? String.fromCharCode(64 + n) : `${letters(Math.floor((n - 1) / 26))}${String.fromCharCode(65 + ((n - 1) % 26))}`);

/** The moves from a kind's first state to `to` that a person makes by hand: never a proof move, an approval, or one that needs a link to another item. */
export function pathTo(def: KindDefinition, to: string): Move[] | undefined {
  const start = def.states[0]!.id;
  const by = new Map<string, Move[]>([[start, []]]);
  const queue = [start];
  while (queue.length) {
    const at = queue.shift()!;
    if (at === to) return by.get(at)!;
    for (const m of def.moves) {
      if (m.from !== at || by.has(m.to) || m.who.every((w) => w === 'proof') || m.approval || m.needs?.some((n) => n.startsWith('link'))) continue;
      by.set(m.to, [...by.get(at)!, m]);
      queue.push(m.to);
    }
  }
  return undefined;
}

/** The writes that move one item to `state` by hand, holding it where a move is the holder's. */
export function moveActions(key: string, path: readonly Move[]): Record<string, unknown>[] {
  const actions: Record<string, unknown>[] = [];
  let holding = false;
  for (const m of path) {
    if (m.who.includes('holder') && !m.who.includes('author') && !holding) {
      actions.push({ verb: 'hold', item: key, person: 'me' });
      holding = true;
    }
    actions.push({ verb: 'move', item: key, to: m.to, ...(m.needs?.includes('note') ? { note: `Moved to ${m.to}.` } : {}) });
  }
  return actions;
}

/** How many events item `i` of a space is given: the space's mean, spread from half to one and a half times it. */
export const eventsFor = (space: SpaceShape, i: number): number => (space.items ? Math.round((space.events / space.items) * (0.5 + ((i * 37) % 101) / 100)) : 0);

export interface MakeOptions {
  /** The people's mail domain. */
  readonly domain?: string;
  /** Sets this run's writes apart from another run's on the same hub. */
  readonly run?: string;
  /** Capital letters in every key, slug, and program the run makes, so a hub that already holds data (a twin) holds none of them. */
  readonly mark?: string;
  /** The hub's public address, which every write names as its origin; the first web process's by default. */
  readonly origin?: string;
  /** How many people earlier runs on this hub made: this run's are numbered after them. Its lead stays person-1. */
  readonly first?: number;
  readonly log?: (line: string) => void;
}

/** How many writes go at once; a space files its items one at a time, so spaces go side by side. */
const AT_ONCE = 8;

/** Builds the shape `scale` times into the hub at `hubs` (its web processes; writes spread over them). The hub must be empty, or `person-1` its admin. */
export async function makeScenario(hubs: string | readonly string[], shape: Shape, scale: number, o: MakeOptions = {}): Promise<Built> {
  const started = performance.now();
  const urls = typeof hubs === 'string' ? [hubs] : hubs;
  const domain = o.domain ?? 'example.com';
  const run = o.run ?? Date.now().toString(36);
  const mark = o.mark ?? '';
  if (!/^[A-Z]{0,4}$/.test(mark)) throw new Error(`a mark is up to four capital letters, not ${mark}`);
  const tag = mark ? `${mark.toLowerCase()}-` : '';
  const log = o.log ?? (() => {});
  const refused: string[] = [];
  const keep = (results: readonly { status: string; line: string }[]): void => {
    for (const r of results) if (r.status === 'refused' && refused.length < 50) refused.push(r.line.slice(0, 200));
  };
  const at = (n: number): string => urls[n % urls.length]!;
  const first = o.first ?? 0;
  const personIn = (r: number, p: number): string => `person-${first + r * Math.max(1, shape.people) + p + 1}@${domain}`;
  const door = new Map<string, Person>();
  const as = (email: string, n = 0): Person => door.get(`${email}#${n}`) ?? door.set(`${email}#${n}`, new Person(at(n), email, `${email}#${run}#${n}`, o.origin ?? urls[0]!)).get(`${email}#${n}`)!;
  const lead = `person-1@${domain}`;
  const replicas = Array.from({ length: scale }, (_, r) => r);
  const people = replicas.flatMap((r) => Array.from({ length: Math.max(1, shape.people) }, (_, p) => personIn(r, p)));
  const ids = new Map<string, string>([[lead, (await as(lead).call<{ userId: string }>('GET', '/me')).userId]]);
  await inTurn(people.filter((e) => e !== lead), AT_ONCE, async (e, n) => ids.set(e, (await as(e, n).call<{ userId: string }>('GET', '/me')).userId));
  log(`scenario: ${ids.size} people`);

  // Each replica's spaces, programs, and kinds; space j of replica r is the shape's space j.
  const spaces = replicas.flatMap((r) => shape.spaces.map((s, j) => ({ r, j, s, n: r * shape.spaces.length + j, slug: `space-${tag}${r + 1}-${j + 1}` })));
  const registryOf = (n: number): string => `R${mark}${letters(n + 27)}`;
  const workOf = (n: number): string => `W${mark}${letters(n + 27)}`;
  const roadOf = (n: number): string => `P${mark}${letters(n + 27)}`;
  const membersOf = (r: number): string[] => people.slice(r * shape.people, (r + 1) * shape.people);
  await inTurn(spaces, AT_ONCE, async (sp) => {
    const boss = as(lead, sp.n);
    await boss.call('POST', '/workspaces', { name: `Space ${sp.r + 1}.${sp.j + 1}`, slug: sp.slug });
    for (const e of membersOf(sp.r)) if (e !== lead) await boss.call('POST', `/workspaces/${sp.slug}/grants`, { role: 'author', subjectKind: 'user', subjectId: ids.get(e)! });
    // The roadmap kind takes the work kind as its parts, so work links part-of a roadmap item.
    for (const [prefix, base, name, parts] of [[workOf(sp.n), 'agentic-work', 'Work', []], [roadOf(sp.n), 'roadmap-item', 'Roadmap', [workOf(sp.n)]]] as const) {
      const yaml = JSON.stringify({ vantage: 1, title: `${name} ${prefix}`, kind: { prefix, name: `${name} ${prefix}`, base, ...(parts.length ? { parts } : {}) }, views: [] });
      await boss.call('PUT', `/kinds/${prefix}`, { yaml, workspace: sp.slug });
    }
    await boss.call('POST', `/workspaces/${sp.slug}/registries`, { prefix: registryOf(sp.n), name: `Records ${registryOf(sp.n)}` });
  });
  const programs = spaces.map((sp) => `program-${tag}${sp.r + 1}-${sp.j + 1}`);
  await as(lead).call('PUT', '/scopes', { source: 'hub', scopes: programs.map((id) => ({ id, name: id.replace('program-', 'Program '), kind: 'program', steward: lead })), workspaces: Object.fromEntries(spaces.map((sp, i) => [sp.slug, programs[i]])) });
  log(`scenario: ${spaces.length} workspaces with their kinds, registries, and programs`);

  const totalItems = shape.spaces.reduce((n, s) => n + s.items, 0) || 1;
  const counts = { items: 0, events: 0, documents: 0, records: 0, comments: 0 };
  await inTurn(spaces, AT_ONCE, async (sp) => {
    const members = membersOf(sp.r);
    const owner = (i: number): string => members[(i * 7) % members.length]!;
    const boss = as(lead, sp.n);
    const def = (await boss.call<{ kind: KindDefinition }>('GET', `/kinds/${workOf(sp.n)}`)).kind;
    const reachable = def.states.map((s) => ({ id: s.id, path: pathTo(def, s.id) })).filter((x) => x.path);
    const roads = Math.max(sp.s.items ? 1 : 0, Math.round(sp.s.items / 10));
    const made: { key: string; road: boolean; i: number }[] = [];
    // Items are made by their asker, a run of one asker's items in a batch.
    const specs = Array.from({ length: sp.s.items }, (_, i) => ({ i, road: i < roads, asker: owner(i + 3) }));
    for (const batch of chunks(specs, 100)) {
      const res = await as(batch[0]!.asker, sp.n).batch(batch.map((x) => ({ verb: 'put', kind: x.road ? roadOf(sp.n) : workOf(sp.n), title: title(sp.n * 100003 + x.i), body: body(x.i, shape.textBytes), owner: owner(x.i) })));
      res.forEach((r, k) => (r.key ? made.push({ key: r.key, road: batch[k]!.road, i: batch[k]!.i }) : keep([r])));
    }
    const roadKeys = made.filter((m) => m.road).map((m) => m.key);
    const work = made.filter((m) => !m.road);
    const linkShare = Math.min(1, (shape.links * (sp.s.items / totalItems)) / Math.max(1, work.length));
    // A move is its owner's, so each owner sends their own items' moves; the links are the lead's.
    const moves = new Map<string, Record<string, unknown>[]>();
    const links: Record<string, unknown>[] = [];
    for (const m of work) {
      const mine = moves.get(owner(m.i)) ?? moves.set(owner(m.i), []).get(owner(m.i))!;
      mine.push(...moveActions(m.key, reachable[m.i % reachable.length]!.path!));
      if (roadKeys.length && (m.i * 13) % 100 < linkShare * 100) links.push({ verb: 'link', item: m.key, rel: 'part-of', target: roadKeys[m.i % roadKeys.length]! });
    }
    for (const [who, list] of moves) for (const c of chunks(list, 100)) keep(await as(who, sp.n).batch(c));
    for (const c of chunks(links, 100)) keep(await boss.batch(c));
    const actions = [...moves.values()].reduce((n, l) => n + l.length, links.length);
    // History: each item's notes and watches, up to its share of the space's events.
    let events = made.length + actions;
    const history = made.flatMap((m) => {
      const want = Math.max(0, eventsFor(sp.s, m.i) - 1 - (m.road ? 0 : (reachable[m.i % reachable.length]!.path!.length)));
      const notes = Math.round(want * shape.noteShare);
      const out: Record<string, unknown>[] = [];
      for (let n = 0; n < notes; n++) out.push({ verb: 'note', item: m.key, text: prose(m.i * 17 + n, shape.textBytes) });
      for (let n = 0; n < Math.floor((want - notes) / 2); n++) out.push({ verb: 'hold', item: m.key, watch: true }, { verb: 'release', item: m.key, watch: true });
      return out;
    });
    await inTurn(chunks(history, 100), 2, async (c, k) => keep(await as(owner(k), sp.n).batch(c)));
    events += history.length;

    // Documents, a page with one in three, written by the members in turn.
    const docs = Array.from({ length: sp.s.documents }, (_, i) => ({ slug: `service-${sp.n}-${i}`, i: sp.n * 10007 + i, page: i % 3 === 0 }));
    let documents = 0;
    for (const [k, batch] of chunks(docs, 20).entries()) {
      const writes = batch.flatMap((d) => [{ address: `${sp.slug}/${d.slug}`, text: documentText(d.i, d.page) }, ...(d.page ? [{ address: `${sp.slug}/${d.slug}/pages/overview.md`, text: pageText(d.i, shape.textBytes * 2) }] : [])]);
      const r = await as(owner(k), sp.n).call<{ results?: { status: string; message: string }[] }>('POST', '/text/write', { writes }).catch((err: Error) => ({ results: [{ status: 'refused', message: err.message }] }));
      const bad = (r.results ?? []).filter((x) => x.status === 'refused' || x.status === 'conflict');
      keep(bad.map((b) => ({ status: 'refused', line: b.message })));
      documents += batch.length - Math.min(batch.length, bad.length);
    }
    // Comments and records follow where the documents are.
    const docShare = (sp.s.documents || 0) / Math.max(1, shape.spaces.reduce((n, s) => n + s.documents, 0));
    const comments = docs.length ? Math.round(shape.comments * docShare) : 0;
    for (let c = 0; c < comments; c++) {
      const d = docs[(c * 5) % docs.length]!;
      await as(owner(c + 1), sp.n).call('POST', `/workspaces/${sp.slug}/documents/${d.slug}/comments`, { text: prose(c, Math.min(400, shape.textBytes)) }).catch((err: Error) => keep([{ status: 'refused', line: err.message }]));
    }
    const records = Math.round(shape.records * docShare);
    for (let k = 0; k < records; k++) await boss.call('POST', '/text/write', { writes: [{ address: registryOf(sp.n), text: recordText(sp.n * 1009 + k, lead) }] }).catch((err: Error) => keep([{ status: 'refused', line: err.message }]));
    counts.items += made.length;
    counts.events += events;
    counts.documents += documents;
    counts.comments += comments;
    counts.records += records;
    log(`scenario: ${sp.slug}, ${made.length} items, ${events} events, ${documents} documents`);
  });
  // The busiest first: each replica's people in the order of how many items they own.
  const owned = new Array<number>(shape.people).fill(0);
  for (const s of shape.spaces) for (let i = 0; i < s.items; i++) owned[(i * 7) % shape.people] = (owned[(i * 7) % shape.people] ?? 0) + 1;
  const busiest = replicas.flatMap((r) => membersOf(r).map((e, p) => ({ e, w: owned[p] ?? 0 }))).sort((a, b) => b.w - a.w).map((x) => x.e);
  return {
    lead,
    people: busiest,
    workspaces: spaces.map((sp) => sp.slug),
    registries: spaces.map((sp) => registryOf(sp.n)),
    programs,
    kinds: spaces.flatMap((sp) => [{ prefix: workOf(sp.n), roadmap: false }, { prefix: roadOf(sp.n), roadmap: true }]),
    counts,
    refused,
    seconds: (performance.now() - started) / 1000,
  };
}
