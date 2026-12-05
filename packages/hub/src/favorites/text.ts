/**
 * Favorites as text at the address `favorites` (VAN-5012, VAN-5002): the
 * organization's pins and whether a person may hide one, then the
 * caller's own favorites in order and the pins they hid. Its outline is
 * the Favorites list as the sidebar draws it.
 */
import { parse, stringify } from 'yaml';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Surface } from '../audit.ts';
import { memberWorkspaces } from '../authz.ts';
import { sha256 } from '../crypto.ts';
import { badRequest } from '../http.ts';
import { FavoritesSettingSchema, OwnFavoritesSchema, type FavoriteState } from './model.ts';
import { favoriteList } from './list.ts';
import { favoriteState } from './repo.ts';
import { writeFavorites, type FavoritesWrite } from './write.ts';

export const FAVORITES = 'favorites';

const TextSchema = z
  .object({ organization: FavoritesSettingSchema.default({ pinned: [], hideable: false }) })
  .extend(OwnFavoritesSchema.shape)
  .strict();

export function favoritesText(s: FavoriteState): string {
  return stringify({ organization: s.setting, mine: s.own.mine, hidden: s.own.hidden }, { lineWidth: 0 });
}

export async function favoritesThing(ctx: AppContext, p: Principal): Promise<{ address: string; version: string; text: string }> {
  const text = favoritesText(await favoriteState(ctx.db, p.orgId, p.userId));
  return { address: FAVORITES, version: (await sha256(text)).slice(0, 16), text };
}

/** The Favorites list as the sidebar draws it, one line each. */
export async function favoritesOutline(ctx: AppContext, p: Principal): Promise<string[]> {
  const state = await favoriteState(ctx.db, p.orgId, p.userId);
  const spaces = await memberWorkspaces(ctx.db, p);
  const names = new Map(spaces.map((w) => [w.slug, w.name]));
  const list = favoriteList(state, new Set(names.keys()));
  const lines = list.map((f, i) => `${i}  ${f.slug}  ${names.get(f.slug) ?? ''}${f.pinned ? `  pinned for everyone${f.removable ? ', you may hide it' : ''}` : ''}`);
  return [`${FAVORITES}  your Favorites, above Spaces in the sidebar; vantage_read ${FAVORITES} for the text`, ...(lines.length ? lines : ['none yet: add a workspace slug to mine']), `organization pins ${state.setting.pinned.length}, hideable ${state.setting.hideable}`];
}

export async function writeFavoritesText(ctx: AppContext, p: Principal, text: string, surface: Surface): Promise<FavoritesWrite & { version: string }> {
  let raw: unknown;
  try {
    raw = parse(text) ?? {};
  } catch (err) {
    throw badRequest(`favorites are not YAML: ${(err as Error).message}`);
  }
  const r = TextSchema.safeParse(raw);
  if (!r.success) throw badRequest(`favorites do not read: ${r.error.issues.map((i) => `${i.path.join('.') || 'text'}: ${i.message}`).join('; ')}`);
  const w = await writeFavorites(ctx, p, { organization: r.data.organization, mine: r.data.mine, hidden: r.data.hidden }, surface);
  return { ...w, version: (await sha256(favoritesText(w.state))).slice(0, 16) };
}
