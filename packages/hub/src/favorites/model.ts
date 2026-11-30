/**
 * Favorite workspaces (VAN-5012): the organization's pins, a person's own
 * favorites and the pins they hid, and the one merge that turns them into
 * the sidebar's Favorites list. Everything here is pure; the rows and the
 * setting are read in repo.ts.
 */
import { z } from 'zod';

/** A workspace, by its slug. */
export const WorkspaceSlug = z.string().trim().min(1).max(200);


export const PinSchema = z
  .object({
    workspace: WorkspaceSlug.describe('The slug of the pinned workspace'),
    at: z.number().int().min(0).max(1000).default(0).describe("Its position among the person's own favorites, 0 for first"),
  })
  .strict();

export const FavoritesSettingSchema = z
  .object({
    pinned: z.array(PinSchema).max(50).default([]).describe('The workspaces pinned for everyone, each at its position'),
    hideable: z.boolean().default(false).describe('Whether a person may hide a pinned workspace from their own Favorites'),
  })
  .strict()
  .superRefine((s, c) => {
    const twice = s.pinned.map((x) => x.workspace).find((w, i, all) => all.indexOf(w) !== i);
    if (twice) c.addIssue({ code: 'custom', path: ['pinned'], message: `${twice} is pinned twice; pin a workspace once` });
  });

export type FavoritesSetting = z.output<typeof FavoritesSettingSchema>;
export type Pin = z.output<typeof PinSchema>;

export const OwnFavoritesSchema = z
  .object({
    mine: z.array(WorkspaceSlug).max(100).default([]).describe('Your own favorite workspaces, in order'),
    hidden: z.array(WorkspaceSlug).max(50).default([]).describe('Pinned workspaces you hid, when the organization lets you'),
  })
  .strict();

export type OwnFavorites = z.output<typeof OwnFavoritesSchema>;

/** What the sidebar needs to draw Favorites: the organization's setting and the person's own. */
export interface FavoriteState {
  readonly setting: FavoritesSetting;
  readonly own: OwnFavorites;
}

/** One row of the Favorites list. */
export interface Favorite {
  readonly slug: string;
  /** The organization pins it: it shows for everyone and a person cannot remove it. */
  readonly pinned: boolean;
  /** The person may take it out of their Favorites: their own, or a pin they may hide. */
  readonly removable: boolean;
}

export const EMPTY_FAVORITES: FavoriteState = { setting: { pinned: [], hideable: false }, own: { mine: [], hidden: [] } };

/**
 * The Favorites list: the person's own in their order, then each pin, lowest
 * position first, put at its position or at the end when the list is
 * shorter. A workspace both pinned and the person's own shows once, where
 * its pin puts it. Only workspaces in `open` (those the person may open)
 * count, so a pin's position is among what the person sees.
 */
export function favoriteList(state: FavoriteState, open: ReadonlySet<string>): Favorite[] {
  const { setting, own } = state;
  const hidden = new Set(setting.hideable ? own.hidden : []);
  const pins = setting.pinned.filter((x) => open.has(x.workspace) && !hidden.has(x.workspace));
  const pinned = new Set(pins.map((x) => x.workspace));
  const list: Favorite[] = [...new Set(own.mine)].filter((s) => open.has(s) && !pinned.has(s)).map((slug) => ({ slug, pinned: false, removable: true }));
  const ordered = pins.map((x, i) => ({ ...x, i })).sort((a, b) => a.at - b.at || a.i - b.i);
  for (const x of ordered) list.splice(Math.min(x.at, list.length), 0, { slug: x.workspace, pinned: true, removable: setting.hideable });
  return list;
}
