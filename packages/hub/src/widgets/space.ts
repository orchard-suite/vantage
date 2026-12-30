/**
 * A space's widgets (VAN-5059 point 12): the parts of its Overview, each
 * a slice of one read of the space's facts (`web/space-facts.ts`), so a
 * page that holds them all reads the space once. A widget names its space
 * by slug, or with none shows the space whose dashboard holds it. A space
 * the reader may not open says so in place, and the dashboard still draws.
 */
import type { AccessibleWorkspace } from '../authz.ts';
import { memberWorkspaces, requireWorkspace } from '../authz.ts';
import { HttpError } from '../http.ts';
import { spaceName } from '../web/library.ts';
import { spaceBasics, spaceFacts, type SpaceBasics, type SpaceFacts, type SpaceRef } from '../web/space-facts.ts';
import { isUnread, type Unread, type WidgetData } from '../web/today-model.ts';
import type { SpaceKind, WidgetSize } from './kinds.ts';
import type { WidgetEnv } from './read.ts';

export interface SpaceRead {
  readonly space: SpaceRef;
  readonly facts: SpaceFacts;
}

const keyOf = (slug: string): string => `space:${slug}`;

export const spaceRef = (ws: Pick<AccessibleWorkspace, 'slug' | 'kind' | 'owner_user_id' | 'name'>, userId: string): SpaceRef => ({ slug: ws.slug, name: spaceName(ws, userId), href: `/w/${encodeURIComponent(ws.slug)}` });

/** Hands a space page's widgets what the page already read, so they read it again only for the facts a widget on it needs. */
export function seedSpace(env: WidgetEnv, ws: AccessibleWorkspace, b: SpaceBasics, members: readonly AccessibleWorkspace[]): void {
  void env.once(`ws:${ws.slug}`, () => Promise.resolve(ws));
  void env.once(`basics:${ws.slug}`, () => Promise.resolve(b));
  void env.once('member-spaces', () => Promise.resolve(members));
}

/** The space a widget shows, read once for the page. */
export function spaceRead(env: WidgetEnv, ref: string): Promise<SpaceRead | Unread> {
  const slug = ref || env.here;
  if (!slug) return Promise.resolve({ missing: 'It names no space to show.' });
  return env.once(keyOf(slug), async (): Promise<SpaceRead | Unread> => {
    let ws: AccessibleWorkspace;
    try {
      ws = await env.once(`ws:${slug}`, () => requireWorkspace(env.ctx.db, env.p, slug, 'viewer'));
    } catch (err) {
      if (err instanceof HttpError && (err.status === 403 || err.status === 404)) return { missing: `The space ${slug} is gone, or you may not open it.` };
      throw err;
    }
    const [members, b] = await Promise.all([env.once('member-spaces', () => memberWorkspaces(env.ctx.db, env.p)), env.once(`basics:${slug}`, () => spaceBasics(env.ctx, env.p, ws))]);
    const visiting = !members.some((w) => w.id === ws.id);
    return { space: spaceRef(ws, env.p.userId), facts: await spaceFacts(env.ctx, env.p, ws, visiting, b) };
  });
}

type Read<K extends SpaceKind> = (env: WidgetEnv, size: WidgetSize, ref: string) => Promise<WidgetData[K]>;

/** A kind's read: its slice of the space's facts. */
function part<K extends SpaceKind>(slice: (r: SpaceRead) => Exclude<WidgetData[K], Unread>): Read<K> {
  return async (env, _size, ref) => {
    const r = await spaceRead(env, ref);
    return isUnread(r) ? r : slice(r);
  };
}

export const SPACE_READS: { readonly [K in SpaceKind]: Read<K> } = {
  'space-health': part(({ space, facts }) => ({ space, health: facts.health, ...(facts.sprints ? { sprints: facts.sprints } : {}) })),
  'space-moves': part(({ space, facts }) => ({ space, moves: facts.moves })),
  'space-pulse': part(({ space, facts }) => ({ space, pulse: facts.pulse })),
  'space-under': part(({ space, facts }) => ({ space, ...(facts.under ? { under: facts.under } : {}) })),
  'space-work': part(({ space, facts: { room } }) => ({ space, room: { counts: room.counts, total: room.total, moving: room.moving, ...(room.review ? { review: room.review } : {}) } })),
  'space-goals': part(({ space, facts }) => ({ space, ...(facts.pace ? { pace: facts.pace } : {}) })),
  'space-decided': part(({ space, facts: { room } }) => ({ space, room: { decided: room.decided, decidedTotal: room.decidedTotal, accepted: room.accepted, proposed: room.proposed, ruling: room.ruling, latest: room.latest } })),
  'space-incoming': part(({ space, facts: { room } }) => ({ space, room: { incoming: room.incoming, incomingTotal: room.incomingTotal } })),
  'space-lead': part(({ space, facts: { room } }) => ({ space, room: room.lead ? { lead: room.lead } : {} })),
  'space-next': part(({ space, facts: { room, hasWork, lineup, sprintLineup, capacity, elsewhere } }) => ({ space, hasWork, ...(lineup ? { lineup } : {}), ...(sprintLineup ? { sprintLineup } : {}), ...(capacity ? { capacity } : {}), ...(elsewhere ? { elsewhere } : {}), room: { next: room.next, nextTotal: room.nextTotal, ordered: room.ordered, ...(room.review ? { review: room.review } : {}) } })),
  'space-agents': part(({ space, facts: { room, hasWork } }) => ({ space, hasWork, room: { agents: room.agents } })),
  'space-orders': part(({ space, facts }) => ({ space, started: facts.started })),
  'space-start': part(({ space, facts }) => ({ space, start: facts.moves.start })),
  'space-docs': part(({ space, facts }) => ({ space, docs: facts.docs, docsTotal: facts.docsTotal, library: facts.library })),
};
