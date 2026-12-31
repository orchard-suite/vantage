/**
 * Decision registries and records in the database: rows, the lookups by
 * citation, the number lock, links, revisions, and the search vector.
 * No access checks here; read.ts and write.ts decide who may call what.
 */
import { once } from '../load/loader.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { randomId } from '../crypto.ts';
import { qualifiedRef, type SupportLine } from '@vantage/model';
import { resolveRecord } from '../identity/records.ts';
import { openWrite } from '../tracking/feed.ts';
import type { Alternative, Category, DecisionStatus, DecisionStub, Inherit, Position, Retire } from './types.ts';
import type { RecordAsk } from './ask.ts';

export interface RegistryRow {
  readonly id: string;
  readonly org_id: string;
  readonly workspace_id: string;
  readonly prefix: string;
  readonly name: string;
  readonly description: string;
  readonly categories: Category[];
  readonly created_at: Date;
}

export interface DecisionRow {
  readonly id: string;
  readonly org_id: string;
  readonly registry_id: string;
  readonly number: number;
  readonly category: number;
  readonly title: string;
  readonly status: DecisionStatus;
  readonly decided_on: string | null;
  readonly updated_on: string;
  readonly deciders: string[];
  readonly authors: string[];
  readonly owner: string | null;
  readonly promotion: PromotionRow | null;
  /** A change its writer may not make alone, waiting on the record's rulers (VAN-3087). */
  readonly revision: PendingRevisionRow | null;
  readonly context: string;
  readonly decision: string;
  /** What the writing agent worked out (VAN-0015); empty on a record with no Design. */
  readonly design: string;
  /** The words of its person the Decision rests on, as they said them: only its deciders read them (VAN-0030). */
  readonly said: string[];
  /** What its person decided, as the hub's writer wrote it from `said` for every reader (VAN-0030). */
  readonly words: string[];
  /** The `said` its words were written from; null until the writer has written them. */
  readonly words_of: string[] | null;
  /** The batch it was drafted in with like records, ruled together; null for a record drafted alone. */
  readonly batch: string | null;
  /** What it asks the person it waits on (VAN-0024). */
  readonly ask: RecordAsk | null;
  readonly consequences: string;
  readonly alternatives: Alternative[];
  readonly related: string[];
  readonly position: Position | null;
  readonly supersedes_id: string | null;
  readonly superseded_by_id: string | null;
  readonly inherits: Inherit[];
  readonly retires: Retire[];
  /** What it rests on, as written (VAN-3221). */
  readonly rests_on: SupportLine[];
  /** Who made the record accepted, the agent that wrote it for them, and when (VAN-3022); null while it is proposed or declined. */
  readonly accepted_by: string | null;
  readonly accepted_via: string | null;
  readonly accepted_at: Date | null;
  readonly created_at: Date;
  readonly updated_at: Date;
}

/** A move to another scope that waits on its new owner (VAN-3073): the target, the owner, who asked, and when. */
export interface PromotionRow {
  readonly registry: string;
  readonly number?: number;
  readonly category?: number;
  readonly owner: string;
  readonly by: string;
  /** ISO time. */
  readonly at: string;
  readonly message?: string;
}

/**
 * A pending revision of an accepted record (VAN-3087): the write as its writer sent it, who sent it and why,
 * and the record's content text it was made against, so the hub can carry it onto the record as it reads now.
 */
export interface PendingRevisionRow {
  readonly patch: Record<string, unknown>;
  readonly why: string;
  readonly by: string;
  readonly via: string | null;
  /** ISO time. */
  readonly at: string;
  /** The fields it changes, in the text form's words. */
  readonly fields: string[];
  /** The record's content text when it was proposed, and with it applied. */
  readonly base: string;
  readonly proposed: string;
  /** The words its person said when it was proposed, so a carry knows which the revision adds and drops; a revision kept before the hub held them has none. */
  readonly said?: string[];
  /** When the hub found it changes lines the record changed since (ISO time): from then it waits on its proposer, never its rulers. */
  readonly clash?: string;
}

/** A decision row with its registry's prefix and workspace, as most reads want it. */
export interface PlacedRow extends DecisionRow {
  readonly prefix: string;
  readonly workspace_id: string;
}

export interface LinkRow {
  readonly decision_id: string;
  readonly document_id: string;
  readonly target_kind: 'box' | 'view';
  readonly target_id: string;
}

export const PLACED = 'select d.*, r.prefix, r.workspace_id from decisions d join decision_registries r on r.id = d.registry_id';

