import { describe, expect, test } from 'bun:test';
import { TABS_SHOWN, tabsShown } from './view-tabs.ts';

const views = Array.from({ length: 7 }, (_, i) => ({ id: `v${i + 1}` }));

describe('the view tabs', () => {
  test('name the first views, and the current one even when it sits further down', () => {
    expect(tabsShown(views, 'v2').map((v) => v.id)).toEqual(['v1', 'v2', 'v3', 'v4']);
    expect(tabsShown(views, 'v6').map((v) => v.id)).toEqual(['v1', 'v2', 'v3', 'v6']);
    expect(tabsShown(views, undefined)).toHaveLength(TABS_SHOWN);
    expect(tabsShown(views.slice(0, 2), 'v2').map((v) => v.id)).toEqual(['v1', 'v2']);
  });
});
