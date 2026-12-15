/**
 * The scenario (DEV-3004): made-up data at the size a shape gives, times a
 * scale, written straight into a hub's database in bulk. Each replica is
 * the shape again, with people, workspaces, programs, and kinds of its
 * own, so a hub at ten times holds ten times of each. Every name and word
 * is made up (text.ts); only the counts come from the shape.
 *
 * In each workspace: a work kind on the hub's agentic base and a roadmap
 * kind; items, one in ten a roadmap item, asked and owned by the
 * replica's people in turn, each with a year of history (life.ts);
 * documents, one in three with a page; comments on them; and a registry
 * of decision records. The hub may run while it fills: the fill marks
 * where its events start, as every write does, so a feed reader waits for
 * them whole, and the read models are built again from the feed once
 * they are in.
 */
import type { Db } from '../../packages/hub/src/db/db.ts';
import { wantDesks } from '../../packages/hub/src/models/desk.ts';
import { MODELS } from '../../packages/hub/src/models/models.ts';
import { feedBound, openWrite } from '../../packages/hub/src/tracking/feed.ts';
import { writeComments, writeDocuments, writeRecords, type NewComment, type NewDocument, type WrittenDocument } from './fill-docs.ts';
import { fillItems, type SpaceFill } from './fill-items.ts';
import { people, teamSpaces, type Person, type SpaceName } from './fill-spaces.ts';
import { filedAt } from './life.ts';
import { chunks } from './rows.ts';
import type { Shape } from './shape.ts';
import { documentText, prose } from './text.ts';

/** What a fill made, by the hub's own keys and the made-up names. */
export interface Built {
  /** The organization's admin, person-1. */
  readonly lead: string;
  /** Every person, the one who owns the most first. */
  readonly people: readonly string[];
  readonly workspaces: readonly string[];
  /** Each workspace's registry prefix, in the order of `workspaces`. */
  readonly registries: readonly string[];
  readonly programs: readonly string[];
  readonly kinds: readonly { readonly prefix: string; readonly roadmap: boolean }[];
  readonly counts: { readonly items: number; readonly events: number; readonly documents: number; readonly records: number; readonly comments: number };
  readonly seconds: number;
}

export interface FillOptions {
  /** The people's mail domain. */
  readonly domain?: string;
  /** Capital letters in every key, slug, and program the fill makes, so a hub that already holds data (a twin) holds none of them. */
  readonly mark?: string;
  /** How many people earlier fills of this hub made: this fill's are numbered after them. Its lead stays person-1. */
  readonly first?: number;
  /** Whether a hub may read the feed while the fill writes it, so the fill marks where its events start; true unless no hub runs, as in a test on one connection. */
  readonly live?: boolean;
  readonly log?: (line: string) => void;
}

/** The connections a fill uses at once: its writers, the mark it holds on the feed, and one to spare. Give it a pool this size. */
export const FILL_POOL = 10;

/** Letters only, as a hub's prefixes are: A, B, ..., Z, AA, AB. */
export const letters = (n: number): string => (n <= 26 ? String.fromCharCode(64 + n) : `${letters(Math.floor((n - 1) / 26))}${String.fromCharCode(65 + ((n - 1) % 26))}`);

