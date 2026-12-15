import { describe, expect, test } from 'bun:test';
import type { Shape } from '../../scenario/shape.ts';
import { crewOf, nextStep, stagesOf, type BenchState } from './stages.ts';

const shape: Shape = { counted: 'made up', people: 80, spaces: [{ items: 1000, events: 900_000, documents: 10 }, { items: 200, events: 200_000, documents: 4 }], records: 40, comments: 20, links: 10, textBytes: 100, noteShare: 0.3 };

describe('stages', () => {
  test('the 10M goal fills whole replicas to reach ten million events, in size order among the multiples', () => {
    expect(stagesOf(shape, ['100x', '10x', '5m', '1x'])).toEqual([
      { name: '1x', replicas: 0 },
      { name: '5m', replicas: 4 },
      { name: '10x', replicas: 9 },
      { name: '100x', replicas: 99 },
    ]);
    expect(stagesOf(shape, ['10x', '10m']).map((s) => s.name)).toEqual(['10x-10m']);
  });

  test('the crew is twenty people with the share of the hub they own', () => {
    const crew = crewOf(shape);
    expect(crew.people).toBe(20);
    expect(crew.spaces[0]).toEqual({ items: 250, events: 225_000, documents: 3 });
  });

  test('a fill that stopped part way refuses the next step, so no stage is measured between two sizes', () => {
    const state: BenchState = { shape, stage: '1x', replicas: 0, measured: ['1x'], pending: '10x' };
    expect(() => nextStep(state, stagesOf(shape, ['1x', '10x']))).toThrow(/reset it to its last saved point/);
  });
});
