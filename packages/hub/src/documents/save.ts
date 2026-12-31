/**
 * Saving a document: one version per save, optimistic concurrency against
 * the expected parent, a three-way merge when the head moved, the check
 * that refuses a version with errors, a draw of the head (one per burst), a
 * search index update, the decision citations the head makes, and an audit
 * line. A kind changes only by its space's leads; another author's kind is
 * kept as a proposal for them (VAN-3179). Each save logs one `save.phases` line with the milliseconds of
 * every phase, whatever its outcome.
 */
import { refuseHiddenChange } from '../access/narrowing.ts';
import { holdIfSensitive } from '../access/guard.ts';
import { queueBundleNotices } from '../bundles/notify.ts';
import { JOURNAL } from '../journal/store.ts';
import { DASHBOARDS } from '../dashboards/model.ts';
import { slug as slugOf } from '@vantage/model';
import type { Db } from '../db/db.ts';
import type { AppContext } from '../context.ts';
import type { AwayData } from './away.ts';
import { channelName, maybe } from '../db/db.ts';
import { randomId, sha256 } from '../crypto.ts';
import type { Logger } from '../log.ts';
import type { Surface } from '../audit.ts';
import type { Principal } from '../auth/principal.ts';
import { audit } from '../audit.ts';
import { badRequest } from '../http.ts';
import { loadStored, loadedBindDetail, loadedSources, type BindDetail, type ImportMap } from './model.ts';
import { mergeYaml, unifiedDiff } from './merge.ts';
import { versionById, type DocumentRow, type VersionRow } from './repo.ts';
import { enqueueDraw, enqueueDraws } from '../worker/jobs.ts';
import { queueStalePass } from '../jobs/stale-queue.ts';
import { wantPass } from '../tracking/step-wake.ts';
import { DOC_CHANNEL_PREFIX } from '../worker/artifacts.ts';
import { keptAttachments, overlayAttachments, type Attachment } from './assets.ts';
import type { FileMerge } from './pages.ts';
import { indexDocument, movedCitationsOf, type MovedCitation } from '../decisions/citations.ts';
import { contractFailures, contractHolders, holdContracts } from './contracts.ts';
import { brokenLinks, indexLinks, linkedDocuments, linkingDocuments, strandedItems, type BrokenLink, type StrandedLink } from './links.ts';
import { registerKind } from '../tracking/register.ts';
import { indexSeams, SPINE } from '../conflicts/seams.ts';
import { rebuildFor } from '../standards/publish.ts';
import { checkDocument, refuseErrors, spareEarlierBreaks } from './check.ts';
import type { Finding } from '../render/tasks.ts';
import type { PageLink } from '../render/save-facts.ts';
import { addressHeld, syncParts } from '../identity/things.ts';
import { findDocumentQuotes, holdDocument } from '../graph/document-lines.ts';
import { heldPage, keepPage } from '../pages/links.ts';
import { thingsInsert, thingsOf } from '../estate/keep.ts';
import { refreshAfterSave } from '../pages/refresh.ts';
import { replacementId } from '../pages/aside.ts';
import { keepUpdated } from '../pages/updated.ts';
import { checkStewards, indexGlossary } from '../glossary/store.ts';
import { recordAct } from '../desk/acts.ts';
import { noteMade } from '../sprout/made.ts';
import { documentLink } from '../text/links.ts';
import { askSites } from '../sites/linked.ts';
import { indexNames } from '../identity/index-names.ts';
import { gatesAtProof } from '../tracking/gates.ts';
import { leadNames, leads, leadsOf, NotALead } from '../leads.ts';
import { proposeSetup } from '../tracking/setup-propose.ts';
import type { KindChange } from '../tracking/setup-change.ts';
import type { WorkspaceRow } from '../authz.ts';
import { commentedViews, followDocument } from '../page-comments/places.ts';
import { auditCrossing, mayPlace, type Placer } from '../areas/area.ts';


/** Whose work a save is: carried from the version it builds on, or named (VAN-3185). */
export type Credit = 'carry' | { readonly userId: string | null };