export const refOf = (row: { prefix: string; number: number }): string => qualifiedRef(row.prefix, row.number);
export const stubOf = (row: PlacedRow): DecisionStub => ({ id: row.id, ref: refOf(row), title: row.title, status: row.status });

export async function registryByPrefix(db: Db, orgId: string, prefix: string): Promise<RegistryRow | undefined> {
  return once(`registry:prefix\n${orgId}\n${prefix.toUpperCase()}`, ['decision_registries'], () => maybe<RegistryRow>(db, 'select * from decision_registries where org_id = $1 and prefix = $2', [orgId, prefix.toUpperCase()]));
}

export async function registriesIn(db: Db, orgId: string, workspaceIds: readonly string[]): Promise<RegistryRow[]> {
  const ids = [...new Set(workspaceIds)].sort();
  return [...(await once(`registries\n${orgId}\n${ids.join(',')}`, ['decision_registries'], () => db.query<RegistryRow>('select * from decision_registries where org_id = $1 and workspace_id = any($2::text[]) order by prefix', [orgId, ids])))];
}

export async function insertRegistry(db: Db, row: Omit<RegistryRow, 'created_at'> & { readonly created_by: string | null }): Promise<RegistryRow> {
  await db.query('insert into decision_registries (id, org_id, workspace_id, prefix, name, description, categories, created_by) values ($1, $2, $3, $4, $5, $6, $7, $8)', [
    row.id,
    row.org_id,
    row.workspace_id,
    row.prefix,
    row.name,
    row.description,
    JSON.stringify(row.categories),
    row.created_by,
  ]);
  return (await maybe<RegistryRow>(db, 'select * from decision_registries where id = $1', [row.id]))!;
}

export async function patchRegistry(db: Db, id: string, patch: { name: string; description: string; categories: readonly Category[] }): Promise<RegistryRow> {
  await db.query('update decision_registries set name = $2, description = $3, categories = $4 where id = $1', [id, patch.name, patch.description, JSON.stringify(patch.categories)]);
  return (await maybe<RegistryRow>(db, 'select * from decision_registries where id = $1', [id]))!;
}

export async function countDecisions(db: Db, registryIds: readonly string[]): Promise<number> {
  if (!registryIds.length) return 0;
  return Number((await db.query<{ n: string }>('select count(*)::text as n from decisions where registry_id = any($1::text[])', [[...registryIds]]))[0]?.n ?? 0);
}

/** The numbers the registry holds: its records' numbers and the numbers records held before they moved. A discarded record (discard.ts) leaves no row, so its number is free again; every other number stays taken for good. */
export async function takenNumbers(db: Db, registryId: string): Promise<number[]> {
  return (await db.query<{ number: number }>("select number from decisions where registry_id = $1 union select name::int from thing_aliases where kind = 'record' and home_id = $1", [registryId])).map((r) => r.number);
}

/** Holds the registry's numbers until the transaction ends, so two writers never take the same one. */
export async function lockRegistry(tx: Db, registryId: string): Promise<void> {
  await tx.query('select pg_advisory_xact_lock(hashtext($1))', [`vantage.decisions.${registryId}`]);
}

export async function placedById(db: Db, orgId: string, id: string): Promise<PlacedRow | undefined> {
  return maybe<PlacedRow>(db, `${PLACED} where d.org_id = $1 and d.id = $2`, [orgId, id]);
}

/** The records whose typed relations name any of `ids`: a refines or departs stance in their map. */
export async function relatedTo(db: Db, orgId: string, ids: readonly string[]): Promise<PlacedRow[]> {
  if (!ids.length) return [];
  return once(`records:related\n${orgId}\n${[...ids].sort().join(',')}`, ['decisions', 'decision_registries'], () =>
    db.query<PlacedRow>(
      `${PLACED} where d.org_id = $1 and exists (select 1 from jsonb_array_elements(d.inherits) e where e->>'line' = any($2::text[]) and e->>'stance' <> 'builds')`,
      [orgId, [...ids]],
    ),
  );
}

export async function placedByIds(db: Db, orgId: string, ids: readonly string[]): Promise<PlacedRow[]> {
  if (!ids.length) return [];
  return db.query<PlacedRow>(`${PLACED} where d.org_id = $1 and d.id = any($2::text[]) order by r.prefix, d.number`, [orgId, [...ids]]);
}

