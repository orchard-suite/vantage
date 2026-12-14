/** Every question the hub writes itself says what led to it, what each answer starts, and what stays stuck with no answer, and offers choices wherever its answers can be listed (VAN-0014 points 2 to 4). */
import { describe, expect, test } from 'bun:test';
import { RUN_ASK } from '../catalog/runs.ts';
import { orphanQuestion, ownerQuestion, personLineQuestion, stoppedQuestion } from './hub-questions.ts';
import type { HubQuestion } from './question-shape.ts';
import { HEADER_MAX, LINE_MAX } from './questions.ts';
import { RECORD_ASK } from './record-waits.ts';
import { QUESTION_MAX } from './state.ts';
import { waitQuestion } from './waited.ts';

const ADA = { owner: { kind: 'user' as const, id: 'u-ada' }, name: 'Ada Lovelace' };
const BOB = { owner: { kind: 'user' as const, id: 'u-bob' }, name: 'Bob Stone' };

/** Each question the hub writes, built as the hub builds it. A new one is added here with its builder. */
const LINES: Readonly<Record<string, HubQuestion>> = {
  owner: ownerQuestion('SW-12', [ADA, BOB], 'They were the last person to change it.'),
  orphan: orphanQuestion('SW-12'),
  'person line': personLineQuestion('SW-12', 'Is the new price list signed off?'),
  'stopped goal': stoppedQuestion('SW-40 (Ship the cache)', 'SW-12 (Cache the prices)', 2),
  'run ended badly': waitQuestion(RUN_ASK, '**The run failed.**', 'The plan was refused.', ' [Its run](https://catalog.example/runs/1).'),
  'record not accepted': waitQuestion(RECORD_ASK, '**SHOP-2001 was declined.**', undefined, ''),
};

/** Words a reader back from a month away would not know. */
const INSIDE = /\b(?:steward of its scope|Done when|mover|lane|claim|delegat\w*|orphan)\b/i;

describe("the hub's own questions", () => {
  for (const [name, q] of Object.entries(LINES)) {
    test(`${name}: says what led here, what each answer starts, and what no answer leaves stuck`, () => {
      const s = q.shape;
      expect(q.text.length).toBeGreaterThan(0);
      expect(q.text.length).toBeLessThanOrEqual(QUESTION_MAX);
      expect(s.header.length).toBeLessThanOrEqual(HEADER_MAX);
      for (const line of [s.why, s.before, s.silent]) {
        expect(line.trim().length).toBeGreaterThan(20);
        expect(line.length).toBeLessThanOrEqual(LINE_MAX);
        expect(line).toEndWith('.');
      }
      expect(s.silent).toStartWith('With no answer, ');
      // Choices are the norm; words only for a fact nobody but the person holds.
      expect(!!s.choices !== !!s.words).toBe(true);
      for (const c of s.choices ?? []) {
        expect(c.line.length).toBeGreaterThan(0);
        expect(c.then.trim().length).toBeGreaterThan(20);
        expect(c.then.length).toBeLessThanOrEqual(LINE_MAX);
      }
      if (s.choices) expect(s.choices.length).toBeGreaterThanOrEqual(2);
      const all = [q.text, s.header, s.why, s.before, s.silent, ...(s.choices ?? []).flatMap((c) => [c.label, c.line, c.then, c.because ?? ''])].join('\n');
      expect(all).not.toMatch(/[–—]/);
      expect(all).not.toMatch(INSIDE);
    });
  }

  test('the owner question offers each person as a choice that names them owner, the pick first with its reason', () => {
    const { shape } = LINES['owner']!;
    expect(shape.choices!.map((c) => [c.label, c.owner?.id, c.pick ?? false])).toEqual([['Ada Lovelace', 'u-ada', true], ['Bob Stone', 'u-bob', false]]);
    expect(shape.choices![0]!.because).toBe('They were the last person to change it.');
    expect(shape.words).toBeUndefined();
  });
});