/** Fills the hub's database with the shape `scale` times. The hub may be empty, or hold person-1 as its admin. */
export async function fillScenario(db: Db, shape: Shape, scale: number, o: FillOptions = {}): Promise<Built> {
  const started = performance.now();
  const domain = o.domain ?? 'example.com';
  const mark = o.mark ?? '';
  if (!/^[A-Z]{0,4}$/.test(mark)) throw new Error(`a mark is up to four capital letters, not ${mark}`);
  const tag = mark ? `${mark.toLowerCase()}-` : '';
  const log = o.log ?? (() => {});
  const first = o.first ?? 0;
  const lead = `person-1@${domain}`;
  const org = (await db.query<{ org_id: string }>('select org_id from users where lower(email) = $1', [lead]))[0]?.org_id ?? 'default';
  const size = Math.max(1, shape.people);
  const replicas = Array.from({ length: scale }, (_, r) => r);
  const emails = replicas.flatMap((r) => Array.from({ length: size }, (_, p) => `person-${first + r * size + p + 1}@${domain}`));
  const byEmail = await people(db, org, [lead, ...emails.filter((e) => e !== lead)]);
  const person = (e: string): Person => byEmail.get(e)!;
  const membersOf = (r: number): Person[] => emails.slice(r * size, (r + 1) * size).map(person);
  log(`fill: ${byEmail.size} people`);

  // Space j of replica r is the shape's space j.
  const places = replicas.flatMap((r) => shape.spaces.map((s, j) => ({ r, s, n: r * shape.spaces.length + j, j })));
  const names: SpaceName[] = places.map((p) => ({ name: `Space ${p.r + 1}.${p.j + 1}`, slug: `space-${tag}${p.r + 1}-${p.j + 1}`, program: `program-${tag}${p.r + 1}-${p.j + 1}`, work: `W${mark}${letters(p.n + 27)}`, road: `P${mark}${letters(p.n + 27)}`, registry: `R${mark}${letters(p.n + 27)}`, items: p.s.items }));
  const spaces = await teamSpaces(db, org, person(lead), names, (n) => membersOf(places[n]!.r));
  log(`fill: ${spaces.length} workspaces with their kinds, registries, and programs`);

  // The events go in under one mark on the feed, so a hub that runs reads none of them until all are in.
  const fills: SpaceFill[] = places.map((p, k) => ({ space: spaces[k]!, shape: p.s, n: p.n }));
  const items = (): ReturnType<typeof fillItems> => fillItems(db, org, fills, shape, log);
  const made =
    o.live === false
      ? await items()
      : await db.transaction(async (tx) => {
          await openWrite(tx);
          return items();
        });
  log(`fill: ${made.items} items and ${made.events} events in ${Math.round((performance.now() - started) / 1000)} s`);

  // Documents, a page with one in three, written by the members in turn; comments and records follow where the documents are.
  const now = Date.now();
  const allDocs = shape.spaces.reduce((n, s) => n + s.documents, 0);
  const docs: NewDocument[] = [];
  const homes: number[] = [];
  for (const [k, p] of places.entries()) {
    const members = spaces[k]!.members;
    for (let i = 0; i < p.s.documents; i++) {
      docs.push({ workspaceId: spaces[k]!.id, slug: `service-${tag}${p.n}-${i}`, yaml: documentText(p.n * 10007 + i, i % 3 === 0 ? shape.textBytes * 2 : 0), author: members[i % members.length]!.id, at: filedAt(i, p.s.documents, now) });
      homes.push(k);
    }
  }
  const written: WrittenDocument[] = [];
  for (const c of chunks(docs, 2_000)) written.push(...(await writeDocuments(db, org, c)));
  const held: WrittenDocument[][] = places.map(() => []);
  written.forEach((d, i) => held[homes[i]!]!.push(d));
  const comments: NewComment[] = [];
  let records = 0;
  for (const [k, p] of places.entries()) {
    const mine = held[k]!;
    const share = p.s.documents / Math.max(1, allDocs);
    const members = spaces[k]!.members;
    const count = mine.length ? Math.round(shape.comments * share) : 0;
    for (let c = 0; c < count; c++) comments.push({ documentId: mine[(c * 5) % mine.length]!.id, text: prose(c, Math.min(400, shape.textBytes)), author: members[(c + 1) % members.length]!.id, at: filedAt(c, count, now) });
    records += await writeRecords(db, org, [{ registryId: spaces[k]!.registry.id, prefix: spaces[k]!.registry.prefix, workspace: spaces[k]!.slug, lead: person(lead), count: Math.round(shape.records * share), seed: p.n * 1009 }]);
  }
  await writeComments(db, org, comments);
  log(`fill: ${written.length} documents, ${comments.length} comments, ${records} records`);

  await rebuildModels(db);
  await wantDesks(db, org, [...byEmail.values()].map((p) => p.id));
  await db.exec('analyze');
  log(`fill: read models built and tables analyzed`);

  // The busiest first: each replica's people in the order of how many items they own.
  const owned = new Array<number>(size).fill(0);
  for (const s of shape.spaces) for (let i = 0; i < s.items; i++) owned[(i * 7) % size] = (owned[(i * 7) % size] ?? 0) + 1;
  const busiest = replicas.flatMap((r) => emails.slice(r * size, (r + 1) * size).map((e, p) => ({ e, w: owned[p] ?? 0 }))).sort((a, b) => b.w - a.w).map((x) => x.e);
  return {
    lead,
    people: busiest,
    workspaces: spaces.map((s) => s.slug),
    registries: spaces.map((s) => s.registry.prefix),
    programs: spaces.map((s) => s.program),
    kinds: spaces.flatMap((s) => [{ prefix: s.work.prefix, roadmap: false }, { prefix: s.road.prefix, roadmap: true }]),
    counts: { ...made, documents: written.length, records, comments: comments.length },
    seconds: (performance.now() - started) / 1000,
  };
}

/** Builds every read model again from the feed as it stands, as a hub builds one it has no rows for, and sets its bookmark there. */
async function rebuildModels(db: Db): Promise<void> {
  const at = await feedBound(db);
  for (const model of MODELS) {
    await db.transaction(async (tx) => {
      await tx.query('insert into feed_bookmarks (name, position, version) values ($1, $2, -1) on conflict do nothing', [model.name, at]);
      await tx.query('select 1 from feed_bookmarks where name = $1 for update', [model.name]);
      await model.rebuild(tx, at);
      await tx.query('update feed_bookmarks set position = $2, version = $3 where name = $1', [model.name, at, model.version]);
    });
  }
}

/** Waits until the hub has drawn and indexed what the fill queued: no render, overlay, or index job waits or runs. */
export async function settled(db: Db, log: (line: string) => void): Promise<void> {
  for (let n = 0; ; n++) {
    const left = Number((await db.query<{ n: string }>("select count(*)::text as n from jobs where kind in ('render', 'overlay', 'index') and state in ('queued', 'running')"))[0]!.n);
    if (!left) return;
    if (n % 30 === 0) log(`fill: ${left} renders and index passes still to run`);
    await Bun.sleep(1_000);
  }
}
