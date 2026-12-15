/**
 * A change of a space's setup carried by a proposal (VAN-3179 point 2):
 * a kind's document as an author who does not lead the space wrote it,
 * one of a board's shared views, a saved query the space shares, which
 * a clean-up of unused setup stops sharing, or a shared dashboard such a
 * clean-up removes (VAN-3179 point 8). It resolves against the space as the
 * reader sees it, reads as one line of the proposal's diff, and lands only
 * when a lead accepts it: a kind as the lead's own save, merged with what
 * changed since the version it was written against; a view as the lead's
 * own write.
 */
import { parseDocumentText } from '@vantage/model';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { requireWorkspace, type AccessibleWorkspace } from '../authz.ts';
import { HttpError, badRequest } from '../http.ts';
import { documentBySlug, versionById } from '../documents/repo.ts';
import { unifiedDiff } from '../documents/merge.ts';
import { saveDocument } from '../documents/save.ts';
import { whoOf } from '../decisions/write.ts';
import { requireLead } from '../leads.ts';
import { BoardViewInputSchema } from '../prefs/board-views.ts';
import { boardAt, checkBoardView, writeBoardView } from '../prefs/board-view-write.ts';
import { sharedIn, unshareSaved } from './saved-query.ts';
import { dashboardAt } from '../dashboards/repo.ts';
import { saveDashboard } from '../dashboards/write.ts';

/** A kind's document as proposed: the space, the document by slug, the version it was written against (null for a new one), and its whole YAML. */
export interface KindChange {
  readonly id: string;
  readonly do: 'kind';
  readonly space: string;
  readonly document: string;
  readonly base: string | null;
  readonly yaml: string;
}

/** One of a board's shared views as proposed: set, or removed. */
export interface BoardChange {
  readonly id: string;
  readonly do: 'board';
  readonly space: string;
  readonly board: string;
  readonly view: string;
  readonly set?: Readonly<Record<string, unknown>> | undefined;
  readonly remove?: boolean | undefined;
}

/** A saved query shared in the space, by its slug, that the space stops sharing; its owner keeps it as their own. */
export interface QueryChange {
  readonly id: string;
  readonly do: 'query';
  readonly space: string;
  readonly query: string;
  readonly unshare: true;
}

/** A dashboard the space shares, by its slug, that a clean-up removes. */
export interface DashboardChange {
  readonly id: string;
  readonly do: 'dashboard';
  readonly space: string;
  readonly dashboard: string;
  readonly remove: true;
}

export type SetupChange = KindChange | BoardChange | QueryChange | DashboardChange;

/** Whether a proposal's change is one of a space's setup. */
export const isSetup = (c: { readonly do: string }): c is SetupChange => c.do === 'kind' || c.do === 'board' || c.do === 'query' || c.do === 'dashboard';

/** A setup change resolved: the space it changes, and its line in the diff. */
export interface SetupResolved {
  readonly space: AccessibleWorkspace;
  readonly line: string;
}

/** Lines a diff adds and takes away, without its headers. */
function counted(diff: string): { readonly added: number; readonly removed: number } {
  const lines = diff.split('\n');
  return { added: lines.filter((l) => l.startsWith('+') && !l.startsWith('+++')).length, removed: lines.filter((l) => l.startsWith('-') && !l.startsWith('---')).length };
}

