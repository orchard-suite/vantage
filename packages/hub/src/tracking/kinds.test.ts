import { describe, expect, test } from 'bun:test';
import { BASE_KINDS, parseDocumentText } from '@vantage/model';
import { applyChanges, changesFrom, lifecycleKey } from './kind-changes.ts';
import { kindOf, shippedDef } from './kinds.ts';

const kind = (block: string) => kindOf(parseDocumentText(`title: Slices\nkind:\n${block}views: []\n`).document!)!;

describe('a kind built on a shipped base', () => {
  test('adds its own labels to the base labels, one it names again takes the base label place, and a horizon it names is dropped', () => {
    const k = kind(`  prefix: KS\n  name: Slices\n  base: roadmap-item\n  labels:\n    - { name: slice, type: number }\n    - { name: priority, type: choice, choices: [high, low] }\n    - { name: horizon, type: choice, choices: [now, later] }\n`);
    expect(k.labels.map((l) => l.name)).toEqual(['short', 'type', 'feature', 'domain', 'promised', 'start', 'end', 'shelf', 'due', 'slice', 'priority', 'size']);
    expect(k.labels.find((l) => l.name === 'priority')?.choices).toEqual(['high', 'low']);
  });

  test('with no labels of its own, it takes the base labels', () => {
    expect(kind(`  prefix: KS\n  name: Slices\n  base: roadmap-item\n`).labels.map((l) => l.name)).toEqual(['short', 'type', 'feature', 'domain', 'priority', 'promised', 'start', 'end', 'shelf', 'due', 'size']);
  });
});

describe('a kind built on another kind', () => {
  const team = kind(`  prefix: SW\n  name: Shop work\n  base: work-item\n  labels: [{ name: area, type: text }]\n  roles: { reviewer: [lead@example.com] }\n  parts: [SW]\n`);
  const on = (block: string) => kindOf(parseDocumentText(`title: Checkout\nkind:\n${block}views: []\n`).document!, team)!;

  test('adds to the kind as it adds to a shipped one, and ends its chain at the shipped kind', () => {
    const k = on(`  prefix: CW\n  name: Checkout work\n  base: SW\n  labels: [{ name: area, type: choice, choices: [till, web] }]\n  parts: [CW]\n`);
    expect(k.labels.map((l) => l.name)).toEqual(['type', 'feature', 'domain', 'due', 'size', 'priority', 'shelf', 'start', 'area']);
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

describe("what a kind changes from its base's lifecycle (VAN-3179 point 3)", () => {
  test('any lifecycle can be written as its changes from any other, and lays back the same', () => {
    for (const a of BASE_KINDS)
      for (const b of BASE_KINDS) {
        const base = { ...shippedDef(a), binding: false };
        const want = { ...shippedDef(b), binding: false };
        const changes = changesFrom(base, want);
        expect([a, b, lifecycleKey(changes ? applyChanges(b, changes, base) : base)]).toEqual([a, b, lifecycleKey(want)]);
      }
  });

  test('a move changes only what it names: naming who replaces who may make it, people and agents too, null takes a value off, and a gate it does not name stays', () => {
    const on = (moves: string) => kind(`  name: Shared work\n  base: work-item\n  changes: { moves: [${moves}] }\n`);
    const move = (k: ReturnType<typeof kind>, from: string, to: string) => k.moves.filter((m) => m.from === from && m.to === to);
    expect(move(on('{ from: review, to: done, who: [owner, people] }'), 'review', 'done')).toEqual([{ from: 'review', to: 'done', label: 'approve', who: ['owner'], people: true, approval: true, step: 'check' }]);
    expect(move(on('{ from: doing, to: review, needs: null }'), 'doing', 'review')).toEqual([{ from: 'doing', to: 'review', label: 'ask for review', who: ['holder'] }]);
    expect(() => on('{ from: open, to: shaping }')).toThrow('it does not draw shaping');
    expect(() => on('{ from: open, to: done, label: a }, { from: open, to: done, label: b }')).toThrow('there is more than one');
  });

  test('changes over a base whose proof only shows lay over the moves it draws, so the kind goes on showing and gives proof its moves back when moving is turned on (VAN-3170)', () => {
    const base = kind(`  name: Shared path\n  base: roadmap-item\n  proof: shows\n`);
    const on = (proof: string) => kindOf(parseDocumentText(`title: Team\nkind:\n  name: Team path\n  base: shop/shared-path\n${proof}  changes: { states: [{ id: building, text: Working }] }\nviews: []\n`).document!, base)!;
    const byProof = (moves: typeof base.moves) => moves.filter((m) => m.who?.includes('proof')).length;
    expect([on('').proof, byProof(on('').moves)]).toEqual(['shows', 0]);
    expect(byProof(base.drawn!)).toBeGreaterThan(0);
    expect(byProof(on('  proof: moves\n').moves)).toBe(byProof(base.drawn!));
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
      expect(built.labels.map((l) => l.name)).not.toContain('horizon');
      expect(built.states.some((s) => s.evidence?.length)).toBe(true);
    }
  });

  test('evidence no proof move reaches, an approval into a stage, and an entry of two kinds are refused', () => {
    expect(() => kindOf(parseDocumentText(flow('{ deployment: production }', '{ from: building, to: shipped, who: [author] }')).document!)).toThrow('no proof move enters it');
    expect(() => kindOf(parseDocumentText(flow('{ deployment: production }', '{ from: building, to: shipped, who: [proof], approval: true }')).document!)).toThrow('an approval enters it');
    expect(parseDocumentText(flow('{ deployment: production, branch: main }', '{ from: building, to: shipped, who: [proof] }')).document).toBeUndefined();
  });
});

describe('the hybrid base: each move names people, agents, proof, or a mix (VAN-3063)', () => {
  test('a kind on it keeps the base moves, the people-only moves, and the proof stages', () => {
    const k = kind(`  prefix: HW\n  name: Shop work\n  base: hybrid-work\n`);
    expect(k.drawnIn).toEqual({ view: 'lifecycle', shipped: 'hybrid-work' });
    const by = (from: string, to: string) => k.moves.filter((m) => m.from === from && m.to === to);
    expect(by('triage', 'ready')[0]).toMatchObject({ who: ['owner'], people: true });
    expect(by('shipping', 'testing')[0]?.who).toEqual(['proof']);
    expect(by('accepted', 'done').map((m) => m.who)).toEqual([['proof'], ['owner']]);
    expect(by('accepted', 'done')[1]?.people).toBe(true);
    expect(k.states.find((s) => s.id === 'testing')?.evidence).toEqual([{ deployment: 'test' }]);
  });

  test('a move a kind marks for agents only is laid out as such', () => {
    const k = kindOf(parseDocumentText(`title: Bots\nkind:\n  prefix: BW\n  name: Bot work\n  lifecycle: flow\nviews:\n  - id: flow\n    kind: lifecycle\n    title: Flow\n    states:\n      - { id: open, text: Open, class: not-started }\n      - { id: done, text: Done, class: done }\n    moves:\n      - { from: open, to: done, label: finish, who: [agents] }\n      - { from: done, to: open, label: reopen, who: [holder, agents, people] }\n`).document!)!;
    expect(k.moves[0]).toMatchObject({ who: ['author'], agents: true });
    expect(k.moves[1]?.who).toEqual(['holder']);
    expect(k.moves[1]?.agents).toBeUndefined();
    expect(k.moves[1]?.people).toBeUndefined();
  });
});
