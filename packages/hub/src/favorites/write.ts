/**
 * The one change to favorites (VAN-5012), for the sidebar, the admin
 * console, the API, and the text address alike. The organization's pins
 * are an admin's; a person's own favorites and the pins they hid are
 * theirs alone, and only a person has them.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { audit, type Surface } from '../audit.ts';
import { memberWorkspaces } from '../authz.ts';
import { whoOf } from '../decisions/write.ts';
import { badRequest, forbidden } from '../http.ts';
import { favoriteState, setFavoritesSetting, setOwnFavorites } from './repo.ts';
import type { FavoriteState, FavoritesSetting } from './model.ts';
import { can } from '../roles.ts';

export interface FavoritesChange {
  readonly organization?: FavoritesSetting;
  readonly mine?: readonly string[];
  readonly hidden?: readonly string[];
}

export interface FavoritesWrite {
  readonly status: 'saved' | 'unchanged';
  readonly message: string;
  readonly state: FavoriteState;
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** Whether the caller is a person, the only one who keeps favorites: not a connector, a module, or an automation token. */
export function keepsFavorites(p: Principal): boolean {
  return !p.connector && !p.module && p.token?.kind !== 'automation';
}

async function pinnable(ctx: AppContext, orgId: string, slugs: readonly string[]): Promise<void> {
  if (!slugs.length) return;
  const rows = await ctx.db.query<{ slug: string }>('select slug from workspaces where org_id = $1 and slug = any($2::text[]) and disabled_at is null', [orgId, [...slugs]]);
  const found = new Set(rows.map((r) => r.slug));
  const missing = slugs.filter((s) => !found.has(s));
  if (missing.length) throw badRequest(`pinned: no workspace ${missing.join(', ')} in the organization`);
}

export async function writeFavorites(ctx: AppContext, p: Principal, change: FavoritesChange, surface: Surface): Promise<FavoritesWrite> {
  const now = await favoriteState(ctx.db, p.orgId, p.userId);
  const said: string[] = [];
  const setting = change.organization ?? now.setting;
  const orgChanged = !same(setting, now.setting);
  if (orgChanged) {
    if (!can(p, 'hub', 'act')) throw forbidden('only whoever acts in Hub settings changes the favorites the organization pins');
    await pinnable(ctx, p.orgId, setting.pinned.map((x) => x.workspace));
    said.push(`organization pins ${setting.pinned.length ? setting.pinned.map((x) => `${x.workspace} at ${x.at}`).join(', ') : 'nothing'}, hideable ${setting.hideable}`);
  }
  const mine = [...new Set(change.mine ?? now.own.mine)];
  // A change that leaves hidden out keeps only the hides the setting still allows.
  const hidden = [...new Set(change.hidden ?? (setting.hideable ? now.own.hidden.filter((s) => setting.pinned.some((x) => x.workspace === s)) : []))];
  const keptHidden = change.hidden === undefined ? hidden : now.own.hidden;
  const ownChanged = !same(mine, now.own.mine) || !same(hidden, keptHidden);
  let ids: { mine: string[]; hidden: string[] } | undefined;
  if (ownChanged) {
    if (!keepsFavorites(p)) throw forbidden('only a person keeps favorites; an automation token, a connector, or a module has none');
    const open = new Map((await memberWorkspaces(ctx.db, p)).map((w) => [w.slug, w.id]));
    const shut = [...mine, ...hidden].filter((s) => !open.has(s));
    if (shut.length) throw badRequest(`no workspace ${shut.join(', ')} that you may open`);
    if (hidden.length) {
      if (!setting.hideable) throw forbidden('the organization does not let a person hide a pinned workspace');
      const pins = new Set(setting.pinned.map((x) => x.workspace));
      const stray = hidden.filter((s) => !pins.has(s));
      if (stray.length) throw badRequest(`hidden: ${stray.join(', ')} is not pinned; only a pinned workspace is hidden, and your own are taken out of mine`);
    }
    ids = { mine: mine.map((s) => open.get(s)!), hidden: hidden.map((s) => open.get(s)!) };
    said.push(`yours ${mine.length ? mine.join(', ') : 'none'}${hidden.length ? `, hiding ${hidden.join(', ')}` : ''}`);
  }
  const state: FavoriteState = { setting, own: { mine, hidden } };
  if (!said.length) return { status: 'unchanged', message: 'unchanged: favorites are as they were', state };
  if (orgChanged) {
    await setFavoritesSetting(ctx.db, p.orgId, setting);
    await audit(ctx.db, ctx.log, { orgId: p.orgId, who: whoOf(p), what: 'favorites.organization', surface, target: `org:${p.orgId}`, details: { pinned: setting.pinned, hideable: setting.hideable } });
  }
  if (ids) await setOwnFavorites(ctx.db, p.userId, ids.mine, ids.hidden);
  ctx.log.info('favorites.saved', { userId: p.userId, organization: orgChanged, mine: mine.length, hidden: hidden.length });
  return { status: 'saved', message: `saved favorites: ${said.join('; ')}`, state };
}
