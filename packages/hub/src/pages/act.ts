/**
 * The acts on a page's keeping (VAN-3047). A person who may write a page
 * confirms it: they read it whole and it is right, so its clock starts
 * again, its evidence moves to the code as it stands, and the item its
 * staleness filed ends. The one who keeps it, or a lead of its space, says
 * who keeps it next, whether that person's agents may propose its changes,
 * and how long a confirmation holds. An agent confirms nothing and hands
 * nothing to agents: both are a person's word.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { isAgent } from '../auth/principal.ts';
import { audit, type Surface } from '../audit.ts';
import { workspaceRole } from '../authz.ts';
import { whoOf } from '../decisions/write.ts';
import { headVersion } from '../documents/repo.ts';
import type { DocumentRow } from '../documents/repo.ts';
import { badRequest, conflict, forbidden } from '../http.ts';
import { dismissByHub } from '../insights/insight.ts';
import { queueDetectors } from '../insights/queue.ts';
import { personPrincipal } from '../models/desk.ts';
import { readHistory } from '../sources/history.ts';
import { itemTransaction } from '../tracking/feed.ts';
import { membersOf, namedBy } from '../tracking/gate.ts';
import { kindById } from '../tracking/kinds.ts';
import { ownerOf } from '../tracking/owner.ts';
import { ownership } from '../tracking/ownership.ts';
import { append, HUB, stateById } from '../tracking/store.ts';
import { staleTies } from '@vantage/model';
import { patch } from '../text/change.ts';
import { keepOf, pageEvent, type KeepRow } from './kept.ts';
import { keeperOf, openPageItem, pageState, type PagePlace, type PageState } from './read.ts';
import { refreshPage } from './refresh.ts';

export interface PageAt extends PagePlace {
  readonly document: DocumentRow;
}

async function kept(ctx: AppContext, at: PageAt): Promise<KeepRow> {
  const k = await keepOf(ctx.db, at.document.id);
  if (!k) throw badRequest(`${at.workspace.slug}/${at.document.slug} holds no page, so nobody keeps one`);
  return k;
}

const state = async (ctx: AppContext, p: Principal, at: PageAt): Promise<PageState> => (await pageState(ctx, p, at))!;

/** A person says a page is right as it stands. `seen` is the version they read: a page that changed since is read again first. */
export async function confirmPage(ctx: AppContext, p: Principal, at: PageAt, o: { readonly surface: Surface; readonly seen?: string | undefined }): Promise<PageState> {
  const address = `${at.workspace.slug}/${at.document.slug}`;
  if (isAgent(p)) throw forbidden(`only a person confirms a page. Propose the change ${address} needs instead, and its owner accepts it in one act (guide#keeping-a-page)`);
  if (at.workspace.role !== 'author') throw forbidden(`only someone who may write ${address} confirms it`);
  const k = await kept(ctx, at);
  const head = await headVersion(ctx.db, at.document);
  if (o.seen !== undefined && head?.id !== o.seen) throw conflict('the page changed since you read it; read it again, then confirm it');
  // Its evidence moves to the code as it stands: a person just said the page is right about it.
  const history = k.repository && k.moved.length ? await readHistory(ctx, p.orgId, k.repository) : undefined;
  if (history) {
    const edits = staleTies(k.ties, history.commits).map((s) => ({ address, op: 'set' as const, path: `evidence.${s.tie.at ?? k.ties.indexOf(s.tie)}.commit`, value: history.head.slice(0, 12) }));
    const [r] = edits.length ? await patch(ctx, p, edits, { surface: o.surface, message: 'Confirmed: the page is right about the code as it stands' }) : [];
    if (r && r.status !== 'saved' && r.status !== 'unchanged') throw conflict(r.message);
  }
  const version = (await headVersion(ctx.db, at.document))?.id ?? null;
  await ctx.db.transaction(async (tx) => {
    await tx.query('update page_keep set confirmed_at = now(), confirmed_by = $2 where document_id = $1', [at.document.id, p.userId]);
    await pageEvent(tx, { orgId: p.orgId, documentId: at.document.id, type: 'confirmed', data: { reasons: k.reasons }, userId: p.userId, versionId: version });
    await audit(tx, ctx.log, { orgId: p.orgId, who: whoOf(p), what: 'page.confirm', surface: o.surface, target: `document:${at.document.id}`, details: { version, reasons: k.reasons.length } });
  });
  await refreshPage(ctx, p.orgId, at.document.id);
  const now = await state(ctx, p, at);
  if (now.fresh) {
    const item = await openPageItem(ctx.db, p.orgId, at.document.id);
    if (item) await dismissByHub(ctx, p.orgId, item.id, 'Someone read the page whole and confirmed it.', 'the page was confirmed');
    return { ...now, item: null };
  }
  return now;
}

