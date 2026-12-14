import { describe, expect, test } from 'bun:test';
import { ended, runStand, STAND_WORD } from './run-state.ts';
import { runEnd } from './meter.ts';
import { jobRun } from '../widgets/read.ts';
import type { DeskRun } from '../desk/acts.ts';

describe('a run state', () => {
  test('every ended word reads ended, never at work', () => {
    for (const w of ['stalled', 'cancelled', 'withdrawn', 'declined', 'landed', 'released', 'answered', 'filed', 'quarantined', 'refused']) expect(ended(runStand(w))).toBe(true);
  });

  test('a run the runtime holds reads waiting, and an unknown word reads at work', () => {
    expect(STAND_WORD[runStand('queued')].word).toBe('Waiting');
    expect(STAND_WORD[runStand('sent')].word).toBe('Waiting');
    expect(runStand('building')).toBe('working');
  });

  test('a withdrawn run ends neither done nor failed', () => {
    expect(runEnd('declined')).toBe('withdrawn');
    expect(runEnd('stalled')).toBe('failed');
    expect(runEnd('queued')).toBeUndefined();
  });

  test("Today reads a held job run as waiting, with why, and opens the run's page", () => {
    const j: DeskRun = { run: 'job-ins_1-a', template: 'nightly-digest', at: new Date('2026-12-10T08:00:00Z'), state: 'queued', made: [], moved: 0, report: null, open: null, moves: [], undone: 0, space: null, why: 'nightly-digest spent its budget for this window', runtime: null };
    const r = jobRun(j);
    expect(r.state).toBe('waiting');
    expect(r.text).toBe('waits: nightly-digest spent its budget for this window');
    expect(r.href).toBe('/runs/job-ins_1-a');
  });
});
