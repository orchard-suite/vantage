/**
 * Documents, comments, and decision records, written in bulk (DEV-3004) in
 * the shape a save leaves: a document with its head version, its search
 * words, what it holds as parts, and its render queued; a comment on a
 * document; a record with its first revision and its search words.
 */
// The record modules load before the save's, as they do in the hub.
import '../../packages/hub/src/decisions/parts.ts';
import type { Db } from '../../packages/hub/src/db/db.ts';
import { randomId, sha256 } from '../../packages/hub/src/crypto.ts';
import { reindexAll } from '../../packages/hub/src/decisions/repo.ts';
import { DEFAULT_CATEGORIES } from '../../packages/hub/src/decisions/types.ts';
import { ulid } from '../../packages/hub/src/decisions/ulid.ts';
import { saveFacts, type SaveFacts } from '../../packages/hub/src/render/save-facts.ts';
import { enqueueDraws } from '../../packages/hub/src/worker/jobs.ts';
import { chunks, insertAll, type Row } from './rows.ts';
import { recordWords } from './text.ts';

export interface NewDocument {
  readonly workspaceId: string;
  readonly slug: string;
  readonly yaml: string;
  readonly author: string;
  /** When it was saved, in milliseconds; now when absent. */
  readonly at?: number;
}

export interface WrittenDocument {
  readonly id: string;
  readonly slug: string;
  readonly versionId: string;
  readonly facts: SaveFacts;
}

/** A kind's text is a pipeline's, as a kinds file is; any other document is a person's in the browser. */
const surfaceOf = (f: SaveFacts): { surface: string; message: string } => (f.kindDocument ? { surface: 'api', message: 'kinds file from a pipeline' } : { surface: 'browser', message: '' });

/** Writes each document with its one version and its parts, and queues its render. Answers them in the order given. */
export async function writeDocuments(db: Db, org: string, docs: readonly NewDocument[]): Promise<WrittenDocument[]> {
  const out: WrittenDocument[] = [];
  const documents: Row[] = [];
  const versions: Row[] = [];
  const things: Row[] = [];
  for (const d of docs) {
    const facts = saveFacts(d.yaml, {}, {});
    if (facts.diagnostics) throw new Error(`the made-up document ${d.slug} does not check`);
    const id = randomId();
    const versionId = randomId();
    const at = new Date(d.at ?? Date.now()).toISOString();
    const name = facts.title ?? d.slug;
    documents.push({ id, org_id: org, workspace_id: d.workspaceId, name, slug: d.slug, head_version_id: versionId, search_text: `${name}${facts.searchAfterName}`, bind_sources: '[]', bind_detail: JSON.stringify(facts.bindDetail), created_by: d.author, cites_version_id: versionId, form: facts.form, parts: facts.parts ?? null, parts_version_id: versionId, created_at: at, updated_at: at });
    versions.push({ id: versionId, org_id: org, document_id: id, hash: await sha256(JSON.stringify({ yaml: d.yaml, imports: {} })), yaml: d.yaml, author_user_id: d.author, ...surfaceOf(facts), created_at: at });
    things.push(...partThings(org, d.workspaceId, id, facts));
    out.push({ id, slug: d.slug, versionId, facts });
  }
  await insertAll(db, 'documents', documents, 4, { search: "to_tsvector('english', r.search_text)" });
  await insertAll(db, 'versions', versions);
  await insertAll(db, 'things', things);
  for (const ids of chunks(out.map((d) => d.id), 5_000)) await enqueueDraws(db, { orgId: org, kind: 'render', documentIds: ids });
  return out;
}

/** A document's views, boxes, and pages as things it holds, and each page's sections in its page or its view. */
function partThings(org: string, workspace: string, doc: string, f: SaveFacts): Row[] {
  const out: Row[] = [];
  const homes = new Map<string, string>();
  for (const p of f.things) {
    if (p.kind === 'section') continue;
    const id = randomId();
    homes.set(`${p.kind}\0${p.name}`, id);
    out.push({ id, org_id: org, kind: p.kind, home_id: doc, name: p.name, path: p.kind === 'view' ? (p.path ?? null) : null, hash: p.kind === 'box' ? (p.hash ?? null) : null, workspace_id: workspace });
  }
  for (const p of f.things) {
    if (p.kind !== 'section') continue;
    const home = 'page' in p.in ? homes.get(`page\0${p.in.page}`) : homes.get(`view\0${p.in.view}`);
    if (home) out.push({ id: randomId(), org_id: org, kind: 'section', home_id: home, name: p.name, path: null, hash: null, workspace_id: workspace });
  }
  return out;
}

