import { expect, test } from 'bun:test';
import { loadModelFromText } from './load.ts';

const kind = `title: Comet Roadmap
kind:
  prefix: CMT
  name: Comet slices
  base: roadmap-item
`;

test('a kind with no picture gets a roadmap on its schedule, an old lanes view opens there too, and a roadmap with no kind is refused (VAN-3036, VAN-3166)', () => {
  // a document that defines a kind and draws nothing gets a roadmap of its items, opening on its schedule
  {
    const { model, diagnostics } = loadModelFromText(kind);
    expect(diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    expect(model?.views).toEqual([{ id: 'roadmap', title: 'Comet slices', kind: 'roadmap', of: '.', look: 'schedule', tags: [] }]);
  }
  // a view that still names lanes opens on the schedule, and says so (VAN-3166)
  {
    const { model, diagnostics } = loadModelFromText(`${kind}views:\n  - { id: plan, title: Plan, kind: roadmap, look: lanes }\n`);
    expect(model?.views[0]).toMatchObject({ look: 'schedule' });
    expect(diagnostics.some((d) => d.code === 'roadmap-lanes')).toBe(true);
  }
  // a roadmap with no kind to draw is refused
  {
    const { diagnostics } = loadModelFromText('title: Plain\nviews:\n  - { id: plan, title: Plan, kind: roadmap }\n');
    expect(diagnostics.some((d) => d.code === 'roadmap-kind')).toBe(true);
  }
});