/** The user a save is credited to: the author, the head's credit for housekeeping, or the one named. */
export function creditOf(input: Pick<SaveInput, 'credit' | 'authorUserId'>, head: Pick<VersionRow, 'credit_user_id'> | undefined): string | null {
  if (input.credit === undefined) return input.authorUserId;
  if (input.credit === 'carry') return head ? head.credit_user_id : input.authorUserId;
  return input.credit.userId;
}

export interface SaveInput {
  readonly orgId: string;
  readonly workspaceId: string;
  /** Existing document id, or undefined to create one. */
  readonly documentId?: string | undefined;
  /** The id a new document takes: an import keeps the one it had in the hub it came from (VAN-3045). Undefined mints one. */
  readonly newId?: string | undefined;
  /** Name for a new document; ignored for an existing one unless `rename` is set. */
  readonly name?: string | undefined;
  /** Slug for a new document; defaults to the slug of the name. */
  readonly slug?: string | undefined;
  readonly yaml: string;
  readonly imports?: ImportMap | undefined;
  readonly pins?: Record<string, unknown> | undefined;
  /** Files new in this save, already stored; laid over the head's files by path. Files neither the YAML nor a page names are dropped. */
  readonly attachments?: readonly Attachment[] | undefined;
  /** Files new in this save, settled against the head inside the save: a page both sides changed is merged or comes back as a conflict. One the version would not keep (no doc view or page names it) refuses the save with 400. */
  readonly files?: FileMerge | undefined;
  readonly message?: string | undefined;
  /** The version the caller edited from; undefined skips the concurrency check. */
  readonly expectedVersionId?: string | undefined;
  /** Documents written in the same pass that the workspace does not hold yet, by slug, as they will stand: a page may name one. */
  readonly together?: Readonly<Record<string, AwayData>> | undefined;
  readonly authorUserId: string | null;
  /**
   * Whose work the version is (VAN-3185). Left out, the author. `carry` is
   * housekeeping on someone's work (links that follow a move, a split): it
   * keeps the credit of the version it builds on. A user names it outright,
   * as a split's new document does with the credit of the one it came from.
   */
  readonly credit?: Credit | undefined;
  /** When the version's work was done, for work that came from another system (an ISO time); never later than now, nor before the version it builds on. Left out, now. */
  readonly at?: string | undefined;
  /** Who saves, when a person or an agent does: a kind's base in another workspace must be one they can read (VAN-3025). */
  readonly writer?: Principal | undefined;
  /** A new document written into an area of a space names what it is, one of the kinds the area holds (VAN-2040); the hub's own acts carry it. */
  readonly placed?: Placer | undefined;
  readonly who: string;
  readonly surface: Surface;
}

export type SaveResult =
  | { status: 'saved'; document: DocumentRow; version: VersionRow; merged: boolean; /** It holds a page, whose freshness is worked out after the save. */ pages?: true; /** Decision citations that name a record by a number it held before it moved. */ moved: readonly MovedCitation[]; /** Pages in other documents that name what this save took away (VAN-3040). */ broken: readonly BrokenLink[]; /** Tracked items still linked to a box or view this save took away. */ stranded: readonly StrandedLink[]; /** Links its pages had broken before this save, which it kept (VANW-910). */ unmended?: readonly Finding[]; /** The gates of its own a kind draws that no space setting reaches, in a space that checks by proof (VAN-3152). */ gates?: readonly string[]; /** What its pages owe the templates they were made from (VAN-3046). */ owed?: readonly Finding[]; /** The claims this save added, by id (VAN-3221). */ claimed?: readonly string[]; /** Its links to page files that lead to no page yet. */ missing?: readonly PageLink[] }
  | { status: 'unchanged'; document: DocumentRow; version: VersionRow; moved: readonly MovedCitation[]; broken: readonly BrokenLink[]; stranded: readonly StrandedLink[] }
  | { status: 'conflict'; document: DocumentRow; head: VersionRow; diff: string; preview: string; conflicts: number; /** The page in conflict; absent when it is the YAML. */ path?: string };

type Space = Pick<WorkspaceRow, 'id' | 'org_id' | 'slug' | 'owner_user_id'>;

