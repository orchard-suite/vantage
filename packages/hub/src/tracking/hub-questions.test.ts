/** Every question the hub writes itself says what led to it, what each answer starts, and what stays stuck with no answer, and offers choices wherever its answers can be listed (VAN-0014 points 2 to 4). */
import { describe, expect, test } from 'bun:test';
import { hubLines } from './hub-question-lines.ts';
import type { HubQuestion } from './question-shape.ts';
import { HEADER_MAX } from '@vantage/mcp';
import { LINE_MAX } from './ask-shape.ts';
import { QUESTION_MAX } from './state.ts';
import { foldStops } from './stop-words.ts';

/** Each question the hub writes, built as the hub builds it. */
const LINES: Readonly<Record<string, HubQuestion>> = hubLines('SW-12', 'Cache the prices');

/** Words a reader back from a month away would not know. */
const INSIDE = /\b(?:steward of its scope|Done when|mover|lane|claim|delegat\w*|orphan)\b/i;

describe("the hub's own questions", () => {
  test('an item that stopped many times names its last ending, never a card cut off in the middle of a list', () => {
    const closed = Array.from({ length: 28 }, (_, i) => ({ when: `Dec 14, ${i + 1}`, words: 'Its session closed before it finished.' }));
    expect(foldStops([...closed, { when: 'Dec 15, 9:00 AM', words: 'It failed: no key.' }])).toEqual(['28 times, Dec 14, 1 to Dec 14, 28: Its session closed before it finished.', 'Dec 15, 9:00 AM: It failed: no key.']);
  });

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
});