/** The record a citation names, through the one resolver (VAN-3045); a number it held before it moved still finds it. */
export async function placedByRef(db: Db, orgId: string, text: string, home?: string): Promise<PlacedRow | undefined> {
  return (await resolveRecord(db, orgId, text, home))?.row;
}

export interface AliasRow {
  readonly decision_id: string;
  readonly registry_id: string;
  readonly prefix: string;
  readonly number: number;
}

/** The numbers each record held before it moved, oldest first. */
export async function aliasesOf(db: Db, decisionIds: readonly string[]): Promise<AliasRow[]> {
  if (!decisionIds.length) return [];
  return once(`record-aliases\n${[...decisionIds].sort().join(',')}`, ['thing_aliases', 'decision_registries'], () => db.query<AliasRow>(
    "select a.thing_id as decision_id, a.home_id as registry_id, r.prefix, a.name::int as number from thing_aliases a join decision_registries r on r.id = a.home_id where a.kind = 'record' and a.thing_id = any($1::text[]) order by a.created_at, r.prefix, a.name::int",
    [[...decisionIds]],
  ));
}

/** Moves a record to a new registry and number; the database keeps the old number as its alias (VAN-3045). */
export async function moveRow(db: Db, row: PlacedRow, to: { registryId: string; number: number }): Promise<void> {
  await db.query('update decisions set registry_id = $2, number = $3, category = $4, updated_at = now() where id = $1', [row.id, to.registryId, to.number, Math.floor(to.number / 1000)]);
}

export interface ListFilter {
  readonly category?: number | undefined;
  readonly status?: DecisionStatus | undefined;
  readonly query?: string | undefined;
}

export async function listPlaced(db: Db, registryIds: readonly string[], filter: ListFilter = {}, limit = 500): Promise<PlacedRow[]> {
  const params: unknown[] = [[...registryIds]];
  let where = 'd.registry_id = any($1::text[])';
  if (filter.category !== undefined) {
    params.push(filter.category);
    where += ` and d.category = $${params.length}`;
  }
  if (filter.status) {
    params.push(filter.status);
    where += ` and d.status = $${params.length}`;
  }
  if (filter.query?.trim()) {
    params.push(filter.query);
    where += ` and d.search @@ websearch_to_tsquery('english', $${params.length})`;
  }
  params.push(limit);
  return db.query<PlacedRow>(`${PLACED} where ${where} order by r.prefix, d.number limit $${params.length}`, params);
}

export interface NewDecisionRow {
  readonly id: string;
  readonly org_id: string;
  readonly registry_id: string;
  readonly number: number;
  readonly category: number;
  readonly title: string;
  readonly status: DecisionStatus;
  readonly decided_on: string | null;
  readonly updated_on: string;
  readonly deciders: readonly string[];
  readonly authors: readonly string[];
  readonly owner: string | null;
  readonly context: string;
  readonly decision: string;
  /** Absent on rows that keep no Design (an import). */
  readonly design?: string;
  readonly said?: readonly string[];
  readonly words?: readonly string[];
  readonly words_of?: readonly string[] | null;
  readonly batch?: string | null;
  readonly ask?: RecordAsk | null;
  readonly consequences: string;
  readonly alternatives: readonly Alternative[];
  readonly related: readonly string[];
  readonly position: Position | null;
  readonly supersedes_id: string | null;
  readonly inherits: readonly Inherit[];
  /** Absent on rows written before records retired names (an import). */
  readonly retires?: readonly Retire[];
  readonly rests_on?: readonly SupportLine[];
  readonly created_by: string | null;
}

export async function insertDecision(db: Db, r: NewDecisionRow): Promise<void> {
  await db.query(
    `insert into decisions (id, org_id, registry_id, number, category, title, status, decided_on, updated_on, deciders, context, decision, consequences, alternatives, related, position, supersedes_id, inherits, created_by, authors, owner, retires, design, said, batch, ask, words, words_of, rests_on, substance)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26, $27, $28, $29, decision_substance($6, $7, $12, $13, $16::jsonb, null))`,
    [r.id, r.org_id, r.registry_id, r.number, r.category, r.title, r.status, r.decided_on, r.updated_on, JSON.stringify(r.deciders), r.context, r.decision, r.consequences, JSON.stringify(r.alternatives), JSON.stringify(r.related), r.position ? JSON.stringify(r.position) : null, r.supersedes_id, JSON.stringify(r.inherits), r.created_by, JSON.stringify(r.authors), r.owner, JSON.stringify(r.retires ?? []), r.design ?? '', JSON.stringify(r.said ?? []), r.batch ?? null, r.ask ? JSON.stringify(r.ask) : null, JSON.stringify(r.words ?? []), r.words_of ? JSON.stringify(r.words_of) : null, JSON.stringify(r.rests_on ?? [])],
  );
}

