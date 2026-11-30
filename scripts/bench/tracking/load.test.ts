import { describe, expect, test } from 'bun:test';
import { parseDocumentText } from '@vantage/model';
import type { KindDefinition } from './copy.ts';
import { kindYaml, pathTo } from './load.ts';

const WORK: KindDefinition = {
  prefix: 'KA',
  name: 'Kind KA',
  base: 'work-item',
  states: [
    { id: 'open', text: 'Open', class: 'not-started' },
    { id: 'doing', text: 'Doing', class: 'in-progress' },
    { id: 'review', text: 'In review', class: 'in-progress' },
    { id: 'done', text: 'Done', class: 'done' },
  ],
  moves: [
    { from: 'open', to: 'doing', label: 'start', who: ['author'] },
    { from: 'doing', to: 'review', label: 'ask for review', who: ['holder'], needs: ['note'] },
    { from: 'review', to: 'done', label: 'approve', who: ['author', 'owner'], approval: true },
    { from: 'doing', to: 'done', label: 'finish', who: ['holder'] },
    { from: 'open', to: 'review', label: 'proof lands', who: ['proof'] },
  ],
};

describe('a copied item reaches its state by hand', () => {
  test('by the shortest path of moves a person may make, never an approval or a proof move', () => {
    expect(pathTo(WORK, 'done')!.map((m) => m.label)).toEqual(['start', 'finish']);
    expect(pathTo(WORK, 'review')!.map((m) => m.label)).toEqual(['start', 'ask for review']);
    expect(pathTo(WORK, 'open')).toEqual([]);
  });

  test('a kinds file the hub reads: the block, and the lifecycle as a view only when the kind keeps its own', () => {
    const own = parseDocumentText(kindYaml(WORK, true), 'KA.vantage.yaml').document!;
    expect(own.kind).toMatchObject({ prefix: 'KA', base: 'work-item', lifecycle: 'lifecycle' });
    expect(own.views.map((v) => v.id)).toEqual(['lifecycle']);
    expect(parseDocumentText(kindYaml(WORK, false), 'KA.vantage.yaml').document!.views).toEqual([]);
  });
});