/** A head that defined a kind had a top-level kind block; only such a head is looked up, so a plain document's save asks nothing more. */
const KIND_BLOCK = /^kind:/m;

/** A kind saved by an author who does not lead its space: the save rolls back, and the change it carried is proposed. */
class KindByOther extends Error {
  constructor(
    readonly space: Space,
    readonly change: KindChange,
  ) {
    super(`only the leads of ${space.slug} change its kinds`);
  }
}

/** Saves one version, or refuses with 422 and every error when the version it would write has any; nothing is saved then. */
export async function saveDocument(ctx: AppContext, input: SaveInput): Promise<SaveResult> {
  const { db, log } = ctx;
  log.info('save.start', { workspaceId: input.workspaceId, documentId: input.documentId ?? null, surface: input.surface, expected: input.expectedVersionId ?? null });
  const phases = new Phases();
  let status: SaveResult['status'] | 'failed' = 'failed';
  try {
    // A web page a line quotes is read before any row is locked.
    if (input.writer) await findDocumentQuotes(ctx, input);
    const result = await saveInTransaction(ctx, input, phases).catch(async (err: unknown) => {
      // A kind by an author who does not lead the space is kept as a proposal for its leads once the save rolled back (VAN-3179).
      if (!(err instanceof KindByOther) || !input.writer) throw err;
      const key = await proposeSetup(ctx, input.writer, err.space, err.change);
      log.info('save.refused.lead', { workspaceId: input.workspaceId, documentId: input.documentId ?? null, proposal: key });
      throw new NotALead(err.space.slug, 'kinds', leadNames(await leadsOf(db, err.space)), key);
    });
    phases.lap('commit');
    status = result.status;
    if (result.status === 'saved' && result.pages) await refreshAfterSave(ctx, input.orgId, result.document.id);
    log.info('save.end', { status: result.status, documentId: result.document.id });
    return result;
  } finally {
    log.info('save.phases', { documentId: input.documentId ?? null, surface: input.surface, status, ms: phases.total(), phases: phases.ms });
  }
}

/** Milliseconds spent in each named phase, measured from the end of the one before. */
class Phases {
  readonly ms: Record<string, number> = {};
  private readonly started = Date.now();
  private last = this.started;

  lap(name: string): void {
    const now = Date.now();
    this.ms[name] = (this.ms[name] ?? 0) + now - this.last;
    this.last = now;
  }

  total(): number {
    return Date.now() - this.started;
  }
}

