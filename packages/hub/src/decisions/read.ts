/**
 * Reading decision records as a person may: the registries in the
 * workspaces they can open, a record by any citation, a registry's list,
 * search, history, and what a document's boxes are governed by. A record
 * in a registry the reader cannot open shows as its citation alone.
 */
import { askKey } from './ask-words.ts';
import { firstUnder } from '../writing/first-words.ts';
import { openToNamed } from '../in-service.ts';
import { keySearch } from '../tracking/keys.ts';
import { closedAnswer, goneAnswer } from '../identity/reach.ts';
import { resolve } from '../identity/resolve.ts';
import { reachesOf } from '../standards/reach.ts';
import { authorityOf, backWith, waits } from './authority.ts';
import { approvalsFor } from './approvals.ts';
import type { AppContext } from '../context.ts';
import type { Principal, Role } from '../auth/principal.ts';
import { accessibleWorkspaces, requireWorkspace } from '../authz.ts';
import { searchWorkspaceIds, type SearchScope } from '../search.ts';
import { HttpError, notFound } from '../http.ts';
import { maybe } from '../db/db.ts';
import { accountNames, addressesOf, knownAs } from '../auth/people.ts';
import { machineRef } from '@vantage/model';
import { categoryName } from './numbering.ts';
import { scopeName } from '../standards/model.ts';
import { aliasesOf, linksOf, linksToDocument, listPlaced, placedByIds, placedByRef, refOf, relatedTo, registriesIn, registryByPrefix, revisionsOf, stubOf, type ListFilter, type PlacedRow, type RegistryRow, type RevisionRow } from './repo.ts';
import { resolveRecords } from '../identity/records.ts';
import { marksOf } from '../tracking/footing.ts';
import type { Decision, DecisionRevision, DecisionStub, Governs, Registry, WaitsOn } from './types.ts';
import { contentOf, contentText, diffText } from './revision-text.ts';
import { carry } from './carry.ts';
import { suggestionsOf } from './suggest.ts';
import { unprovenOf } from './parts.ts';
import { openChallenges } from '../conflicts/challenge.ts';
import type { Db } from '../db/db.ts';
import { byIds } from '../load/loader.ts';

export interface Reach {
  /** Workspace id to slug, for every workspace the reader may open. */
  readonly slugs: ReadonlyMap<string, string>;
  readonly registries: readonly RegistryRow[];
}

export async function reach(ctx: AppContext, p: Principal): Promise<Reach> {
  const ws = await accessibleWorkspaces(ctx.db, p);
  return { slugs: new Map(ws.map((w) => [w.id, w.slug])), registries: await registriesIn(ctx.db, p.orgId, ws.map((w) => w.id)) };
}

export function toRegistry(row: RegistryRow, workspace: string): Registry {
  return { id: row.id, prefix: row.prefix, name: row.name, description: row.description, categories: row.categories, workspace, workspaceId: row.workspace_id, createdAt: row.created_at.toISOString() };
}

/** The registries the reader may open, optionally only one workspace's. */
export async function listRegistries(ctx: AppContext, p: Principal, workspace?: string): Promise<Registry[]> {
  const r = await reach(ctx, p);
  return r.registries.filter((g) => !workspace || r.slugs.get(g.workspace_id) === workspace).map((g) => toRegistry(g, r.slugs.get(g.workspace_id) ?? ''));
}

/** A registry by prefix, with the caller holding `role` in its workspace; a registry they cannot open is not found. */
export async function requireRegistry(ctx: AppContext, p: Principal, prefix: string, role: Role): Promise<{ row: RegistryRow; workspace: string }> {
  const row = await registryByPrefix(ctx.db, p.orgId, prefix);
  if (!row) throw notFound(`registry ${prefix}`);
  const ws = (await accessibleWorkspaces(ctx.db, p)).find((w) => w.id === row.workspace_id);
  if (!ws) throw await closedAnswer(ctx.db, row.workspace_id, `registry ${row.prefix}`, p);
  await requireWorkspace(ctx.db, p, ws.slug, role);
  return { row, workspace: ws.slug };
}

/**
 * A record by citation, with the caller holding `role` in its registry's workspace. `home` lets ADR-2001 mean that registry's record.
 * Its owner, and the owner a pending promotion waits on, may read it wherever it sits: they hold its authority (VAN-3073).
 */
