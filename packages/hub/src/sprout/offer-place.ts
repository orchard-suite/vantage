/**
 * The lists work from a chat may be kept in (ORC-0069 point 5): the work
 * list of the space the person is in, when it takes work an agent builds
 * and they may add to it, else their own tasks. Every other list they may
 * add such work to is theirs to pick.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { accessibleWorkspaces, type AccessibleWorkspace } from '../authz.ts';
import { maybe, type Db } from '../db/db.ts';
import { whoStarts } from '../starters.ts';
import { buildersAtWork, buildersStanding } from '../tracking/fuse.ts';
import { builderTakes } from '../tracking/go.ts';
import { rootOf, type KindRow } from '../tracking/kinds.ts';
import { listsFor, taskKindIn } from '../tracking/projects.ts';
import { kindsFor } from '../tracking/read.ts';
import { startsAt } from '../tracking/start-asks.ts';
import type { OfferPlace } from './offer-shape.ts';
import { spaceOf } from './space.ts';

/** The most lists a card offers. */
const PLACES_MAX = 60;

/** The person's own task list. A space made a moment ago is given its lists here, so their work never falls to another space's. */
export async function ownTasks(ctx: AppContext, p: Principal): Promise<KindRow | undefined> {
  const own = (await accessibleWorkspaces(ctx.db, p)).find((w) => w.kind === 'personal' && w.owner_user_id === p.userId);
  if (!own) return undefined;
  const list = async () => taskKindIn((await kindsFor(ctx, p)).filter((k) => k.workspace_id === own.id));
  const held = await list();
  if (held) return held;
  await listsFor(ctx, own.id);
  return list();
}

/** The space the person is in: the one their conversation belongs to, else the one of the page their last message came from. */
async function spaceNow(db: Db, conversationId: string): Promise<{ readonly id?: string; readonly slug?: string }> {
  const id = await spaceOf(db, conversationId);
  if (id) return { id };
  const r = await maybe<{ href: string | null }>(db, "select body->'page'->>'href' as href from sprout_events where conversation_id = $1 and body->>'kind' = 'sent' and body->'page' is not null order by seq desc limit 1", [conversationId]);
  const slug = /^\/w\/([^/?#]+)/.exec(r?.href ?? '')?.[1];
  return slug ? { slug: decodeURIComponent(slug) } : {};
}

/** Every list the work may be kept in, the one it takes with no pick first. */
export async function placesOf(ctx: AppContext, p: Principal, conversationId: string): Promise<OfferPlace[]> {
  const own = await ownTasks(ctx, p);
  const [spaces, kinds, now] = await Promise.all([accessibleWorkspaces(ctx.db, p), kindsFor(ctx, p), spaceNow(ctx.db, conversationId)]);
  const at = new Map(spaces.map((w) => [w.id, w]));
  const here = (w: AccessibleWorkspace): boolean => w.id === now.id || w.slug === now.slug;
  const lists = kinds
    .flatMap((k) => {
      const w = at.get(k.workspace_id);
      return w && w.role === 'author' && !(w.kind === 'personal' && w.owner_user_id !== p.userId) && builderTakes(rootOf(k.definition)) ? [{ k, w }] : [];
    })
    .sort((a, b) => a.w.name.localeCompare(b.w.name) || Number(rootOf(b.k.definition) === 'agentic-work') - Number(rootOf(a.k.definition) === 'agentic-work') || a.k.name.localeCompare(b.k.name));
  const inOrder = [...lists.filter((x) => here(x.w)), ...(own ? [{ k: own, w: at.get(own.workspace_id)! }] : []), ...lists.filter((x) => !here(x.w))].slice(0, PLACES_MAX);
  const [mine, atWork] = [await startsAt(ctx, p), buildersAtWork(ctx.db, p.orgId)];
  const yes = await whoStarts(ctx.db, [...new Set(inOrder.map((x) => x.w.id).filter((id) => !mine(id)))]);
  const scopes = [...new Set(inOrder.map((x) => x.w.scope ?? null))];
  const full = new Map(await Promise.all(scopes.map(async (s) => [s, await buildersStanding(ctx.db, p.orgId, s, atWork)] as const)));
  return inOrder.map(({ k, w }) => {
    const b = full.get(w.scope ?? null)!;
    const waits = !mine(w.id)
      ? `It waits for a yes from ${yes.get(w.id)?.who ?? 'an admin'}, who says what starts in ${w.name}.`
      : b.of !== undefined && b.at >= b.of
        ? `All ${b.of} agents that may work there at once are busy. It starts when one finishes.`
        : undefined;
    return { id: k.address, name: k === own ? 'Your own tasks' : `${w.name}, in ${k.name}`, ...(waits ? { waits } : {}) };
  });
}