async function saveInTransaction(ctx: AppContext, input: SaveInput, phases: Phases): Promise<SaveResult> {
  const { db, log } = ctx;
  return db.transaction(async (tx) => {
    phases.lap('begin');
    // Asked for together, so they are one trip: the document, and the views whose comments follow this save.
    const [locked, commented] = input.documentId ? await Promise.all([maybe<DocumentRow>(tx, 'select * from documents where id = $1 for update', [input.documentId]), commentedViews(tx, input.documentId)]) : [undefined, []];
    let doc = locked;
    if (input.documentId && !doc) throw new Error(`document ${input.documentId} not found`);
    const head = doc?.head_version_id ? await versionById(tx, doc.head_version_id) : undefined;
    phases.lap('lock');
    let yaml = input.yaml;
    let merged = false;
    // The version the caller read, when the head has moved since.
    const base = head && input.expectedVersionId !== undefined && input.expectedVersionId !== head.id ? await versionById(tx, input.expectedVersionId) : undefined;
    if (doc && head && input.expectedVersionId !== undefined && input.expectedVersionId !== head.id) {
      if (!base || base.document_id !== doc.id) throw new Error(`expected version ${input.expectedVersionId} does not belong to this document`);
      const m = mergeYaml(base.yaml, head.yaml, input.yaml);
      if (!m.ok) {
        log.warn('save.conflict', { documentId: doc.id, head: head.id, expected: base.id, conflicts: m.conflicts });
        return { status: 'conflict', document: doc, head, diff: unifiedDiff(`version ${base.id}`, base.yaml, `version ${head.id}`, head.yaml), preview: m.preview, conflicts: m.conflicts } satisfies SaveResult;
      }
      yaml = m.text;
      merged = true;
      log.info('save.merged', { documentId: doc.id, head: head.id, expected: base.id, changed: m.changed });
    }
    const imports = input.imports ?? head?.imports ?? {};
    phases.lap('merge');
    const files = input.files ? await input.files({ base, head }) : { attachments: [...(input.attachments ?? [])] };
    phases.lap('files');
    if ('conflict' in files) {
      if (!doc || !head) throw new Error('a new document has no head to conflict with');
      return { status: 'conflict', document: doc, head, ...files.conflict } satisfies SaveResult;
    }
    const offered = overlayAttachments(head?.attachments ?? [], files.attachments);
    // What the writer cannot see stays as it is (VAN-2012).
    if (doc && head && input.writer) await refuseHiddenChange(tx, input.writer, doc, head, { yaml, attachments: offered });
    // The text as it would be stored, after any merge, checked and read once on a render thread: a version with errors is never written, whichever way it came. Its reads go through this transaction.
    const scope = { orgId: input.orgId, workspaceId: input.workspaceId, attachments: offered, self: doc?.slug, together: input.together };
    const first = await checkDocument({ ...ctx, db: tx }, scope, { yaml, imports, save: true, commented }, (phase) => phases.lap(phase));
    // A link broken before this save warns; only one it adds refuses it (VANW-910).
    const { out: checked, unmended } = await spareEarlierBreaks({ ...ctx, db: tx }, { ...scope, attachments: head?.attachments ?? [] }, first, head ? { yaml: head.yaml, imports: head.imports } : undefined);
    const facts = checked.save!;
    const attachments = keptAttachments(offered, facts.files);
    // A file the caller brings that the version would not keep is a mistake to name, never one to drop in silence.
    const unnamed = input.files ? unnamedFiles(files.attachments, attachments) : [];
    if (unnamed.length) {
      log.info('save.refused.unnamed', { documentId: doc?.id ?? null, paths: unnamed });
      throw badRequest(`nothing was saved: no doc view or page names ${unnamed.join(', ')}. A page needs a doc view whose file is its path; a picture needs the YAML or a page that embeds it; an artifact needs an artifacts entry`, { paths: unnamed });
    }
    refuseErrors(ctx, scope, checked);
    // The docs contracts these pages serve, as they stand before the save (VAN-3110).
    const txCtx = { ...ctx, db: tx };
    const holders = await contractHolders(tx, { workspaceId: input.workspaceId, documentId: doc?.id, names: [...new Set(facts.away.map((l) => l.document))] });
    const held = await contractFailures(txCtx, holders);
    // A stewarded term changes only by its steward (VAN-3099).
    await checkStewards(tx, input.writer, doc?.id, facts.glossaries);
    if (!doc) {
      const name = input.name ?? facts.title ?? 'Untitled';
      const slug = await uniqueSlug(tx, input.orgId, input.workspaceId, slugOf(input.slug ?? name) || 'untitled');
      const id = input.newId ?? randomId();
      const entered = await mayPlace(tx, input.orgId, input.placed ?? {}, slug, input.workspaceId);
      await tx.query('insert into documents (id, org_id, workspace_id, name, slug, created_by) values ($1, $2, $3, $4, $5, $6)', [id, input.orgId, input.workspaceId, name, slug, creditOf(input, undefined)]);
      doc = (await maybe<DocumentRow>(tx, 'select * from documents where id = $1', [id]))!;
      log.info('save.document.created', { documentId: id, slug });
      await auditCrossing(tx, log, { orgId: input.orgId, who: input.who, surface: input.surface }, entered, slug);
    }
    const hash = await sha256(JSON.stringify(attachments.length ? { yaml, imports, attachments: attachments.map((a) => [a.path, a.hash]) } : { yaml, imports }));
    if (head && head.hash === hash && JSON.stringify(input.pins ?? head.pins) === JSON.stringify(head.pins)) {
      log.info('save.unchanged', { documentId: doc.id, head: head.id });
      return { status: 'unchanged', document: doc, version: head, moved: await movedCitationsOf(tx, doc.id), broken: [], stranded: [] } satisfies SaveResult;
    }
    // Only a space's leads change its kinds (VAN-3179): a kind document saved by another author rolls back, and its text becomes a proposal.
    if (input.writer && (facts.kindDocument || (head && KIND_BLOCK.test(head.yaml) && (await maybe(tx, 'select 1 as x from item_kinds where document_id = $1', [doc.id]))))) {
      const space = (await maybe<Space>(tx, 'select id, org_id, slug, owner_user_id from workspaces where id = $1', [input.workspaceId]))!;
      if (!(await leads(tx, input.writer, space))) throw new KindByOther(space, { id: 'c1', do: 'kind', space: space.slug, document: doc.slug, base: head?.id ?? null, yaml });
    }
    const id = randomId();
    // A document a job's run makes or writes shows in its delivery on its person's Desk, once per run (VAN-5022, VAN-5040).
    if (input.writer) await recordAct(ctx, tx, input.writer, { kind: 'made', title: doc.name, thing: `document:${doc.id}`, workspaceId: doc.workspace_id });
    // What it says of the estate, which a run of the detectors measures (VAN-0004), goes with it in one statement.
    const [made] = await tx.query<{ created_at: Date }>(`with things as (${thingsInsert({ doc: 3, org: 2, from: 17 }, 'replace')}) insert into versions (id, org_id, document_id, hash, yaml, imports, pins, attachments, author_user_id, surface, message, parent_id, conversation_id, credit_user_id, created_at) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, greatest(least(coalesce($15::timestamptz, now()), now()), $16::timestamptz)) returning created_at`, [
      id,
      input.orgId,
      doc.id,
      hash,
      yaml,
      JSON.stringify(imports),
      JSON.stringify(input.pins ?? head?.pins ?? {}),
      JSON.stringify(attachments),
      input.authorUserId,
      input.surface,
      input.message ?? '',
      head?.id ?? null,
      input.writer?.conversation ?? null,
      creditOf(input, head),
      input.at ?? null,
      head?.created_at ?? null,
      ...thingsOf(facts.estate),
    ]);
    // A version Sprout saves in a conversation is noted for the card of the step that saved it (VAN-5042 point 11).
    if (input.writer?.conversation) {
      const space = (await maybe<{ slug: string }>(tx, 'select slug from workspaces where id = $1', [doc.workspace_id]))!.slug;
      await noteMade(tx, input.writer, { verb: 'saved', address: `${space}/${doc.slug}`, version: id, link: documentLink(ctx, space, doc.slug) });
    }
    phases.lap('version');
    // The document that took its place is kept by its id (VAN-3046).
    const replacedBy = await replacementId(ctx, tx, doc, facts.aside, facts.aside.replacedBy !== undefined && head ? loadStored(head.yaml, head.imports).document?.replaced_by : undefined, input.writer);
    const name = input.name && input.documentId === undefined ? input.name : facts.title ?? doc.name;
    const binds = facts.binds;
    // Asked beside the update, so neither is a trip of its own.
    const [pages, [had]] = await Promise.all([
      facts.page !== undefined || heldPage(tx, doc.id),
      tx.query<{ lines: boolean }>("update documents set head_version_id = $2, name = $3, search = to_tsvector('english', $4), search_text = $4, bind_sources = $5, bind_detail = $8, form = $6, parts = $7, archived = $9, for_agents = $10, replaced_by_id = $11, updated_at = now() where id = $1 returning exists (select 1 from supports where holder_id = $1) as lines", [doc.id, id, name, `${name}${facts.searchAfterName}`, JSON.stringify(binds), facts.form, facts.parts ?? null, JSON.stringify(facts.bindDetail), facts.aside.archived, facts.aside.agents, replacedBy]),
      // Those who follow a bundle that holds it hear of the change, once a burst of saves settles (VAN-3049).
      queueBundleNotices(tx, { id: doc.id, org_id: input.orgId, workspace_id: doc.workspace_id }),
    ]);
    // Every view, box, page, and section keeps its id across saves (VAN-3045).
    await syncParts(tx, { id: doc.id, org_id: input.orgId, workspace_id: doc.workspace_id }, id, facts.things);
    // What its parts rest on, once each has its id: a source that is not there, or that does not say a quote, refuses the save (VAN-3221). A document that rests on nothing, and did not before, sends nothing for it.
    const claimed = facts.grounds.length || had?.lines ? await holdDocument(ctx, tx, { id: doc.id, org_id: input.orgId, workspace_id: doc.workspace_id, slug: doc.slug }, facts.grounds, input.writer) : [];
    // Each comment on a part of it finds its words again, or says they changed (VAN-3048).
    if (commented.length) await followDocument(tx, log, doc.id, facts.words);
    // A line that matches the workspace's patterns holds this version from bundle readers (VAN-2012).
    await holdIfSensitive(ctx, tx, doc, { id, yaml, attachments }, head);
    phases.lap('head');
    const { moved, pageCited } = await indexDocument(tx, input.orgId, doc.id, id, facts.cites);
    // A spine's seams are what an approved item's records sit on (VAN-3111).
    if (doc.slug === SPINE) await indexSeams(ctx, tx, input.orgId, doc.workspace_id);
    // A page that cites a line is one of its procedures: the editions that carry it follow the save.
    await rebuildFor(ctx, tx, input.orgId, input.who, pageCited);
    phases.lap('citations');
    // A kind block makes the document a kind the hub enforces; a save that would break one saves nothing.
    const kind = await registerKind(tx, { orgId: input.orgId, workspaceId: input.workspaceId, documentId: doc.id, versionId: id, doc: facts.kindDocument, writer: input.writer });
    // A gate of its own that no setting reaches is said out loud where the space checks by proof (VAN-3152).
    const gates = kind && facts.kindDocument ? await gatesAtProof(tx, kind) : [];
    phases.lap('kind');
    const owed = checked.warnings.filter((w) => w.code.startsWith('template-'));
    // What its pages name elsewhere in the workspace, and the pages elsewhere that name what it took away (VAN-3040).
    const missing = await indexLinks(tx, input.orgId, input.workspaceId, doc.id, facts.away, facts.paths);
    // What its pages embed, name, and rest on, which says when they go out of date (VAN-3047).
    if (pages) await keepPage(ctx, tx, { orgId: input.orgId, id: doc.id, workspaceId: input.workspaceId, versionId: id, form: facts.form }, facts.page, input.writer, new Set(Object.keys(input.together ?? {})));
    // Which version last changed each page, and who made it (VAN-3046).
    if (pages) await keepUpdated(tx, doc.id, { id, yaml, attachments, at: made!.created_at, userId: creditOf(input, head) }, input.credit === 'carry' && head !== undefined);
    await askSites(tx, input.orgId, facts.sites);
    holdContracts(ctx, holders, held, await contractFailures(txCtx, holders));
    const terms = await indexGlossary(tx, input.orgId, doc.id, facts.glossaries);
    if (terms) log.info('save.glossary', { documentId: doc.id, terms });
    // Everything its pages name, its own new terms among them (VANW-267).
    const names = indexNames(tx, input.orgId, { kind: 'document', id: doc.id, version: id }, facts.names);
    const [broken, stranded] = await Promise.all([brokenLinks(tx, doc.id, facts.holds), strandedItems(tx, doc.id, facts.holds), names]);
    if (broken.length) log.info('save.links.broken', { documentId: doc.id, broken: broken.length });
    if (stranded.length) log.info('save.links.stranded', { documentId: doc.id, stranded: stranded.length });
    phases.lap('links');
    const jobId = await enqueueDraw(tx, { orgId: input.orgId, kind: 'render', documentId: doc.id, payload: { versionId: id } });
    // A box that says something new, or a seam of the spine, can move what approved work rests on (VAN-3111).
    await queueStalePass(tx, input.orgId);
    // A step whose check reads this hub is looked at again (VAN-3188).
    await wantPass(tx, input.orgId, 'saved');
    const [linking, linked] = await Promise.all([linkingDocuments(tx, doc.id), linkedDocuments(tx, doc.id)]);
    // A page elsewhere that reads this document draws again; a view whose digest stays the same is taken as it was.
    await enqueueDraws(tx, { orgId: input.orgId, kind: 'overlay', documentIds: linking, payload: { reason: 'a document it names changed' } });
    // A diagram this one's pages name reads them for its docs contract, so its notes are worked out again.
    await enqueueDraws(tx, { orgId: input.orgId, kind: 'overlay', documentIds: linked, payload: { reason: 'a page that names it changed' } });
    // Open viewers hear of the save as it commits, and lay the new version out themselves while the hub draws it.
    await tx.notify(channelName(DOC_CHANNEL_PREFIX, doc.id), JSON.stringify({ versionId: id, saved: true }));
    await audit(tx, log, { orgId: input.orgId, who: input.who, what: 'document.save', surface: input.surface, target: `document:${doc.id}`, details: { versionId: id, merged, message: input.message ?? '', diagnostics: facts.diagnostics } });
    phases.lap('draw');
    const version = (await versionById(tx, id))!;
    log.info('save.version.created', { documentId: doc.id, versionId: id, parent: head?.id ?? null, merged, renderJob: jobId, binds, files: attachments.length, });
    return { status: 'saved', document: { ...doc, head_version_id: id, name }, version, merged, moved, broken, stranded, ...(facts.page ? { pages: true } : {}), ...(owed.length ? { owed } : {}), ...(missing.length ? { missing } : {}), ...(unmended.length ? { unmended } : {}), ...(gates.length ? { gates } : {}), ...(claimed.length ? { claimed } : {}) } satisfies SaveResult;
  });
}

