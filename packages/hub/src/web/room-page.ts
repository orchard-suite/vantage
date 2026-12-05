/**
 * A space's page when nothing else is asked for (VAN-5017), as data the
 * app draws: its Room (room.ts) under its head (space-head.ts), or, while
 * it holds nothing yet and copies no tracker, what it can hold.
 */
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
import { spaceEmpty } from './first-run.ts';
import { spaceName } from './library.ts';
import { roomGoals, roomModel, type RoomModel } from './room.ts';
import { spaceHead, type SpaceHead } from './space-head.ts';

/** A record the Room lists as decided lately. */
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
  /** Its newest documents, and how many it holds. */
  readonly docs: readonly RoomDoc[];
  readonly docsTotal: number;
  /** It holds a kind of work, so it has boards. */
  readonly hasWork: boolean;
  /** The reader's own names, so their row says You. */
  readonly me: readonly string[];
  /** Each space the reader may open, by slug, for where an agent works now. */
  readonly spaceNames: Readonly<Record<string, string>>;
}

/** A space that holds nothing yet: what it can hold, and who is in it. */
export interface EmptySpaceView {
  readonly head: SpaceHead;
  readonly members: readonly Pick<Member, 'kind' | 'name' | 'role'>[];
}

export type SpacePage = { readonly empty: false; readonly view: RoomView } | { readonly empty: true; readonly view: EmptySpaceView };

/** How many documents the Room lists. */
const DOCS_SHOWN = 6;

export async function spacePage(ctx: AppContext, p: Principal, ws: AccessibleWorkspace, workspaces: readonly AccessibleWorkspace[], me: readonly string[]): Promise<SpacePage> {
  const visiting = !workspaces.some((w) => w.id === ws.id);
  const [kinds, registries, scope, program, source, documents] = await Promise.all([kindsIn(ctx.db, p.orgId, [ws.id]), listRegistries(ctx, p, ws.slug), workspaceScope(ctx, p.orgId, ws.scope), workspaceScope(ctx, p.orgId, ws.program), mirrorView(ctx, ws), homeDocuments(ctx.dbRead, [ws], p)]);
  const head = spaceHead({ ws, userId: p.userId, visiting, source, ...(scope ? { scope } : {}), ...(program ? { program } : {}), workspaces });
  // A space that holds nothing yet, and copies no tracker, opens on what it can hold.
  if (!source.mirror && !source.sister && !source.mirrors.length && spaceEmpty(documents.length, kinds.length, registries.length)) {
    const members = ws.role === 'author' && ws.kind !== 'area' ? await workspaceMembers(ctx.db, ws) : [];
    return { empty: true, view: { head, members: members.map((m) => ({ kind: m.kind, name: m.name, role: m.role })) } };
  }
  const docs = documents.filter((d) => d.form !== 'kind');
  // Goals are not work (VAN-3085): the Room counts only work, and shows the year's goals on their own; a personal Room shows its owner's goals from every workspace (VAN-3108).
  const work = kinds.filter((k) => !isGoal(k.definition));
  const goals = work.length < kinds.length || ws.kind === 'personal' ? await roomGoals(ctx, p, ws.slug) : undefined;
  const room = await roomModel(ctx, p, ws, work, registries, me);
  return {
    empty: false,
    view: {
      head,
      room: { ...room, decided: room.decided.map((d) => ({ ref: d.ref, title: d.title, status: d.status, on: d.decidedOn ?? d.updatedOn, href: recordUrl(d.workspace, d.ref) })) },
      ...(goals ? { goals } : {}),
      docs: docs.slice(0, DOCS_SHOWN).map((d) => ({ slug: d.slug, name: d.name, form: d.form })),
      docsTotal: docs.length,
      hasWork: work.length > 0,
      me,
      spaceNames: Object.fromEntries(workspaces.map((w) => [w.slug, spaceName(w, p.userId)])),
    },
  };
}
