import { describe, expect, test } from 'bun:test';
import { FavoritesSettingSchema, type FavoriteState } from './model.ts';
import { favoriteList } from './list.ts';

const open = new Set(['acme', 'shop', 'web', 'data', 'ops']);
const state = (pinned: { workspace: string; at: number }[], mine: string[], hideable = false, hidden: string[] = []): FavoriteState => ({ setting: { pinned, hideable }, own: { mine, hidden } });
const slugs = (s: FavoriteState, o: ReadonlySet<string> = open): string[] => favoriteList(s, o).map((f) => f.slug);

describe('the Favorites list', () => {
  test("a person's own favorites keep their order", () => {
    expect(slugs(state([], ['web', 'shop']))).toEqual(['web', 'shop']);
  });

  test('a pin sits at its position among them, first at 0, and at the end when the list is shorter', () => {
    expect(slugs(state([{ workspace: 'acme', at: 0 }], ['web', 'shop']))).toEqual(['acme', 'web', 'shop']);
    expect(slugs(state([{ workspace: 'acme', at: 1 }], ['web', 'shop']))).toEqual(['web', 'acme', 'shop']);
    expect(slugs(state([{ workspace: 'acme', at: 9 }], ['web']))).toEqual(['web', 'acme']);
    expect(slugs(state([{ workspace: 'ops', at: 2 }, { workspace: 'acme', at: 0 }], ['web', 'shop']))).toEqual(['acme', 'web', 'ops', 'shop']);
  });

  test('a workspace both pinned and the person\'s own shows once, where its pin puts it, and cannot be removed', () => {
    const list = favoriteList(state([{ workspace: 'acme', at: 0 }], ['web', 'acme']), open);
    expect(list).toEqual([
      { slug: 'acme', pinned: true, removable: false },
      { slug: 'web', pinned: false, removable: true },
    ]);
  });

  test('only workspaces the person may open count, so a pin they cannot open is not there', () => {
    expect(slugs(state([{ workspace: 'secret', at: 0 }], ['web', 'gone']))).toEqual(['web']);
  });

  test('a person hides a pin only when the organization lets them', () => {
    expect(slugs(state([{ workspace: 'acme', at: 0 }], ['web'], false, ['acme']))).toEqual(['acme', 'web']);
    expect(slugs(state([{ workspace: 'acme', at: 0 }], ['web'], true, ['acme']))).toEqual(['web']);
    expect(favoriteList(state([{ workspace: 'acme', at: 0 }], [], true), open)[0]).toEqual({ slug: 'acme', pinned: true, removable: true });
  });

  test('the setting refuses a workspace pinned twice, and hides nothing by default', () => {
    expect(FavoritesSettingSchema.safeParse({ pinned: [{ workspace: 'acme' }, { workspace: 'acme', at: 2 }] }).success).toBe(false);
    expect(FavoritesSettingSchema.parse({})).toEqual({ pinned: [], hideable: false });
  });
});