export async function requireDecision(ctx: AppContext, p: Principal, ref: string, role: Role, home?: string): Promise<{ row: PlacedRow; registry: RegistryRow; workspace: string }> {
  const homeRow = home ? await registryByPrefix(ctx.db, p.orgId, home) : undefined;
  const row = await placedByRef(ctx.db, p.orgId, ref, homeRow?.id);
  if (!row) {
    // A record that was discarded says so (VAN-3045).
    const gone = await resolve(ctx.db, p.orgId, ref, { home: homeRow?.id });
    if (gone?.thing.kind === 'record' && gone.thing.deleted_at) throw await goneAnswer(ctx.db, gone.thing, `decision ${ref}`);
    throw notFound(`decision ${ref}`);
  }
  try {
    const { row: registry, workspace } = await requireRegistry(ctx, p, row.prefix, role);
    return { row, registry, workspace };
  } catch (err) {
    if (role !== 'viewer' || !(err instanceof HttpError) || (err.status !== 404 && err.status !== 403) || !(await ownsRecord(ctx, p, row))) throw err;
    // Its owner reaches a record wherever it sits, but never in a workspace out of service (VAN-3077), nor inside an area that does not clear them (VAN-2033).
    const ws = await maybe<{ slug: string }>(ctx.db, `select slug from workspaces w where id = $1 and ${openToNamed('w.id')}`, [row.workspace_id]);
    if (!ws) throw err;
    const registry = (await registryByPrefix(ctx.db, p.orgId, row.prefix))!;
    return { row, registry, workspace: ws.slug };
  }
}

/** Whether the caller, a person and not an agent acting alone, is the record's owner or the owner its pending promotion waits on. */
async function ownsRecord(ctx: Pick<AppContext, 'db'>, p: Principal, row: PlacedRow): Promise<boolean> {
  for (const owner of [row.owner, row.status === 'accepted' ? row.promotion?.owner : undefined]) if (owner && (await knownAs(ctx.db, p.orgId, p.userId, owner))) return true;
  return false;
}

const hidden = (row: PlacedRow): DecisionStub => ({ id: row.id, ref: refOf(row), title: 'Not shared with you', status: row.status });

/** The addresses a reader goes by, lowercased, as a record's deciders name people. */
async function readerAddresses(db: Db, p: Principal): Promise<Set<string>> {
  const own = await maybe<{ email: string | null }>(db, 'select lower(email) as email from users where id = $1', [p.userId]);
  return new Set([...(own?.email ? [own.email] : []), ...(await addressesOf(db, p.userId)).map((a) => a.toLowerCase())]);
}

/** The part of a record that tells who may read its person's words as they said them. */
type Voiced = Pick<Decision, 'deciders' | 'said'> & { readonly accepted?: { readonly userId?: string | null } | null };

/**
 * Records as this reader may see them (VAN-0030): what its person said,
 * word for word, only for the people who decided it and the person who
 * accepted it. Everyone else reads only what they decided, as the hub wrote it, in `words`.
 * A revision's snapshot passes through here too.
 */
export async function veiled<D extends Voiced>(db: Db, p: Principal, ds: readonly D[]): Promise<D[]> {
  if (!ds.some((d) => d.said?.length)) return [...ds];
  const mine = await readerAddresses(db, p);
  return ds.map((d) => (!d.said?.length || hears(p, mine, d) ? d : { ...d, said: [] }));
}

/** Every list and part of its text a record holds. A snapshot from before one existed holds none of it. */
const PARTS = { context: '', decision: '', design: '', consequences: '', aliases: [], deciders: [], authors: [], said: [], words: [], challenges: [], alternatives: [], related: [], inherits: [], retires: [], restsOn: [], refinedBy: [], departedBy: [], governs: [] } satisfies Partial<Decision>;

/** A record as a revision kept it. A snapshot holds only the fields its release knew, so a list or a part a later release added reads as empty. */
export function keptRecord(snapshot: Record<string, unknown>): Decision {
  return { ...PARTS, ...snapshot } as unknown as Decision;
}

const hears = (p: Principal, mine: ReadonlySet<string>, d: Voiced): boolean => d.accepted?.userId === p.userId || (d.deciders ?? []).some((x) => mine.has(x.toLowerCase()));

/** Whether this reader reads what a record's person said word for word (VAN-0030). */
export async function readsSaid(db: Db, p: Principal, row: Pick<PlacedRow, 'deciders' | 'accepted_by'>): Promise<boolean> {
  return hears(p, await readerAddresses(db, p), { deciders: row.deciders, said: [], accepted: { userId: row.accepted_by } });
}

