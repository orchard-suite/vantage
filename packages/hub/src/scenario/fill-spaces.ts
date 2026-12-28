/**
 * People and their spaces, written in bulk (DEV-3004), as a sign-in and a
 * space's making leave them: each person with their address and personal
 * space; each team space with its members, its program, its key series,
 * a work kind on the agentic base and a roadmap kind that takes it as its
 * parts (each a kind document), and a registry of records. Each space's
 * lists are queued for the worker, as the making of a space queues them.
 */
import { slug as slugOf } from '@vantage/model';
import type { Db } from '../db/db.ts';
import { randomId } from '../crypto.ts';
import { DEFAULT_CATEGORIES } from '../decisions/types.ts';
import { scopeSetting } from '../scopes/setting.ts';
import { kindOf, type KindDef } from '../tracking/kinds.ts';
import { queueLists } from '../tracking/projects.ts';
import { writeDocuments, type NewDocument } from './fill-docs.ts';
import { inTurn, insertAll, type Row } from './rows.ts';

export interface Person {
  readonly id: string;
  readonly email: string;
}

/** A team space the fill made, with what its items are filed under. */
export interface Space {
  readonly id: string;
  readonly slug: string;
  readonly program: string;
  readonly series: string;
  readonly registry: { readonly id: string; readonly prefix: string };
  readonly work: { readonly id: string; readonly prefix: string; readonly def: KindDef };
  readonly road: { readonly id: string; readonly prefix: string; readonly def: KindDef };
  /** Its members, the lead first. */
  readonly members: readonly Person[];
}

/** What a team space is called and keyed by: its slug, program, and the prefixes of its kinds and registry. */
export interface SpaceName {
  readonly name: string;
  readonly slug: string;
  readonly program: string;
  readonly work: string;
  readonly road: string;
  readonly registry: string;
  /** How many items it will hold: its series' next number follows them. */
  readonly items: number;
}

/**
 * The people with these addresses, made when the hub has none of them. The
 * organization's first person is its admin, as the first sign-in is.
 */
export async function people(db: Db, org: string, emails: readonly string[]): Promise<Map<string, Person>> {
  const out = new Map<string, Person>();
  for (const r of await db.query<{ id: string; email: string }>('select id, lower(email) as email from users where org_id = $1 and lower(email) = any($2::text[])', [org, emails.map((e) => e.toLowerCase())])) out.set(r.email, r);
  const fresh = emails.filter((e) => !out.has(e.toLowerCase())).map((email) => ({ id: randomId(), email: email.toLowerCase() }));
  if (!fresh.length) return out;
  const first = Number((await db.query<{ n: number }>('select count(*)::int as n from users where org_id = $1 and pending_since is null', [org]))[0]!.n) === 0;
  const taken = new Set((await db.query<{ slug: string }>('select slug from workspaces where org_id = $1', [org])).map((r) => r.slug));
  const users: Row[] = [];
  const addresses: Row[] = [];
  const spaces: Row[] = [];
  for (const [k, p] of fresh.entries()) {
    users.push({ id: p.id, org_id: org, subject: p.email, email: p.email, system_role: first && k === 0 ? 'platform' : null });
    addresses.push({ org_id: org, address: p.email, user_id: p.id, source: 'sign-in' });
    const base = slugOf(p.email.split('@')[0]!) || 'me';
    let slug = base;
    for (let i = 2; taken.has(slug); i++) slug = `${base}-${i}`;
    taken.add(slug);
    const space = randomId();
    spaces.push({ id: space, org_id: org, kind: 'personal', name: p.email, slug, owner_user_id: p.id });
    out.set(p.email, p);
  }
  await insertAll(db, 'users', users);
  await insertAll(db, 'person_addresses', addresses);
  await insertAll(db, 'workspaces', spaces);
  await listsFor(db, org, spaces.map((s) => s['id'] as string));
  return out;
}

/** Queues each space's lists, as the making of a space does. */
async function listsFor(db: Db, org: string, spaces: readonly string[]): Promise<void> {
  await inTurn(spaces, 4, (id) => queueLists(db, org, id));
}

/** A kind document's text, as a person writes one. */
const kindText = (prefix: string, name: string, base: 'agentic-work' | 'roadmap-item', parts: readonly string[]): string =>
  JSON.stringify({ vantage: 1, title: `${name} ${prefix}`, kind: { prefix, name: `${name} ${prefix}`, base, ...(parts.length ? { parts } : {}) }, views: [] });

