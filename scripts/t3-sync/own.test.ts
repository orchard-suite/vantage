/** Sprout's own features name a record in place of upstream files, and report beside the rest (VAN-5042 point 20). */
import { describe, expect, test } from 'bun:test';
import { FEATURES } from './features.ts';
import { OWN, ownStatus, type OwnFeature } from './own.ts';

const LIST: readonly OwnFeature[] = [
  { id: 'own.send-card', name: 'Send card', record: 'ORC-0068', ours: ['a.tsx'] },
  { id: 'own.file-card', name: 'File card', record: 'VAN-5028', ours: [] },
  { id: 'own.starters', name: 'Starters', undecided: 'No record yet', ours: [] },
  { id: 'own.moved', name: 'Moved', record: 'VAN-5033', ours: ['b.ts', 'gone.ts'] },
];

describe("Sprout's own features", () => {
  test('built where a file it names is here, not built with a record and no file, waiting with neither, and a gone file is named', () => {
    const s = ownStatus(LIST, (p) => p !== 'gone.ts');
    expect(s.map((f) => [f.id, f.state, f.record ?? null, f.gone])).toEqual([
      ['own.send-card', 'have', 'ORC-0068', []],
      ['own.file-card', 'missing', 'VAN-5028', []],
      ['own.starters', 'undecided', null, []],
      ['own.moved', 'have', 'VAN-5033', ['gone.ts']],
    ]);
  });

  test('the list holds the office features, each with a record or a reason it waits, and no id an upstream feature has', () => {
    const ids = new Set(OWN.map((f) => f.id));
    for (const id of ['own.starters', 'own.sources', 'own.share-answer', 'own.file-card', 'own.send-card']) expect(ids.has(id)).toBe(true);
    expect(ids.size).toBe(OWN.length);
    for (const f of OWN) {
      expect(Boolean(f.record) !== Boolean(f.undecided)).toBe(true);
      expect(f.id).not.toContain('/');
    }
    expect(FEATURES.filter((f) => ids.has(f.id))).toEqual([]);
  });
});