/** Records as the reader sees them, with their links, related records, and supersede links filled in; `whole` keeps what its person said for a revision's snapshot, which every read veils again. */
export async function present(ctx: AppContext, p: Principal, rows: readonly PlacedRow[], r?: Reach, whole = false): Promise<Decision[]> {
  const out = await presentWhole(ctx, p, rows, r);
  return whole ? out : veiled(ctx.db, p, out);
}

async function presentWhole(ctx: AppContext, p: Principal, rows: readonly PlacedRow[], r?: Reach): Promise<Decision[]> {
  if (!rows.length) return [];
  const seen = r ?? (await reach(ctx, p));
  const registries = new Map(seen.registries.map((g) => [g.id, g]));
  // A record its owner reads from a workspace they cannot open still names its registry and workspace.
  const outside = [...new Set(rows.map((x) => x.registry_id).filter((id) => !registries.has(id)))];
  const own = new Map<string, RegistryRow>();
  const ownSlugs = new Map<string, string>();
  if (outside.length) {
    for (const g of await ctx.db.query<RegistryRow>('select * from decision_registries where id = any($1::text[])', [outside])) own.set(g.id, g);
    for (const w of await ctx.db.query<{ id: string; slug: string }>('select id, slug from workspaces where id = any($1::text[])', [[...own.values()].map((g) => g.workspace_id)])) ownSlugs.set(w.id, w.slug);
  }
  const otherIds = [...new Set(rows.flatMap((row) => [...row.related, ...row.inherits.map((i) => i.line), row.supersedes_id, row.superseded_by_id].filter((x): x is string => !!x)))];
  const others = new Map((await placedByIds(ctx.db, p.orgId, otherIds)).map((o) => [o.id, o]));
  const pointing = await relatedTo(ctx.db, p.orgId, rows.map((x) => x.id));
  for (const o of pointing) others.set(o.id, o);
  const stub = (id: string | null): DecisionStub | null => {
    const o = id ? others.get(id) : undefined;
    if (!o) return null;
    return registries.has(o.registry_id) ? stubOf(o) : hidden(o);
  };
  const stubs = (ids: readonly string[]): DecisionStub[] => ids.map(stub).filter((x): x is DecisionStub => x !== null).sort((a, b) => a.ref.localeCompare(b.ref));
  const links = await linksOf(ctx.db, rows.map((x) => x.id));
  const aliases = await aliasesOf(ctx.db, rows.map((x) => x.id));
  const accepters = new Map(
    (await byIds('user-shown', rows.flatMap((x) => [x.accepted_by, x.promotion?.by, x.revision?.by]).filter((x): x is string => !!x), ['users'], async (ids) => new Map((await ctx.db.query<{ id: string; label: string }>('select id, coalesce(display_name, email, subject) as label from users where id = any($1::text[])', [[...ids]])).map((u) => [u.id, u.label])))),
  );
  const promoted = [...new Set(rows.map((x) => x.promotion?.registry).filter((x): x is string => !!x))];
  const targets = new Map(promoted.length ? (await ctx.db.query<{ id: string; prefix: string }>('select id, prefix from decision_registries where id = any($1::text[])', [promoted])).map((g) => [g.id, g.prefix]) : []);
  const named = await accountNames(ctx.db, p.orgId, rows.flatMap((x) => [...x.authors, x.owner, x.promotion?.owner].filter((n): n is string => !!n)));
  const name = (n: string): string => named.get(n) ?? n;
  const docIds = [...new Set(links.map((l) => l.document_id))];
  const docs = new Map(
    (docIds.length ? await ctx.db.query<{ id: string; slug: string; name: string; workspace_id: string }>('select id, slug, name, workspace_id from documents where id = any($1::text[])', [docIds]) : []).map((d) => [d.id, d]),
  );
  const waiting = await waitsOnOf(ctx.db, p.orgId, rows.filter(waits));
  const reaches = await reachesOf(ctx.db, p.orgId, rows.filter((r) => r.status === 'proposed'));
  const unproven = await unprovenOf(ctx.db, rows);
  const challenged = await openChallenges(ctx.db, p.orgId, rows.map((x) => x.id));
  const replacing = [...challenged.values()].flatMap((cs) => cs.flatMap((c) => ('by' in c.better && !others.has(c.better.by) ? [c.better.by] : [])));
  for (const o of replacing.length ? await placedByIds(ctx.db, p.orgId, replacing) : []) others.set(o.id, o);
  const askKeys = new Map(await Promise.all(rows.flatMap((r) => (r.ask && r.status === 'proposed' ? [askKey(r.ask).then((k) => [r.id, k] as const)] : []))));
  const firsts = await firstUnder(ctx.db, p.orgId, [...askKeys.values()]);
  const out = rows.map((row): Decision => {
    const askFirst = firsts.get(askKeys.get(row.id) ?? '');
    const registry = registries.get(row.registry_id) ?? own.get(row.registry_id);
    const governs: Governs[] = [];
    for (const l of links) {
      if (l.decision_id !== row.id) continue;
      const d = docs.get(l.document_id);
      const ws = d ? seen.slugs.get(d.workspace_id) : undefined;
      if (!d || !ws) continue;
      governs.push({ workspace: ws, document: d.slug, documentName: d.name, ...(l.target_kind === 'box' ? { box: l.target_id } : { view: l.target_id }) });
    }
    return {
      id: row.id,
      ref: refOf(row),
      machineRef: machineRef(row.id),
      aliases: aliases.filter((a) => a.decision_id === row.id).map(refOf),
      registry: row.prefix,
      workspace: seen.slugs.get(row.workspace_id) ?? ownSlugs.get(row.workspace_id) ?? '',
      number: row.number,
      category: row.category,
      categoryName: (registry && categoryName(registry.categories, row.category)) ?? String(row.category),
      title: row.title,
      status: row.status,
      decidedOn: row.decided_on,
      updatedOn: row.updated_on,
      deciders: row.deciders,
      authors: [...new Set(row.authors.map(name))],
      owner: row.owner && name(row.owner),
      promotion: row.promotion ? { to: targets.get(row.promotion.registry) ?? row.promotion.registry, owner: name(row.promotion.owner), by: accepters.get(row.promotion.by) ?? null, at: row.promotion.at } : null,
      revision: null,
      context: row.context,
      decision: row.decision,
      design: row.design ?? '',
      said: row.said ?? [],
      words: row.words ?? [],
      batch: row.batch ?? null,
      ask: row.ask ?? null,
      ...(askFirst ? { askFirst } : {}),
      unproven: unproven.get(row.id) ?? null,
      challenges: (challenged.get(row.id) ?? []).map((c) => ({ number: c.number, passage: c.quote, better: 'words' in c.better ? c.better.words : null, by: 'by' in c.better ? stub(c.better.by) : null, reason: c.reason, declined: c.declined, filed: c.filed, ...(c.changes ? { changes: c.changes } : {}) })),
      consequences: row.consequences,
      alternatives: row.alternatives,
      related: row.related.map((id) => stub(id)).filter((x): x is DecisionStub => x !== null),
      position: row.position,
      supersedes: stub(row.supersedes_id),
      supersededBy: stub(row.superseded_by_id),
      inherits: row.inherits.flatMap((i) => {
        const line = stub(i.line);
        return line ? [{ line, stance: i.stance, edition: `${scopeName(i.scope)}@${i.version}` }] : [];
      }),
      retires: row.retires ?? [],
      restsOn: row.rests_on ?? [],
      refinedBy: stubs(pointing.filter((o) => o.inherits.some((i) => i.line === row.id && i.stance === 'refines')).map((o) => o.id)),
      departedBy: stubs(pointing.filter((o) => o.inherits.some((i) => i.line === row.id && i.stance === 'departs')).map((o) => o.id)),
      governs,
      accepted: row.accepted_at ? { by: row.accepted_by ? (accepters.get(row.accepted_by) ?? null) : null, userId: row.accepted_by && accepters.has(row.accepted_by) ? row.accepted_by : null, via: row.accepted_via, at: row.accepted_at.toISOString() } : null,
      waitsOn: waiting.get(row.id) ?? null,
      ...(reaches.has(row.id) ? { reach: reaches.get(row.id)! } : {}),
    };
  });
  // A pending revision shows as Accept would apply it: carried onto the record as it reads now. One that cannot be carried shows as it was proposed, with what changed since (VAN-3087).
  return out.map((d, i) => {
    const r = rows[i]!.revision;
    if (!r || d.status !== 'accepted') return d;
    const now = contentText(d);
    const c = carry(r, now, rows[i]!.said);
    const touches = marksOf(r.patch['touches']);
    const diff = c.ok ? diffText(now, c.text) : diffText(contentOf(r.base), contentOf(r.proposed));
    return { ...d, revision: { by: accepters.get(r.by) ?? null, via: r.via, at: r.at, why: r.why, fields: r.fields, diff, moved: c.ok && c.moved, clash: c.ok ? null : diffText(contentOf(r.base), now), mine: r.by === p.userId, ...(touches && Object.keys(touches).length ? { touches } : {}) } };
  });
}