export interface NewComment {
  readonly documentId: string;
  readonly text: string;
  readonly author: string;
  readonly at: number;
}

/** Comments on documents, as a person leaves one. */
export async function writeComments(db: Db, org: string, comments: readonly NewComment[]): Promise<void> {
  await insertAll(db, 'comments', comments.map((c) => ({ id: randomId(), org_id: org, document_id: c.documentId, text: c.text, author_user_id: c.author, created_at: new Date(c.at).toISOString() })));
}

/** A registry to fill, with the person who decides and owns its records. */
export interface RecordPlace {
  readonly registryId: string;
  readonly prefix: string;
  readonly workspace: string;
  readonly lead: { readonly id: string; readonly email: string };
  /** How many records, and the number the made-up words start from. */
  readonly count: number;
  readonly seed: number;
}

/** Accepted records, each with the revision its making keeps, numbered in their category as the hub numbers them. */
export async function writeRecords(db: Db, org: string, places: readonly RecordPlace[]): Promise<number> {
  const decisions: Row[] = [];
  const revisions: Row[] = [];
  const now = new Date().toISOString();
  const today = now.slice(0, 10);
  for (const pl of places) {
    const next = new Map<number, number>();
    for (let k = 0; k < pl.count; k++) {
      const w = recordWords(pl.seed + k, DEFAULT_CATEGORIES.length);
      const n = (next.get(w.category) ?? 0) + 1;
      next.set(w.category, n);
      const number = w.category * 1000 + n;
      const id = ulid();
      const ref = `${pl.prefix}-${String(number).padStart(4, '0')}`;
      const people = [pl.lead.email];
      decisions.push({ id, org_id: org, registry_id: pl.registryId, number, category: w.category, title: w.title, status: 'accepted', decided_on: w.decidedOn, updated_on: today, deciders: JSON.stringify(people), context: w.context, decision: w.decision, consequences: w.consequences, alternatives: JSON.stringify(w.alternatives), created_by: pl.lead.id, authors: JSON.stringify(people), owner: pl.lead.email, accepted_by: pl.lead.id, accepted_at: now, cites_indexed: true, created_at: now, updated_at: now });
      const snapshot = { id, ref, said: [], owner: pl.lead.email, title: w.title, amends: [], design: '', number, status: 'accepted', aliases: [], authors: people, context: w.context, governs: [], related: [], retires: [], waitsOn: null, accepted: { at: now, by: pl.lead.email, via: null, userId: pl.lead.id }, category: w.category, deciders: people, decision: w.decision, inherits: [], position: null, registry: pl.prefix, revision: null, unproven: null, amendedBy: [], decidedOn: w.decidedOn, promotion: null, refinedBy: [], updatedOn: today, workspace: pl.workspace, challenges: [], departedBy: [], machineRef: `adr:${id}`, supersedes: null, alternatives: w.alternatives, categoryName: DEFAULT_CATEGORIES.find((c) => c.digit === w.category)!.name, consequences: w.consequences, supersededBy: null };
      revisions.push({ id: randomId(), org_id: org, decision_id: id, snapshot: JSON.stringify(snapshot), message: 'created', author_user_id: pl.lead.id, surface: 'browser', created_at: now });
    }
  }
  // A record's substance is the hub's own expression of its words.
  await insertAll(db, 'decisions', decisions, 4, { substance: "decision_substance(r.title, r.status, r.decision, r.consequences, null::jsonb, null)" });
  await insertAll(db, 'decision_revisions', revisions, 4, { substance: '(select d.substance from decisions d where d.id = r.decision_id)' });
  for (const ids of chunks(decisions.map((d) => d['id'] as string), 5_000)) await reindexAll(db, ids);
  return decisions.length;
}
