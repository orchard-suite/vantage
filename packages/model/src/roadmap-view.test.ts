import { describe, expect, test } from 'bun:test';
import { loadModelFromText } from './load.ts';

const kind = `title: Comet Roadmap
kind:
  prefix: CMT
  name: Comet slices
  base: roadmap-item
`;

describe('roadmap view (VAN-3036)', () => {
  test('a document that defines a kind and draws nothing gets a roadmap of its items, opening on its schedule', () => {
    const { model, diagnostics } = loadModelFromText(kind);
    expect(diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    expect(model?.views).toEqual([{ id: 'roadmap', title: 'Comet slices', kind: 'roadmap', of: '.', look: 'schedule', tags: [] }]);
  });

  test('a roadmap view names its kind, its look, and a milestone; the kind defaults to the document own', () => {
    const { model } = loadModelFromText(`${kind}views:\n  - { id: plan, title: Plan, kind: roadmap, look: path, toward: CMT-30 }\n`);
    expect(model?.views[0]).toMatchObject({ kind: 'roadmap', of: '.', look: 'path', toward: 'CMT-30' });
  });

  test('a view that still names lanes opens on the schedule, and says so (VAN-3166)', () => {
    const { model, diagnostics } = loadModelFromText(`${kind}views:\n  - { id: plan, title: Plan, kind: roadmap, look: lanes }\n`);
    expect(model?.views[0]).toMatchObject({ look: 'schedule' });
    expect(diagnostics.some((d) => d.code === 'roadmap-lanes')).toBe(true);
  });

  test('a roadmap with no kind to draw is refused', () => {
    const { diagnostics } = loadModelFromText('title: Plain\nviews:\n  - { id: plan, title: Plan, kind: roadmap }\n');
    expect(diagnostics.some((d) => d.code === 'roadmap-kind')).toBe(true);
  });

  test('a document with no kind and no views gets nothing', () => {
    const { model } = loadModelFromText('title: Plain\nnodes:\n  - { name: Web, type: web }\n');
    expect(model?.views).toEqual([]);
  });
});
