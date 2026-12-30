/** A dashboard's text form (VAN-5058): a name and widgets, each a kind the catalog has at a size it offers, pointing at one thing exactly when its kind does. */
import { describe, expect, test } from 'bun:test';
import { checkWidget, dashboardText, parseDashboardText, sameWidget, slugOf } from './model.ts';

describe('a dashboard as text', () => {
  test('reads back the same widgets in the same order', () => {
    const d = parseDashboardText('name: Launch\nwidgets:\n  - kind: asks\n    size: l\n  - kind: item\n    ref: shop-12\n  - kind: orrery\n    size: l\n    ref: 42\n');
    expect(d).toEqual({ name: 'Launch', widgets: [{ kind: 'asks', size: 'l' }, { kind: 'item', size: 's', ref: 'SHOP-12' }, { kind: 'orrery', size: 'l', ref: '42' }] });
    expect(parseDashboardText(dashboardText(d))).toEqual(d);
    expect(parseDashboardText('name: Empty\n').widgets).toEqual([]);
    // A panel's own time range is kept through its text, so saving the page again never drops it.
    const spend = parseDashboardText('name: Spend\nrange: 30d\nwidgets:\n  - kind: panel\n    range: 1y\n    source: { list: { blueprints: [cost] } }\n    view: { show: bars }\n');
    expect(spend.widgets[0]!.panel!.range).toBe('1y');
    expect(parseDashboardText(dashboardText(spend))).toEqual(spend);
    expect(() => checkWidget({ kind: 'asks', range: '1y' })).toThrow(/only a panel/);
  });

  test('refuses a kind it does not know, a size it does not offer, and a ref where none belongs or is missing', () => {
    expect(() => checkWidget({ kind: 'weather' })).toThrow(/a kind no widget has/);
    expect(() => checkWidget({ kind: 'sprout', size: 'l' })).toThrow(/comes in m, not l/);
    expect(() => checkWidget({ kind: 'program' })).toThrow(/scope id/);
    expect(() => checkWidget({ kind: 'goals', ref: 'x' })).toThrow(/takes no ref/);
    expect(() => parseDashboardText('widgets: []\n')).toThrow(/name/);
    expect(() => parseDashboardText('name: [')).toThrow(/YAML/);
    // Headings read nothing, so a full dashboard may still have them.
    const full = (reads: number): string => `name: Full\nwidgets:\n${'  - { kind: section, title: Part }\n'.repeat(8)}${'  - { kind: asks }\n'.repeat(reads)}`;
    expect(parseDashboardText(full(40)).widgets).toHaveLength(48);
    expect(() => parseDashboardText(full(41))).toThrow(/at most 40 widgets beside its section headings/);
  });

  test('a slug from a name, and the same widget by kind and what it points at', () => {
    expect(slugOf('Launch week: Q1!')).toBe('launch-week-q1');
    expect(slugOf('!!!')).toBe('dashboard');
    expect(sameWidget({ kind: 'item', size: 'm', ref: 'SW-1' }, { kind: 'item', size: 'm', ref: 'SW-1' })).toBe(true);
    expect(sameWidget({ kind: 'item', size: 'm', ref: 'SW-1' }, { kind: 'item', size: 'm', ref: 'SW-2' })).toBe(false);
  });
});
