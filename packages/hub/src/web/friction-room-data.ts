/**
 * Reads the Friction room for a reader (VAN-3196): the hub's score or one
 * team's, the finders, and what the hub did by itself, laid out as the
 * room's model. Numbers by person are read only for a reader who may see
 * numbers about people (VAN-3094).
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { readsEstate } from '../authz.ts';
import { can } from '../roles.ts';
import { hubDid } from '../friction/did.ts';
import { findersOf } from '../friction/finders.ts';
import { hubScoreOf, WINDOWS } from '../friction/hub.ts';
import { DEFAULT_WINDOW, frictionRoomModel, type FrictionRoomModel } from './friction-room.ts';
import { spaceSettingsHref } from './settings-model.ts';
import { pagePoints } from '../friction/point-text.ts';
import { correctionsOf } from '../sprout/corrections-read.ts';

/** Whether the reader may see numbers about a person: a Platform admin or an org reader (VAN-3094). */
export const readsPeople = (p: Principal): boolean => readsEstate(p);

export async function frictionRoomOf(ctx: AppContext, p: Principal, q: { readonly team?: string | undefined; readonly days?: string | undefined } = {}, now = new Date()): Promise<FrictionRoomModel> {
  const picked = Number(q.days);
  const window = (WINDOWS as readonly number[]).includes(picked) ? picked : DEFAULT_WINDOW;
  const score = await hubScoreOf(ctx.dbRead, p.orgId, { userId: p.userId, people: readsPeople(p) }, { team: q.team, window, now });
  const spaces = await ctx.dbRead.query<{ name: string; slug: string }>('select name, slug from workspaces where org_id = $1 and disabled_at is null and area_of is null', [p.orgId]);
  // A card names its space by name, or by its slug where it has no name to show; a name two spaces share links to neither.
  const slugs = new Map<string, string | null>();
  for (const s of spaces) slugs.set(s.name, slugs.has(s.name) ? null : s.slug);
  for (const s of spaces) if (!slugs.has(s.slug)) slugs.set(s.slug, s.slug);
  const stepsHref = (space: string): string | undefined => {
    const slug = slugs.get(space);
    return slug ? `${spaceSettingsHref(slug)}#sp-steps` : undefined;
  };
  const did = await hubDid(ctx.dbRead, p.orgId, new Date(now.getTime() - window * 86_400_000));
  return frictionRoomModel(score, await findersOf(ctx, p), did, { acts: can(p, 'friction', 'act'), stepsHref }, await pagePoints(ctx, p.orgId, score.days, !score.team), score.team ? null : await correctionsOf(ctx.dbRead, p.orgId, now));
}