export async function readDecision(ctx: AppContext, p: Principal, ref: string, home?: string): Promise<Decision> {
  const { row } = await requireDecision(ctx, p, ref, 'viewer', home);
  return (await present(ctx, p, [row]))[0]!;
}

/** What one revision changed in the record, line by line, beside the one before it. */
export async function revisionDiff(ctx: AppContext, p: Principal, ref: string, id: string): Promise<string[]> {
  const { row } = await requireDecision(ctx, p, ref, 'viewer');
  const revisions = await revisionsOf(ctx.db, row.id);
  const at = revisions.findIndex((v) => v.id === id);
  if (at < 0) throw notFound('revision');
  const text = (v: RevisionRow | undefined): string => (v ? contentText(keptRecord(v.snapshot)) : '');
  return diffText(text(revisions[at + 1]), text(revisions[at]));
}

/** One registry's records, or every registry the reader may open when `prefix` is absent. */
export async function listDecisions(ctx: AppContext, p: Principal, prefix: string | undefined, filter: ListFilter = {}): Promise<Decision[]> {
  const r = await reach(ctx, p);
  let ids = r.registries.map((g) => g.id);
  if (prefix) {
    const { row } = await requireRegistry(ctx, p, prefix, 'viewer');
    ids = [row.id];
  }
  if (!ids.length) return [];
  return present(ctx, p, await listPlaced(ctx.db, ids, filter), r);
}

