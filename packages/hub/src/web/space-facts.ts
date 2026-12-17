/**
 * What a space's widgets show (VAN-5017, VAN-5059 point 12): its health
 * and story, its work by class, its goals against their pace, what is
 * next, its orders, what was decided this week, the agents on it since
 * last night, and its newest docs. One read for a page, however many of
 * its widgets the page holds; room.ts and overview.ts make the parts.
 */
import { ordersView, type OrdersView } from './orders-model.ts';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { AccessibleWorkspace } from '../authz.ts';
import type { GoalsView } from '../tracking/goals-view.ts';
import type { DocumentForm } from '../documents/form-words.ts';
import type { KindRow } from '../tracking/kinds.ts';
import type { Registry } from '../decisions/types.ts';
import type { WorkspaceScope } from '../scopes/outline.ts';
import { kindsIn } from '../tracking/kinds.ts';
import { listRegistries, recordUrl } from '../decisions/read.ts';
import { workspaceScope } from '../scopes/outline.ts';
import { mirrorView, type MirrorView } from '../workspace-mirror.ts';
import { isGoal } from '../tracking/goal.ts';
import { homeDocuments, type HomeDocument } from './home-data.ts';
import { isWorkspaceOwner } from '../authz.ts';
import { programFacts } from '../program/facts.ts';
import { healthOf } from '../program/rollup.ts';
import { dayOf } from '../day.ts';
import { maybe } from '../db/db.ts';
import { draftStory, paceGoals, statusOf, type OverviewHealth } from './overview.ts';
import type { TodayGoals } from './today-model.ts';
import { roomGoals, roomModel, type RoomModel } from './room.ts';
import { spaceHolds } from '../dashboards/write.ts';

/** A record the space lists as decided this week. */
export interface RoomRecord {
  readonly ref: string;
  readonly title: string;
  readonly status: 'proposed' | 'accepted' | 'superseded' | 'deprecated' | 'declined';
  /** The day it was decided, or last changed. */
  readonly on: string;
  readonly href: string;
}

export interface RoomDoc {
  readonly slug: string;
  readonly name: string;
  readonly form: DocumentForm;
}

/** Which space a widget shows, and its page. */
export interface SpaceRef {
  readonly slug: string;
  readonly name: string;
  readonly href: string;
}

export interface SpaceFacts {
  readonly room: Omit<RoomModel, 'decided' | 'ruling'> & { readonly decided: readonly RoomRecord[]; readonly ruling: readonly RoomRecord[] };
  /** The year's goals, when the space keeps a goal kind or is a personal space (VAN-3085, VAN-3108). */
  readonly goals?: GoalsView;
  /** Those goals against the year's pace, the furthest behind first. */
  readonly pace?: TodayGoals;
  /** How it is going: the owner's word and story, or the hub's draft. */
  readonly health: OverviewHealth;
  /** Its newest documents, and how many it holds. */
  readonly docs: readonly RoomDoc[];
  readonly docsTotal: number;
  /** It holds a kind of work, so it has boards. */
  readonly hasWork: boolean;
  /** The orders that wait on its work or live in it (VAN-5049 point 17). */
  readonly orders: OrdersView;
}

/** What a space holds, read before its facts: its page's head and its first run need only these. */
export interface SpaceBasics {
  readonly kinds: readonly KindRow[];
  readonly registries: readonly Registry[];
  readonly scope?: WorkspaceScope;
  readonly program?: WorkspaceScope;
  readonly source: MirrorView;
  readonly documents: readonly HomeDocument[];
}

/** How many documents the space lists. */
export const DOCS_SHOWN = 6;

export async function spaceBasics(ctx: AppContext, p: Principal, ws: AccessibleWorkspace): Promise<SpaceBasics> {
  const [kinds, registries, scope, program, source, documents] = await Promise.all([kindsIn(ctx.db, p.orgId, [ws.id]), listRegistries(ctx, p, ws.slug), workspaceScope(ctx, p.orgId, ws.scope), workspaceScope(ctx, p.orgId, ws.program), mirrorView(ctx, ws), homeDocuments(ctx.dbRead, [ws], p)]);
  return { kinds, registries, ...(scope ? { scope } : {}), ...(program ? { program } : {}), source, documents };
}

export async function spaceFacts(ctx: AppContext, p: Principal, ws: AccessibleWorkspace, visiting: boolean, b: SpaceBasics): Promise<SpaceFacts> {
  const { kinds, registries, scope, program } = b;
  const docs = b.documents.filter((d) => d.form !== 'kind');
  // Goals are not work (VAN-3085): the space counts only work, and shows the year's goals on their own; a personal one shows its owner's goals from every workspace (VAN-3108).
  const work = kinds.filter((k) => !isGoal(k.definition));
  const goals = spaceHolds(ws, kinds).goals ? await roomGoals(ctx, p, ws.slug) : undefined;
  const [room, orders] = await Promise.all([roomModel(ctx, p, ws, work, registries), ordersView(ctx, p, { workspace: ws.id })]);
  const pace = goals ? paceGoals(goals, dayOf()) : undefined;
  const record = (d: RoomModel['decided'][number]): RoomRecord => ({ ref: d.ref, title: d.title, status: d.status, on: d.decidedOn ?? d.updatedOn, href: recordUrl(d.workspace, d.ref) });
  const decided = room.decided.map(record);
  const base = `/w/${encodeURIComponent(ws.slug)}`;
  // The owner's word wins; else the program the space serves grades it.
  const set = statusOf(ws.settings);
  const serves = program?.kind === 'program' ? program.id : scope?.kind === 'program' ? scope.id : undefined;
  const word = set?.word ?? (serves ? healthOf(await programFacts(ctx, p, serves)).grade : undefined);
  const newest = decided[0];
  const story = set?.story
    ? [{ text: set.story }]
    : draftStory({
        shipped: room.shipped,
        decided: room.decidedTotal,
        ...(newest ? { newest: { ref: newest.ref, title: newest.title, href: newest.href } } : {}),
        review: { n: room.review?.n ?? 0, href: `${base}?tab=work` },
        next: room.nextTotal,
        ordered: room.ordered,
        ...(pace?.rows.length ? { goals: { behind: pace.rows.filter((g) => g.behind).length, total: pace.rows.length, daysLeft: pace.daysLeft, href: `${base}/goals?year=${pace.year}` } } : {}),
      });
  const by = set ? await maybe<{ email: string | null }>(ctx.dbRead, 'select email from users where id = $1', [set.by]) : undefined;
  const health: OverviewHealth = { ...(word ? { word } : {}), story, ...(set ? { set: { by: by?.email ?? 'its owner', on: set.on, story: !!set.story } } : {}), edit: !visiting && isWorkspaceOwner(p, ws) };
  return {
    room: { ...room, decided, ruling: room.ruling.map(record) },
    ...(goals ? { goals } : {}),
    ...(pace ? { pace } : {}),
    health,
    docs: docs.slice(0, DOCS_SHOWN).map((d) => ({ slug: d.slug, name: d.name, form: d.form })),
    docsTotal: docs.length,
    hasWork: work.length > 0,
    orders,
  };
}
