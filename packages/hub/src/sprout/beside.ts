/**
 * What an app beside Sprout's panel asks before it draws its button
 * (VAN-5030): whether its reader has Sprout, and whether their chief of
 * staff has news they have not read, for the dot on the button.
 */
import type { Principal } from '../auth/principal.ts';
import type { AppContext } from '../context.ts';
import { allowance } from '../revise/limits.ts';
import { chiefToday } from './chief.ts';
import { chiefNews } from './chief-news.ts';
import { hasSprout } from './rollout.ts';
import { chatsOn, sproutSettings } from './settings.ts';

export interface Beside {
  readonly may: boolean;
  readonly news: boolean;
}

const NO: Beside = { may: false, news: false };

export async function besideFor(ctx: AppContext, p: Principal): Promise<Beside> {
  const [settings, has, spent] = await Promise.all([sproutSettings(ctx.db, p.orgId), hasSprout(ctx.db, p.orgId, p.userId), allowance(ctx.db, ctx.config, p.orgId, p.userId)]);
  if (!chatsOn(settings) || !has.has || spent.blocked) return NO;
  const chief = await chiefToday(ctx, { orgId: p.orgId, userId: p.userId });
  const at = chief && (await chiefNews(ctx, p, chief.id)).at;
  return { may: true, news: at !== undefined && (!chief?.visited_at || Date.parse(at) > new Date(chief.visited_at).getTime()) };
}
