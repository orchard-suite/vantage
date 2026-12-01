/**
 * Where favorites are kept (VAN-5012): the organization's pins in its
 * settings under `favorites`, and a person's own in workspace_favorites,
 * one row per favorite (with its position) and per pin they hid.
 */
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { FavoritesSettingSchema, type FavoriteState, type FavoritesSetting, type OwnFavorites } from './model.ts';

const KEY = 'favorites';

/** The organization's setting; one that never chose pins nothing and lets nobody hide a pin. */
export async function favoritesSetting(db: Db, orgId: string): Promise<FavoritesSetting> {
  const row = await maybe<{ settings: Record<string, unknown> }>(db, 'select settings from orgs where id = $1', [orgId]);
  const parsed = FavoritesSettingSchema.safeParse(row?.settings[KEY] ?? {});
  return parsed.success ? parsed.data : FavoritesSettingSchema.parse({});
}

export async function setFavoritesSetting(db: Db, orgId: string, setting: FavoritesSetting): Promise<void> {
  await db.query('update orgs set settings = jsonb_set(settings, $2, $3::jsonb) where id = $1', [orgId, `{${KEY}}`, JSON.stringify(setting)]);
}

/** A person's own favorites in their order and the pins they hid, by slug; a workspace that is gone or disabled drops out. */
export async function ownFavorites(db: Db, userId: string): Promise<OwnFavorites> {
  const rows = await db.query<{ slug: string; kind: 'favorite' | 'hidden' }>(
    `select w.slug, f.kind from workspace_favorites f join workspaces w on w.id = f.workspace_id
      where f.user_id = $1 and w.disabled_at is null order by f.position, w.slug`,
    [userId],
  );
  return { mine: rows.filter((r) => r.kind === 'favorite').map((r) => r.slug), hidden: rows.filter((r) => r.kind === 'hidden').map((r) => r.slug) };
}

/** Replaces a person's own favorites and hidden pins, given as workspace ids in order. */
export async function setOwnFavorites(db: Db, userId: string, mine: readonly string[], hidden: readonly string[]): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.query('delete from workspace_favorites where user_id = $1', [userId]);
    for (const [i, id] of mine.entries()) await tx.query("insert into workspace_favorites (user_id, workspace_id, kind, position) values ($1, $2, 'favorite', $3)", [userId, id, i]);
    for (const [i, id] of hidden.entries()) await tx.query("insert into workspace_favorites (user_id, workspace_id, kind, position) values ($1, $2, 'hidden', $3)", [userId, id, i]);
  });
}

/** Everything the sidebar needs for one person, in two small reads. */
export async function favoriteState(db: Db, orgId: string, userId: string): Promise<FavoriteState> {
  const [setting, own] = await Promise.all([favoritesSetting(db, orgId), ownFavorites(db, userId)]);
  return { setting, own };
}