/** The paths among the files a save brought that the version does not keep. */
function unnamedFiles(brought: readonly Attachment[], kept: readonly Attachment[]): string[] {
  const held = new Set(kept.map((a) => a.path));
  return brought.map((a) => a.path).filter((path) => !held.has(path)).sort();
}

/**
 * Recomputes every document's sources, and what it reads of them, from its
 * head version, so a release that reads more of a document (an `observe`
 * block, an imported file) redraws documents saved before it. Runs with
 * migrations.
 */
export async function refreshBindSources(db: Db, log: Logger): Promise<number> {
  const rows = await db.query<{ id: string; bind_sources: string[]; bind_detail: BindDetail | null; yaml: string; imports: ImportMap }>('select d.id, d.bind_sources, d.bind_detail, v.yaml, v.imports from documents d join versions v on v.id = d.head_version_id');
  let changed = 0;
  for (const r of rows) {
    const loaded = loadStored(r.yaml, r.imports);
    const binds = loadedSources(loaded);
    const detail = loadedBindDetail(loaded);
    if (JSON.stringify(binds) === JSON.stringify(r.bind_sources ?? []) && sameDetail(detail, r.bind_detail)) continue;
    await db.query('update documents set bind_sources = $2, bind_detail = $3 where id = $1', [r.id, JSON.stringify(binds), JSON.stringify(detail)]);
    changed++;
    log.info('binds.refreshed', { documentId: r.id, from: r.bind_sources, to: binds });
  }
  log.info('binds.refresh.end', { documents: rows.length, changed });
  return changed;
}

/** Whether two reads of a document's sources say the same; a jsonb column keeps its keys in its own order. */
const sameDetail = (a: BindDetail, b: BindDetail | null): boolean => !!b && (['keys', 'observes', 'decks'] as const).every((k) => JSON.stringify(a[k]) === JSON.stringify(b[k] ?? []));

async function uniqueSlug(tx: Db, orgId: string, workspaceId: string, base: string): Promise<string> {
  let s = base;
  // The journal's address is no document's slug (VAN-3083), and an address another document held stays its own (VAN-3045).
  for (let i = 2; s === JOURNAL || s === DASHBOARDS || (await maybe(tx, 'select 1 as x from documents where workspace_id = $1 and slug = $2', [workspaceId, s])) || (await addressHeld(tx, orgId, 'document', workspaceId, s)); i++) s = `${base}-${i}`;
  return s;
}