/** Makes the team spaces named, each with its members, program, series, kinds, and registry, and queues their lists. */
export async function teamSpaces(db: Db, org: string, lead: Person, names: readonly SpaceName[], membersOf: (n: number) => readonly Person[]): Promise<Space[]> {
  const now = new Date().toISOString();
  const made = names.map((s, n) => ({ ...s, id: randomId(), series: randomId(), registryId: randomId(), workId: randomId(), roadId: randomId(), members: [lead, ...membersOf(n).filter((p) => p.id !== lead.id)] }));
  // Programs go in the tree the hub reads: a hub whose scopes come from a catalog lists only that origin.
  const { source } = await scopeSetting(db, org);
  await insertAll(db, 'scopes', made.map((s) => ({ org_id: org, id: s.program, name: s.program.replace('program-', 'Program '), kind: 'program', steward: lead.email, origin: source })));
  await insertAll(db, 'workspaces', made.map((s) => ({ id: s.id, org_id: org, kind: 'team', name: s.name, slug: s.slug, owner_user_id: lead.id, scope: s.program })));
  await insertAll(db, 'key_series', made.map((s) => ({ id: s.series, org_id: org, workspace_id: s.id, next_number: s.items + 1 })));
  await db.query('update workspaces w set series_id = s.series from unnest($1::text[], $2::text[]) as s(id, series) where w.id = s.id', [made.map((s) => s.id), made.map((s) => s.series)]);
  // Two grants a space, its lead's own and one for the whole organization: every person opens every space, on as few rows as a hub in use keeps. A row for each person in each space would grow as people times spaces, and every read of the grants with it.
  await insertAll(
    db,
    'grants',
    made.flatMap((s) => [{ kind: 'user', subject: lead.id }, { kind: 'org', subject: org }].map((g) => ({ id: randomId(), org_id: org, workspace_id: s.id, role: 'author', subject_kind: g.kind, subject_id: g.subject }))),
  );
  // The kinds are documents, as a person saves them; the roadmap's parts are the work kind, by id once registered.
  const docs: NewDocument[] = made.flatMap((s) => [
    { workspaceId: s.id, slug: s.work.toLowerCase(), yaml: kindText(s.work, 'Work', 'agentic-work', []), author: lead.id },
    { workspaceId: s.id, slug: s.road.toLowerCase(), yaml: kindText(s.road, 'Roadmap', 'roadmap-item', [s.work]), author: lead.id },
  ]);
  const written = await writeDocuments(db, org, docs);
  const kinds: Row[] = [];
  const out: Space[] = made.map((s, n) => {
    const [work, road] = [written[n * 2]!, written[n * 2 + 1]!];
    const def = (d: typeof work, partIds: string[]): KindDef => ({ ...kindOf(d.facts.kindDocument!)!, partIds });
    const workDef = def(work, []);
    const roadDef = def(road, [s.workId]);
    kinds.push(
      { id: s.workId, org_id: org, workspace_id: s.id, document_id: work.id, address: `${s.slug}/${work.slug}`, name: workDef.name, definition: JSON.stringify(workDef), version_id: work.versionId },
      { id: s.roadId, org_id: org, workspace_id: s.id, document_id: road.id, address: `${s.slug}/${road.slug}`, name: roadDef.name, definition: JSON.stringify(roadDef), version_id: road.versionId },
    );
    return { id: s.id, slug: s.slug, program: s.program, series: s.series, registry: { id: s.registryId, prefix: s.registry }, work: { id: s.workId, prefix: s.work, def: workDef }, road: { id: s.roadId, prefix: s.road, def: roadDef }, members: s.members };
  });
  await insertAll(db, 'item_kinds', kinds);
  // The space's keys carry its work kind's prefix; the roadmap's prefix still names its kind, as an older kind file's prefix does (legacyCode).
  await insertAll(db, 'key_codes', made.flatMap((s) => [
    { org_id: org, code: s.work, series_id: s.series, home_id: s.series, kind_id: s.workId, retired_at: null },
    { org_id: org, code: s.road, series_id: s.series, home_id: s.roadId, kind_id: s.roadId, retired_at: now },
  ]));
  await listsFor(db, org, made.map((s) => s.id));
  await insertAll(db, 'decision_registries', made.map((s) => ({ id: s.registryId, org_id: org, workspace_id: s.id, prefix: s.registry, name: `Records ${s.registry}`, description: '', categories: JSON.stringify(DEFAULT_CATEGORIES), created_by: lead.id })));
  return out;
}