/** Several registries' records at once, by prefix, of those the reader may open. */
export async function listDecisionsIn(ctx: AppContext, p: Principal, prefixes: readonly string[]): Promise<Decision[]> {
  if (!prefixes.length) return [];
  const r = await reach(ctx, p);
  const want = new Set(prefixes);
  const ids = r.registries.filter((g) => want.has(g.prefix)).map((g) => g.id);
  if (!ids.length) return [];
  return present(ctx, p, await listPlaced(ctx.db, ids, {}), r);
}

export async function decisionHistory(ctx: AppContext, p: Principal, ref: string): Promise<DecisionRevision[]> {
  const { row } = await requireDecision(ctx, p, ref, 'viewer');
  const revisions = await revisionsOf(ctx.db, row.id);
  // A snapshot keeps what its person said; only its deciders read it (VAN-0030).
  const snapshots = await veiled(ctx.db, p, revisions.map((v) => v.snapshot as unknown as Voiced));
  return revisions.map((v, i) => ({ id: v.id, message: v.message, author: v.author_label, surface: v.surface, createdAt: v.created_at.toISOString(), snapshot: snapshots[i] as unknown as Record<string, unknown> }));
}

export interface DecisionHit {
  readonly ref: string;
  readonly title: string;
  readonly status: string;
  readonly workspaceSlug: string;
  readonly headline: string;
  readonly rank: number;
}

/** Full-text search over the records in the reader's own library, like document search. */
export async function searchDecisions(ctx: AppContext, p: Principal, query: string, limit = 20, scope: SearchScope = {}): Promise<DecisionHit[]> {
  const ids = await searchWorkspaceIds(ctx.dbRead, p, scope);
  if (!ids.length || !query.trim()) return [];
  const words = await keySearch(ctx.dbRead, p.orgId, query);
  const rows = await ctx.dbRead.query<{ prefix: string; number: number; title: string; status: string; wslug: string; headline: string; rank: number }>(
    `select r.prefix, d.number, d.title, d.status, w.slug as wslug,
            ts_headline('english', d.title || '. ' || d.context || ' ' || d.decision, websearch_to_tsquery('english', $1), 'MaxFragments=1, MaxWords=14, MinWords=4') as headline,
            ts_rank(d.search, websearch_to_tsquery('english', $1)) as rank
       from decisions d
       join decision_registries r on r.id = d.registry_id
       join workspaces w on w.id = r.workspace_id
      where r.workspace_id = any($2::text[]) and d.search @@ websearch_to_tsquery('english', $1)
      order by rank desc, r.prefix, d.number
      limit $3`,
    [words, ids, Math.min(limit, 100)],
  );
  return rows.map((x) => ({ ref: refOf(x), title: x.title, status: x.status, workspaceSlug: x.wslug, headline: x.headline, rank: Number(x.rank) }));
}