export type DecisionFields = Pick<DecisionRow, 'title' | 'status' | 'decided_on' | 'updated_on' | 'deciders' | 'authors' | 'owner' | 'context' | 'decision' | 'design' | 'said' | 'words' | 'words_of' | 'batch' | 'ask' | 'consequences' | 'alternatives' | 'related' | 'position' | 'superseded_by_id' | 'supersedes_id' | 'inherits' | 'retires' | 'rests_on'>;

/** A record's fields as they stand, for a write that changes some of them. */
export function fieldsOf(row: DecisionRow): DecisionFields {
  return {
    title: row.title,
    status: row.status,
    decided_on: row.decided_on,
    updated_on: row.updated_on,
    deciders: row.deciders,
    authors: row.authors,
    owner: row.owner,
    context: row.context,
    decision: row.decision,
    design: row.design,
    said: row.said,
    words: row.words,
    words_of: row.words_of,
    batch: row.batch,
    ask: row.ask,
    consequences: row.consequences,
    alternatives: row.alternatives,
    related: row.related,
    position: row.position,
    supersedes_id: row.supersedes_id,
    superseded_by_id: row.superseded_by_id,
    inherits: row.inherits,
    retires: row.retires,
    rests_on: row.rests_on,
  };
}

/**
 * Writes a record's fields. Its substance, what an approved item pins
 * (VAN-3111), moves with every write but a minor one: a wording fix, or a
 * citation a move rewrote.
 */
export async function updateDecisionRow(db: Db, id: string, f: DecisionFields, minor = false): Promise<void> {
  await db.query(
    `update decisions set title = $2, status = $3, decided_on = $4, updated_on = $5, deciders = $6, context = $7, decision = $8, consequences = $9, alternatives = $10, related = $11, position = $12, superseded_by_id = $13, supersedes_id = $14, inherits = $15, authors = $16, owner = $17, retires = $18, design = $20, said = $21, batch = $22, ask = $23, words = $24, words_of = $25, rests_on = $26,
       substance = case when $19::boolean then substance else decision_substance($2, $3, $8, $9, $12::jsonb, $13) end, updated_at = now() where id = $1`,
    [id, f.title, f.status, f.decided_on, f.updated_on, JSON.stringify(f.deciders), f.context, f.decision, f.consequences, JSON.stringify(f.alternatives), JSON.stringify(f.related), f.position ? JSON.stringify(f.position) : null, f.superseded_by_id, f.supersedes_id, JSON.stringify(f.inherits), JSON.stringify(f.authors), f.owner, JSON.stringify(f.retires), minor, f.design, JSON.stringify(f.said), f.batch, f.ask ? JSON.stringify(f.ask) : null, JSON.stringify(f.words), f.words_of ? JSON.stringify(f.words_of) : null, JSON.stringify(f.rests_on)],
  );
}

/** Sets or clears a record's pending promotion (VAN-3073). */
export async function setPromotion(db: Db, id: string, promotion: PromotionRow | null): Promise<void> {
  await db.query('update decisions set promotion = $2, updated_at = now() where id = $1', [id, promotion ? JSON.stringify(promotion) : null]);
}

/** Sets or clears a record's pending revision (VAN-3087). */
export async function setRevision(db: Db, id: string, revision: PendingRevisionRow | null): Promise<void> {
  await db.query('update decisions set revision = $2, updated_at = now() where id = $1', [id, revision ? JSON.stringify(revision) : null]);
}

/** Weighs the citation, the numbers it held before it moved, and the title over the body, so SHOP-2001 or a title word finds its record first. */
export async function reindex(db: Db, id: string): Promise<void> {
  await reindexAll(db, [id]);
}

