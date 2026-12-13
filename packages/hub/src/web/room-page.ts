/**
 * A space's page when nothing else is asked for (VAN-5017), as data the
 * app draws: its Overview (room.ts, overview.ts) under its head
 * (space-head.ts), or, while it holds nothing yet and copies no tracker,
 * what it can hold.
 */
import { ordersView, type OrdersView } from './orders-model.ts';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { AccessibleWorkspace } from '../authz.ts';
import type { GoalsView } from '../tracking/goals-view.ts';
import type { DocumentForm } from '../documents/form-words.ts';
import type { Member } from './workspace-data.ts';
import { kindsIn } from '../tracking/kinds.ts';
import { listRegistries } from '../decisions/read.ts';
import { recordUrl } from '../decisions/read.ts';
import { workspaceScope } from '../scopes/outline.ts';
import { mirrorView } from '../workspace-mirror.ts';
import { isGoal } from '../tracking/goal.ts';
import { homeDocuments } from './home-data.ts';
import { workspaceMembers } from './workspace-data.ts';
import { isWorkspaceOwner } from '../authz.ts';
import { programFacts } from '../program/facts.ts';
import { healthOf } from '../program/rollup.ts';
import { dayOf } from '../day.ts';
import { maybe } from '../db/db.ts';
import { draftStory, paceGoals, statusOf, type OverviewHealth } from './overview.ts';
import type { TodayModel } from './today-model.ts';
import { spaceEmpty } from './first-run.ts';
import { roomGoals, roomModel, type RoomModel } from './room.ts';
import { spaceHead, type SpaceHead } from './space-head.ts';

/** A record the Overview lists as decided this week. */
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

export interface RoomView {
  readonly head: SpaceHead;
  readonly room: Omit<RoomModel, 'decided'> & { readonly decided: readonly RoomRecord[] };
  /** The year's goals, when the space keeps a goal kind or is a personal space (VAN-3085, VAN-3108). */
  readonly goals?: GoalsView;
  /** Those goals against the year's pace, the furthest behind first. */
  readonly pace?: TodayModel['goals'];
  /** How it is going: the owner's word and story, or the hub's draft. */
  readonly health: OverviewHealth;
  /** Its newest documents, and how many it holds. */
  readonly docs: readonly RoomDoc[];
  readonly docsTotal: number;
  /** It holds a kind of work, so it has boards. */
  readonly hasWork: boolean;
  /** The orders that wait on its work or live in it, when there are any (VAN-5049 point 17). */
  readonly orders?: OrdersView;
}

/** A space that holds nothing yet: what it can hold, and who is in it. */
export interface EmptySpaceView {
  readonly head: SpaceHead;
  readonly members: readonly Pick<Member, 'kind' | 'name' | 'role' | 'who'>[];
}

export type SpacePage = { readonly empty: false; readonly view: RoomView } | { readonly empty: true; readonly view: EmptySpaceView };

/** How many documents the Overview lists. */
const DOCS_SHOWN = 6;

export async function spacePage(ctx: AppContext, p: Principal, ws: AccessibleWorkspace, workspaces: readonly AccessibleWorkspace[]): Promise<SpacePage> {
  const visiting = !workspaces.some((w) => w.id === ws.id);
  const [kinds, registries, scope, program, source, documents] = await Promise.all([kindsIn(ctx.db, p.orgId, [ws.id]), listRegistries(ctx, p, ws.slug), workspaceScope(ctx, p.orgId, ws.scope), workspaceScope(ctx, p.orgId, ws.program), mirrorView(ctx, ws), homeDocuments(ctx.dbRead, [ws], p)]);
  const head = spaceHead({ ws, userId: p.userId, visiting, source, ...(scope ? { scope } : {}), ...(program ? { program } : {}), workspaces });
  // A space that holds nothing yet, and copies no tracker, opens on what it can hold.
  if (!source.mirror && !source.sister && !source.mirrors.length && spaceEmpty(documents.length, kinds.length, registries.length)) {
    const members = ws.role === 'author' && ws.kind !== 'area' ? await workspaceMembers(ctx.db, ws) : [];
    return { empty: true, view: { head, members: members.map((m) => ({ kind: m.kind, name: m.name, role: m.role, ...(m.who ? { who: m.who } : {}) })) } };
  }
  const docs = documents.filter((d) => d.form !== 'kind');
  // Goals are not work (VAN-3085): the Overview counts only work, and shows the year's goals on their own; a personal one shows its owner's goals from every workspace (VAN-3108).
  const work = kinds.filter((k) => !isGoal(k.definition));
  const goals = work.length < kinds.length || ws.kind === 'personal' ? await roomGoals(ctx, p, ws.slug) : undefined;
  const [room, orders] = await Promise.all([roomModel(ctx, p, ws, work, registries), ordersView(ctx, p, { workspace: ws.id })]);
  const day = dayOf();
  const pace = goals ? paceGoals(goals, day) : undefined;
  const decided = room.decided.map((d) => ({ ref: d.ref, title: d.title, status: d.status, on: d.decidedOn ?? d.updatedOn, href: recordUrl(d.workspace, d.ref) }));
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
    empty: false,
    view: {
      head,
      room: { ...room, decided },
      ...(goals ? { goals } : {}),
      ...(pace ? { pace } : {}),
      health,
      docs: docs.slice(0, DOCS_SHOWN).map((d) => ({ slug: d.slug, name: d.name, form: d.form })),
      docsTotal: docs.length,
      hasWork: work.length > 0,
      ...(orders.rows.length ? { orders } : {}),
    },
  };
}