/** Resolves a setup change as the reader sees the space; a change that names what is not there, or would not stand, is refused. */
export async function resolveSetup(ctx: AppContext, p: Principal, c: SetupChange): Promise<SetupResolved> {
  const fail = (why: string): never => {
    throw badRequest(`change ${c.id}: ${why}`);
  };
  const space = await requireWorkspace(ctx.db, p, c.space, 'viewer').catch((err: unknown) => (err instanceof HttpError ? fail(err.message) : Promise.reject(err)));
  if (c.do === 'dashboard') {
    const d = await dashboardAt(ctx.db, space.id, c.dashboard);
    if (!d) fail(`${space.slug} shares no dashboard ${c.dashboard}`);
    return { space, line: `${c.id}  ${space.slug}: removes the dashboard ${c.dashboard} (${d!.name}) from every member's home` };
  }
  if (c.do === 'query') {
    const q = await sharedIn(ctx.db, p.orgId, space.id, c.query);
    if (!q) fail(`${space.slug} shares no saved query ${c.query}`);
    return { space, line: `${c.id}  ${space.slug}: stops sharing the saved query ${c.query} (${q!.name}); ${q!.owner} keeps it as their own` };
  }
  if (c.do === 'board') {
    const { place, kind } = await boardAt(ctx, p.orgId, space, c.board).catch((err: unknown) => (err instanceof HttpError ? fail(err.message) : Promise.reject(err)));
    if (c.remove) return { space, line: `${c.id}  ${place} board: removes its view ${c.view}` };
    const input = BoardViewInputSchema.safeParse(c.set ?? {});
    if (!input.success) fail(`the view does not stand: ${input.error.issues.map((i) => `${i.path.join('.') || 'view'} ${i.message}`).join('; ')}`);
    checkBoardView(kind, input.data!);
    return { space, line: `${c.id}  ${place} board: sets its view ${c.view} (${input.data!.name})` };
  }
  if (!parseDocumentText(c.yaml, `${c.document}.vantage.yaml`).document?.kind) fail('a proposed kind is a Vantage document with a kind block');
  const doc = await documentBySlug(ctx.db, space.id, c.document);
  if (!c.base) return { space, line: `${c.id}  ${space.slug}/${c.document}: ${doc ? 'a new kind, though a document of that name was made since' : 'a new kind'}` };
  const base = await versionById(ctx.db, c.base);
  if (!doc || !base || base.document_id !== doc.id) fail(`${space.slug}/${c.document} holds no version ${c.base}`);
  const n = counted(unifiedDiff('base', base!.yaml, 'proposed', c.yaml));
  return { space, line: `${c.id}  ${space.slug}/${c.document}: changes the kind, +${n.added} -${n.removed} lines against its version ${c.base}${doc!.head_version_id !== c.base ? ', merged with what changed since when it is accepted' : ''}` };
}

/** Lands an accepted setup change as the lead's own act; a kind that changed since in the same places is refused with 409. */
export async function applySetup(ctx: AppContext, p: Principal, c: SetupChange, space: AccessibleWorkspace, proposal: string): Promise<string> {
  if (c.do === 'dashboard') {
    await requireLead(ctx.db, p, space, 'dashboards');
    if (!(await dashboardAt(ctx.db, space.id, c.dashboard))) return `${space.slug} already shares no dashboard ${c.dashboard}`;
    return (await saveDashboard(ctx, p, space.slug, c.dashboard, undefined)).message;
  }
  if (c.do === 'query') {
    await requireLead(ctx.db, p, space, 'saved queries');
    return (await unshareSaved(ctx.db, p.orgId, space.id, c.query)) ? `${space.slug} no longer shares the saved query ${c.query}` : `${space.slug} already shares no saved query ${c.query}`;
  }
  if (c.do === 'board') {
    await requireLead(ctx.db, p, space, 'boards');
    const r = await writeBoardView(ctx, p, space, c.board, c.view, c.remove ? null : BoardViewInputSchema.parse(c.set ?? {}));
    return r.removed ? `${r.place} lost its view ${r.removed}` : `${r.place} keeps its view ${c.view}`;
  }
  await requireLead(ctx.db, p, space, 'kinds');
  const doc = await documentBySlug(ctx.db, space.id, c.document);
  if (doc && !c.base) throw new HttpError(409, `change ${c.id}: ${space.slug}/${c.document} was made since ${proposal} proposed it as new; decline it, and propose a change to the kind that stands`);
  const r = await saveDocument(ctx, { orgId: p.orgId, workspaceId: space.id, documentId: doc?.id, slug: c.document, name: c.document, yaml: c.yaml, expectedVersionId: c.base ?? undefined, authorUserId: p.userId, writer: p, who: whoOf(p), surface: p.surface, message: `accepts ${proposal} (${c.id})` });
  if (r.status === 'conflict') throw new HttpError(409, `change ${c.id}: ${space.slug}/${c.document} changed since ${proposal} was written, in the same places (${r.conflicts}); decline it, and propose it again on the kind as it stands`);
  return `${space.slug}/${c.document} ${r.status === 'unchanged' ? 'already reads so' : `saved as version ${r.version.id}`}`;
}