/** The same search words for many records in one statement. */
export async function reindexAll(db: Db, ids: readonly string[]): Promise<void> {
  await db.query(
    `update decisions d set search =
        setweight(to_tsvector('simple', r.prefix || '-' || lpad(d.number::text, 4, '0') || ' adr-' || lpad(d.number::text, 4, '0')), 'A')
     || setweight(to_tsvector('simple', coalesce((select string_agg(ar.prefix || '-' || lpad(a.name, 4, '0'), ' ') from thing_aliases a join decision_registries ar on ar.id = a.home_id where a.kind = 'record' and a.thing_id = d.id), '')), 'A')
     || setweight(to_tsvector('english', d.title), 'A')
     || setweight(to_tsvector('english', d.context || ' ' || d.decision || ' ' || d.design || ' ' || d.consequences || ' ' || coalesce((select string_agg(a->>'option' || ' ' || (a->>'rejected'), ' ') from jsonb_array_elements(d.alternatives) a), '')), 'B')
     || setweight(to_tsvector('simple', coalesce((select string_agg(x, ' ') from jsonb_array_elements_text(d.deciders || d.authors) x), '') || ' ' || coalesce(d.owner, '')), 'C')
       from decision_registries r where r.id = d.registry_id and d.id = any($1::text[])`,
    [[...ids]],
  );
}

export async function linksOf(db: Db, decisionIds: readonly string[]): Promise<LinkRow[]> {
  if (!decisionIds.length) return [];
  return once(`decision-links\n${[...decisionIds].sort().join(',')}`, ['decision_links'], () => db.query<LinkRow>('select decision_id, document_id, target_kind, target_id from decision_links where decision_id = any($1::text[]) order by document_id, target_kind, target_id', [[...decisionIds]]));
}

export async function linksToDocument(db: Db, documentId: string): Promise<LinkRow[]> {
  return db.query<LinkRow>('select decision_id, document_id, target_kind, target_id from decision_links where document_id = $1', [documentId]);
}

export async function setLinks(db: Db, orgId: string, decisionId: string, links: readonly Omit<LinkRow, 'decision_id'>[]): Promise<void> {
  await db.query('delete from decision_links where decision_id = $1', [decisionId]);
  for (const l of links) {
    await db.query('insert into decision_links (decision_id, org_id, document_id, target_kind, target_id) values ($1, $2, $3, $4, $5) on conflict do nothing', [decisionId, orgId, l.document_id, l.target_kind, l.target_id]);
  }
}

/**
 * Keeps who made a record accepted (VAN-3022), after a write and before its revision: the writer when
 * this write moved it to Accepted from another status, nobody while it is proposed or declined. Any
 * other write leaves the acceptance that stands.
 */
export async function stampAcceptance(db: Db, decisionId: string, by: { readonly userId: string; readonly via: string | null }): Promise<void> {
  const before = (await maybe<{ status: string | null }>(db, "select snapshot->>'status' as status from decision_revisions where decision_id = $1 order by created_at desc, id desc limit 1", [decisionId]))?.status ?? null;
  await db.query(
    `update decisions set
       accepted_by = case when status = 'accepted' and $2::text is distinct from 'accepted' then $3 when status in ('proposed', 'declined') then null else accepted_by end,
       accepted_via = case when status = 'accepted' and $2::text is distinct from 'accepted' then $4 when status in ('proposed', 'declined') then null else accepted_via end,
       accepted_at = case when status = 'accepted' and $2::text is distinct from 'accepted' then now() when status in ('proposed', 'declined') then null else accepted_at end
     where id = $1`,
    [decisionId, before, by.userId, by.via],
  );
}

export async function addRevision(db: Db, r: { orgId: string; decisionId: string; snapshot: unknown; message: string; authorUserId: string | null; surface: string; agent: string | null; conversation?: string | undefined }): Promise<void> {
  // It takes a place in the feed, so a page read before it is known to be (seen.ts).
  await openWrite(db);
  // The substance the record has now, after the write this revision keeps (VAN-3111).
  await db.query('insert into decision_revisions (id, org_id, decision_id, snapshot, message, author_user_id, surface, agent, conversation_id, substance) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, (select substance from decisions where id = $3))', [
    randomId(),
    r.orgId,
    r.decisionId,
    JSON.stringify(r.snapshot),
    r.message,
    r.authorUserId,
    r.surface,
    r.agent,
    r.conversation ?? null,
  ]);
}

export interface RevisionRow {
  readonly id: string;
  readonly snapshot: Record<string, unknown>;
  readonly message: string;
  readonly author_user_id: string | null;
  readonly author_label: string | null;
  readonly surface: string;
  readonly created_at: Date;
}

export async function revisionsOf(db: Db, decisionId: string): Promise<RevisionRow[]> {
  return db.query<RevisionRow>(
    `select v.id, v.snapshot, v.message, v.author_user_id, coalesce(u.display_name, u.email) as author_label, v.surface, v.created_at
       from decision_revisions v left join users u on u.id = v.author_user_id
      where v.decision_id = $1 order by v.created_at desc, v.id`,
    [decisionId],
  );
}

