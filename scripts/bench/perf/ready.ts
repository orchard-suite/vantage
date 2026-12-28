/**
 * Readies a hub's people: finds what each person's loads act on, makes
 * their agent's sign-ins, and opens their Today, as one who uses the hub
 * every day has. It asks only through the hub's own doors, some people at
 * a time. It is done once, on the kept hub, and every run's copy holds it
 * (speed.ts `readyKept`): through a hub held to the deployed size it takes
 * minutes, and a run measures for one or two.
 */
import { refreshFacts } from '../../../packages/hub/src/analytics/count.ts';
import type { Db } from '../../../packages/hub/src/db/db.ts';
import type { BenchHub } from '../hub-process.ts';
import type { Manifest } from './manifest.ts';
import type { Subject } from './surfaces.ts';

/** Times setup asks again when the hub is too busy to answer, and the wait between: the answer says to try again in a few seconds. */
const BUSY_TRIES = 24;
const BUSY_MS = 5_000;

/** Calls the hub's API as a person, for setup. A call keeps its key each time it is asked again, so a hub that did the work before it lost the answer does it once. */
export async function as<T>(hub: string, email: string, method: string, path: string, body?: unknown): Promise<T> {
  const key = crypto.randomUUID();
  for (let i = 1; ; i++) {
    const res = await fetch(`${hub}/api/v1${path}`, { method, headers: { 'x-forwarded-user': email, 'x-forwarded-email': email, origin: hub, 'content-type': 'application/json', 'idempotency-key': key }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const text = await res.text();
    if (res.ok) return JSON.parse(text) as T;
    if (res.status < 500 || i === BUSY_TRIES) throw new Error(`${email} ${method} ${path}: ${res.status} ${text.slice(0, 200)}`);
    await Bun.sleep(BUSY_MS);
  }
}

/** One person ready to work: what their loads act on, and their agent's two sign-ins, on a made-up hub alone. */
export interface Ready {
  readonly subject: Subject;
  readonly token: string;
  readonly sessionToken: string;
}

/** Finds what each person's loads act on: their own item and its space, a roadmap item, a document, and a record. */
export async function subjects(hub: BenchHub, m: Manifest, people: readonly string[]): Promise<Ready[]> {
  const day = dayNow();
  const lead = m.lead;
  const roadmaps = new Map<string, string>();
  for (const k of m.kinds.filter((x) => x.roadmap)) {
    const got = await as<{ rows: { key: string; workspace: string }[] }>(hub.url, lead, 'GET', `/items?kind=${k.prefix}&limit=20&fields=key,workspace`);
    for (const r of got.rows) if (!roadmaps.has(r.workspace)) roadmaps.set(r.workspace, `${r.workspace}/work/${r.key}`);
  }
  const anyRoadmap = [...roadmaps.values()][0] ?? '';
  // A program the hub lists: the fill's own, or the hub's first when it reads its programs elsewhere.
  const listed = (await as<{ scopes: { id: string; kind: string }[] }>(hub.url, lead, 'GET', '/scopes')).scopes.filter((x) => x.kind === 'program').map((x) => x.id);
  const program = m.programs.find((x) => listed.includes(x)) ?? listed[0] ?? '';
  const spaces = new Map<string, { document: string; record: string; registry: string }>();
  const space = async (ws: string): Promise<{ document: string; record: string; registry: string }> => {
    const kept = spaces.get(ws);
    if (kept) return kept;
    const docs = await as<{ documents: { slug: string }[] }>(hub.url, lead, 'GET', `/workspaces/${ws}/documents`);
    const registry = m.registries[m.workspaces.indexOf(ws)] ?? '';
    const refs = (await as<{ decisions: { ref: string }[] }>(hub.url, lead, 'GET', `/registries/${registry}/decisions`).catch(() => ({ decisions: [] }))).decisions;
    const got = { document: docs.documents.find((d) => d.slug.startsWith('service-'))?.slug ?? '', record: refs[0]?.ref ?? '', registry };
    spaces.set(ws, got);
    return got;
  };
  // Many spaces hold no records or service documents at production's shape; a person in one reads another space's.
  const fallback = new Map<'document' | 'record', { workspace: string; ref: string }>();
  const content = async (part: 'document' | 'record', ws: string): Promise<{ workspace: string; ref: string }> => {
    const mine = (await space(ws))[part];
    if (mine) return { workspace: ws, ref: mine };
    if (!fallback.has(part)) {
      for (const w of m.workspaces) {
        const ref = (await space(w))[part];
        if (ref) {
          fallback.set(part, { workspace: w, ref });
          break;
        }
      }
    }
    return fallback.get(part) ?? { workspace: ws, ref: '' };
  };
  const roadmapKinds = new Set(m.kinds.filter((k) => k.roadmap).map((k) => k.prefix));
  const moves = new Map<string, Subject['move']>();
  const changesAfter = Math.max(0, (await headOf(hub.url, lead)) - CHANGES_BEHIND);
  const find = async (email: string): Promise<Ready> => {
    const own = await as<{ rows: { key: string; workspace: string; title: string }[] }>(hub.url, email, 'GET', '/items?owner=me&open=true&limit=5&fields=key,workspace,title');
    const held = own.rows.length ? own : await as<{ rows: { key: string; workspace: string; title: string }[] }>(hub.url, email, 'GET', `/items?kind=${m.kinds.find((k) => !k.roadmap)!.prefix}&limit=5&fields=key,workspace,title`);
    const it = held.rows[0]!;
    const other = held.rows[1]?.key ?? (await as<{ rows: { key: string }[] }>(hub.url, email, 'GET', `/items?kind=${it.key.split('-')[0]}&limit=2&fields=key`)).rows.find((r) => r.key !== it.key)?.key ?? it.key;
    const { card } = await as<{ card: { kind: string } }>(hub.url, email, 'GET', `/items/${it.key}?fields=kind`);
    const s = await space(it.workspace);
    const doc = await content('document', it.workspace);
    const rec = await content('record', it.workspace);
    const word = it.title.split(/\W+/).find((w) => w.length >= 5) ?? 'service';
    // A space that keeps no journal opens on its Overview, so the journal is read in the person's own space, which always keeps one.
    const journal = (await as<{ slug: string }>(hub.url, email, 'GET', '/workspaces/~').catch(() => ({ slug: it.workspace }))).slug;
    const { token } = await as<{ token: string }>(hub.url, email, 'POST', '/tokens', { name: 'perf bench agent', kind: 'personal' });
    // A session's hooks speak as its agent, which a personal token is not.
    const session = await as<{ token: string }>(hub.url, email, 'POST', '/tokens', { name: 'perf bench session', kind: 'automation', workspace: '*', role: 'author', agent: 'perf bench session' });
    return { sessionToken: session.token, subject: { email, admin: m.lead, workspace: it.workspace, item: it.key, roadmap: roadmaps.get(it.workspace) ?? anyRoadmap, document: doc.ref, documentSpace: doc.workspace, record: rec.ref, recordSpace: rec.workspace, registry: s.registry, program, word, day, journal, changesAfter, other, move: await thereAndBack(hub.url, email, it.key, roadmapKinds.has(it.key.split('-')[0]!) ? 'roadmap' : 'work', moves), kind: card.kind }, token };
  };
  // A few at a time, in turn by person, so one person's sessions never move the same item at once.
  const out: Ready[] = [];
  const each = new Set(people).size;
  for (let i = 0; i < people.length; i += Math.min(SETUP_AT_ONCE, each)) out.push(...(await Promise.all(people.slice(i, i + Math.min(SETUP_AT_ONCE, each)).map(find))));
  await openDays(hub, people, day);
  return out;
}

/**
 * Counts the facts the Analytics page reads up to the log, as the hub's
 * own passes do through each day: on a new hub the first reader waits
 * while its whole history is counted.
 */
export async function countFacts(db: Db): Promise<void> {
  for (const org of await db.query<{ id: string }>('select id from orgs')) await refreshFacts(db, org.id);
}

/** This machine's day, as the hub's pages name it. */
export const dayNow = (): string => new Date().toLocaleDateString('en-CA');

/** Opens each person's Today, so their first look of the day reads the hub's copy of it (VAN-3157), as it does for one who uses it daily. */
export async function openDays(hub: BenchHub, people: readonly string[], day: string): Promise<void> {
  const left = [...new Set(people)];
  await Promise.all(Array.from({ length: SETUP_AT_ONCE }, async () => {
    for (let email = left.shift(); email !== undefined; email = left.shift()) await as(hub.url, email, 'GET', `/day?sources=all&day=${day}`);
  }));
}

/**
 * A move open on the item with nothing more asked, made once and taken
 * back, so the bench's move surface can go there and back for the whole
 * run. None when no such pair is open, and then the item may stay where
 * the first move took it: the hub is the bench's own copy. Every made-up
 * kind follows one of two lifecycles, so a pair found from a state serves
 * each item there: a move tried on every person's item would have the hub
 * build all their Desks again before the run.
 */
async function thereAndBack(hub: string, email: string, item: string, kind: 'work' | 'roadmap', known: Map<string, Subject['move']>): Promise<Subject['move']> {
  type Moves = { state: string; moves: { to: string; needs: string[]; approval: boolean }[] };
  const at = await as<Moves>(hub, email, 'GET', `/items/${item}/moves`);
  const open = at.moves.filter((x) => !x.needs.length && !x.approval);
  const place = `${kind}:${at.state}`;
  const kept = known.get(place);
  if (kept && open.some((x) => x.to === kept.to)) return kept;
  for (const m of open) {
    const moved = await as(hub, email, 'POST', `/items/${item}/move`, { to: m.to }).then(() => true, () => false);
    if (!moved) continue;
    const back = (await as<Moves>(hub, email, 'GET', `/items/${item}/moves`)).moves.find((x) => x.to === at.state && !x.needs.length && !x.approval);
    if (back && (await as(hub, email, 'POST', `/items/${item}/move`, { to: at.state }).then(() => true, () => false))) {
      const found = { to: m.to, back: at.state };
      known.set(place, found);
      return found;
    }
    return null;
  }
  return null;
}

/** How many people are readied at once: most of it is waiting, and a hub too busy says to ask again. */
const SETUP_AT_ONCE = 32;

/** How far behind the head of the changes a poller reads from: a few minutes of a busy hub's events. */
const CHANGES_BEHIND = 500;

/** The newest position of the hub's changes, found by halving as the lead, who sees every item. */
async function headOf(hub: string, lead: string): Promise<number> {
  const has = async (after: number): Promise<boolean> => (await as<{ changes: unknown[] }>(hub, lead, 'GET', `/changes?after=${after}&limit=1`)).changes.length > 0;
  let hi = 1;
  while (await has(hi)) hi *= 2;
  let lo = Math.floor(hi / 2);
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (await has(mid)) lo = mid;
    else hi = mid;
  }
  return hi;
}
