import { describe, expect, test } from 'bun:test';
import { parseDocumentText } from '@vantage/model';
import { kindOf } from './kinds.ts';

const kind = (block: string) => kindOf(parseDocumentText(`title: Slices\nkind:\n${block}views: []\n`).document!)!;

describe('a kind built on a shipped base', () => {
  test('adds its own labels to the base labels, and one it names again takes the base label place', () => {
    const k = kind(`  prefix: KS\n  name: Slices\n  base: roadmap-item\n  labels:\n    - { name: slice, type: number }\n    - { name: horizon, type: choice, choices: [now, later] }\n`);
    expect(k.labels.map((l) => l.name)).toEqual(['short', 'priority', 'promised', 'start', 'end', 'due', 'slice', 'horizon']);
    expect(k.labels.find((l) => l.name === 'horizon')?.choices).toEqual(['now', 'later']);
  });

  test('with no labels of its own, it takes the base labels', () => {
    expect(kind(`  prefix: KS\n  name: Slices\n  base: roadmap-item\n`).labels.map((l) => l.name)).toEqual(['short', 'horizon', 'priority', 'promised', 'start', 'end', 'due']);
  });
});

describe('a kind built on another kind', () => {
  const team = kind(`  prefix: SW\n  name: Shop work\n  base: work-item\n  labels: [{ name: area, type: text }]\n  roles: { reviewer: [lead@example.com] }\n  parts: [SW]\n`);
  const on = (block: string) => kindOf(parseDocumentText(`title: Checkout\nkind:\n${block}views: []\n`).document!, team)!;

  test('adds to the kind as it adds to a shipped one, and ends its chain at the shipped kind', () => {
    const k = on(`  prefix: CW\n  name: Checkout work\n  base: SW\n  labels: [{ name: area, type: choice, choices: [till, web] }]\n  parts: [CW]\n`);
    expect(k.labels.map((l) => l.name)).toEqual(['due', 'size', 'priority', 'start', 'area']);
    expect(k.labels.find((l) => l.name === 'area')?.type).toBe('choice');
    expect(k.roles).toEqual({ reviewer: ['lead@example.com'] });
    expect(k.parts).toEqual(['SW', 'CW']);
    expect(k.root).toBe('work-item');
    expect(k.drawnIn).toEqual({ view: 'lifecycle', shipped: 'work-item' });
    expect(k.moves).toEqual(team.moves);
  });

  test('a base that is no kind the hub has is refused', () => {
    expect(() => kind(`  prefix: CW\n  name: Checkout work\n  base: SW\n`)).toThrow('builds on SW, which is neither a shipped kind');
  });
});

describe('a delivery path is data the save checks (VAN-3059)', () => {
  const flow = (evidence: string, into: string): string => `title: Shop roadmap
kind: { prefix: SHOP, name: Shop roadmap, lifecycle: flow }
views:
  - id: flow
    kind: lifecycle
    title: How shop work ships
    states:
      - { id: building, text: Building, class: in-progress }
      - { id: shipped, text: Shipped, class: done, evidence: [${evidence}] }
    moves:
      - ${into}
`;
  test('a stage reached by proof is a kind, and a kind may build on either shipped path and keep the roadmap as its root', () => {
    const def = kindOf(parseDocumentText(flow('{ deployment: production }', '{ from: building, to: shipped, who: [proof] }')).document!)!;
    expect(def.states.find((s) => s.id === 'shipped')?.evidence).toEqual([{ deployment: 'production' }]);
    for (const base of ['delivery-expedited', 'delivery-gated']) {
      const built = kindOf(parseDocumentText(`title: Built\nkind: { prefix: BLT, name: Built, base: ${base} }\nviews: []\n`).document!)!;
      expect(built.root).toBe('roadmap-item');
      expect(built.labels.map((l) => l.name)).toContain('horizon');
      expect(built.states.some((s) => s.evidence?.length)).toBe(true);
    }
  });

  test('evidence no proof move reaches, an approval into a stage, and an entry of two kinds are refused', () => {
    expect(() => kindOf(parseDocumentText(flow('{ deployment: production }', '{ from: building, to: shipped, who: [author] }')).document!)).toThrow('no proof move enters it');
    expect(() => kindOf(parseDocumentText(flow('{ deployment: production }', '{ from: building, to: shipped, who: [proof], approval: true }')).document!)).toThrow('an approval enters it');
    expect(parseDocumentText(flow('{ deployment: production, branch: main }', '{ from: building, to: shipped, who: [proof] }')).document).toBeUndefined();
  });
});
