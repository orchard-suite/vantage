import { describe, expect, test } from 'bun:test';
import { isLiveView, loadModelFromText, pictureViews } from './index.ts';

describe('a goals view', () => {
  test('names a cut and a year, or leaves both to the hub', () => {
    const { model, diagnostics } = loadModelFromText('title: Goals\nviews:\n  - { id: ours, title: Our goals, kind: goals, cut: everyone, year: 2026 }\n  - { id: mine, title: My goals, kind: goals }\n');
    expect(diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    expect(model!.views.map((v) => (v.kind === 'goals' ? [v.id, v.cut, v.year] : []))).toEqual([['ours', 'everyone', 2026], ['mine', undefined, undefined]]);
    // A hub draws it from its items, as it does a roadmap; it is a picture, not prose.
    expect(model!.views.every((v) => isLiveView(v.kind))).toBe(true);
    expect(pictureViews(model!.views)).toHaveLength(2);
  });

  test('a year that is not four digits, or a field it does not have, is refused', () => {
    expect(loadModelFromText('title: Goals\nviews:\n  - { id: ours, title: Our goals, kind: goals, year: 26 }\n').model).toBeUndefined();
    expect(loadModelFromText('title: Goals\nviews:\n  - { id: ours, title: Our goals, kind: goals, of: shop/goals }\n').model).toBeUndefined();
  });
});