export interface KeepChange {
  /** A person: me, or an email. */
  readonly owner?: string | undefined;
  readonly agents?: boolean | undefined;
  /** Days a confirmation holds; 0 for good. */
  readonly window?: number | undefined;
}

/** The longest window a page takes, in days: ten years. */
export const WINDOW_MAX = 3650;

/** Says who keeps a page, whether their agents may propose its changes, or how long a confirmation holds. */
export async function keepPageAs(ctx: AppContext, p: Principal, at: PageAt, change: KeepChange, surface: Surface): Promise<PageState> {
  const k = await kept(ctx, at);
  const address = `${at.workspace.slug}/${at.document.slug}`;
  const before = await state(ctx, p, at);
  if (!before.mayKeep) throw forbidden(`${address} is kept by ${before.keeper?.label ?? 'nobody'}: they, or a lead of ${at.workspace.slug}, say who keeps it and how`);
  if (change.window !== undefined && (!Number.isInteger(change.window) || change.window < 0 || change.window > WINDOW_MAX)) throw badRequest(`a window is a whole number of days, up to ${WINDOW_MAX}; 0 holds a confirmation for good`);
  if (change.agents === true && isAgent(p)) throw forbidden('a person hands a page to their agents, on the page itself; an agent does not');
  const events: { type: 'owner' | 'agents' | 'window'; data: Record<string, unknown> }[] = [];
  let owner = k.owner_id;
  let agents = k.agents;
  let days = k.window_days;
  if (change.owner !== undefined) {
    const next = await ownerOf(ctx.db, p, change.owner);
    if (next.kind !== 'user') throw badRequest('a page is kept by one person, never a team: name them by email, or me');
    const person = await personPrincipal(ctx.db, next.id);
    if (!person || (await workspaceRole(ctx.db, person, at.workspace.id)) !== 'author') throw badRequest(`${change.owner} may not write in ${at.workspace.slug}, so they could not keep ${address} right`);
    const now = await keeperOf(ctx.db, at.document.id);
    if (next.id !== now) {
      // A person's word that their agents may propose is their own: the next keeper gives it again.
      agents = false;
      events.push({ type: 'owner', data: { from: now, to: next.id } });
    }
    owner = next.id;
  }
  if (change.agents !== undefined && change.agents !== agents) {
    if (change.agents && (owner ?? (await keeperOf(ctx.db, at.document.id))) !== p.userId) throw forbidden(`only who keeps ${address} says that their own agents may propose its changes`);
    agents = change.agents;
    events.push({ type: 'agents', data: { on: agents } });
  }
  if (change.window !== undefined && change.window !== before.window) {
    days = change.window;
    events.push({ type: 'window', data: { from: before.window, to: days } });
  }
  if (!events.length) return before;
  await ctx.db.transaction(async (tx) => {
    await tx.query('update page_keep set owner_id = $2, agents = $3, window_days = $4 where document_id = $1', [at.document.id, owner, agents, days]);
    for (const e of events) await pageEvent(tx, { orgId: p.orgId, documentId: at.document.id, ...e, userId: p.userId, versionId: at.document.head_version_id });
    await audit(tx, ctx.log, { orgId: p.orgId, who: whoOf(p), what: 'page.keep', surface, target: `document:${at.document.id}`, details: Object.fromEntries(events.map((e) => [e.type, e.data])) });
  });
  await refreshPage(ctx, p.orgId, at.document.id);
  if (events.some((e) => e.type !== 'window')) await handItem(ctx, p.orgId, at.document.id);
  await queueDetectors(ctx, p.orgId);
  return state(ctx, p, at);
}

/** Gives the open item a page's staleness filed to who keeps the page now, and to their agents or back from them. */
async function handItem(ctx: AppContext, orgId: string, documentId: string): Promise<void> {
  const item = await openPageItem(ctx.db, orgId, documentId);
  const owner = item && (await keeperOf(ctx.db, documentId));
  if (!item || !owner) return;
  const agents = (await keepOf(ctx.db, documentId))?.agents === true;
  await itemTransaction(ctx.db, async (tx) => {
    let s = await stateById(tx, item.id, true);
    const kind = s && (await kindById(tx, s.kindId));
    if (!s || !kind) return;
    const members = await membersOf(tx, orgId, kind.definition);
    for (const e of ownership(s, { kind: 'user', id: owner }, undefined, agents ? { agentId: null, userId: null, by: owner } : s.delegate ? null : undefined).events)
      s = await append(tx, { orgId, itemId: s.id, before: s, data: e.data, actor: HUB, key: undefined, answer: `${s.key} follows who keeps its page`, named: (x) => namedBy(kind.definition, x, members) });
  });
}