/** What a reader's viewer shows for one document: each record that governs its boxes or views, and the records its YAML and pages cite. */
export interface DocumentDecision extends DecisionStub {
  readonly url: string;
  readonly boxes: readonly string[];
  readonly views: readonly string[];
}

export function recordUrl(workspace: string, ref: string): string {
  return `/w/${encodeURIComponent(workspace)}/decisions/${encodeURIComponent(ref)}`;
}

export async function documentDecisions(ctx: AppContext, p: Principal, documentId: string, cite: readonly string[]): Promise<{ decisions: DocumentDecision[]; cited: Record<string, string> }> {
  const r = await reach(ctx, p);
  const open = new Map(r.registries.map((g) => [g.id, g]));
  const links = await linksToDocument(ctx.db, documentId);
  const linked = await placedByIds(ctx.db, p.orgId, [...new Set(links.map((l) => l.decision_id))]);
  const byId = new Map<string, PlacedRow>(linked.filter((x) => open.has(x.registry_id)).map((x) => [x.id, x]));
  const cited: Record<string, string> = {};
  for (const text of [...new Set(cite)].slice(0, 200)) {
    const row = await placedByRef(ctx.db, p.orgId, text);
    if (!row || !open.has(row.registry_id)) continue;
    byId.set(row.id, row);
    cited[text] = row.id;
  }
  const decisions = [...byId.values()]
    .sort((a, b) => a.prefix.localeCompare(b.prefix) || a.number - b.number)
    .map((row) => {
      const mine = links.filter((l) => l.decision_id === row.id);
      return {
        ...stubOf(row),
        url: recordUrl(r.slugs.get(row.workspace_id) ?? '', refOf(row)),
        boxes: mine.filter((l) => l.target_kind === 'box').map((l) => l.target_id),
        views: mine.filter((l) => l.target_kind === 'view').map((l) => l.target_id),
      };
    });
  return { decisions, cited };
}

/** Citations a document makes that name no record in the organization; a save refuses them. */
export async function unknownCitations(ctx: AppContext, orgId: string, refs: readonly string[]): Promise<string[]> {
  const found = await resolveRecords(ctx.db, orgId, refs);
  return refs.filter((ref) => !found.has(ref));
}

export function badRef(ref: string): HttpError {
  return new HttpError(400, `${ref} is not a decision record citation; cite one as PREFIX-NNNN (SHOP-2001) or adr:<ULID>`);
}

/** Who each waiting record waits on, by record id (VAN-2016): read through the gate's own `authorityOf`. */
async function waitsOnOf(db: Db, orgId: string, rows: readonly PlacedRow[]): Promise<Map<string, WaitsOn>> {
  const out = new Map<string, WaitsOn>();
  if (!rows.length) return out;
  const authority = await authorityOf(db, orgId, rows);
  const approvals = await approvalsFor(db, rows.map((r) => r.id));
  const ids = [...new Set([...[...authority.values()].flatMap((a) => a.rulers), ...rows.flatMap((r) => backWith(r) ?? [])])];
  const labels = new Map(ids.length ? (await db.query<{ id: string; label: string }>('select id, coalesce(lower(email), display_name, subject) as label from users where id = any($1::text[])', [ids])).map((u) => [u.id, u.label]) : []);
  const suggested = await suggestionsOf(db, rows);
  for (const r of rows) {
    const a = authority.get(r.id)!;
    const g = suggested.get(r.id);
    // A clashing revision waits on its proposer alone (VAN-3087).
    const back = backWith(r);
    if (back) out.set(r.id, { rulers: [labels.get(back) ?? back], needs: 1, approvals: [], escalated: false, policy: null });
    else out.set(r.id, { rulers: a.rulers.map((id) => labels.get(id) ?? id).sort(), needs: a.needs, approvals: approvals.get(r.id) ?? [], escalated: a.escalated, policy: a.policy?.from.rulers ?? null, ...(g ? { suggested: g } : {}) });
  }
  return out;
}
