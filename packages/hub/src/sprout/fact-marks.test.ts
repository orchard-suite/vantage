import { describe, expect, test } from 'bun:test';
import type { EventBody } from './contract.ts';
import { addWords, endWords } from './hosted-marks.ts';
import type { MarkState } from './fact-marks.ts';

/** An answer that comes in pieces of `size`, through the row that holds what each leaves open. */
function through(answer: string, size: number): { text: string; marks: { after: string; says: string }[] } {
  const at: { marks: MarkState | null } = { marks: null };
  const out: EventBody[] = [];
  for (let i = 0; i < answer.length; i += size) {
    const bodies: EventBody[] = [];
    addWords(bodies, at, { turn: 't1', block: 0, delta: answer.slice(i, i + size) });
    // What the row holds goes through the database and back.
    at.marks = JSON.parse(JSON.stringify(at.marks)) as MarkState | null;
    out.push(...bodies);
  }
  endWords(out, at, { kind: 'turn.ended', turn: 't1' });
  let text = '';
  const marks: { after: string; says: string }[] = [];
  for (const e of out) {
    if (e.kind !== 'text') continue;
    for (const m of e.marks ?? []) marks.push({ after: (text + e.delta.slice(0, m.at)).slice(-6), says: m.says });
    text += e.delta;
  }
  return { text, marks };
}

describe('the marks of an answer', () => {
  const said = 'The cart is up. [^status: healthy] It ran 4 days[^uptime 4d].\n\n- `a[^not a mark]` and [a link](/x)\n\n```\nx[^nor this one]\n```\nA footnote[^1] and a stray ` tick.\n\nLast[^the last one] word [';
  const clean = 'The cart is up. It ran 4 days.\n\n- `a[^not a mark]` and [a link](/x)\n\n```\nx[^nor this one]\n```\nA footnote[^1] and a stray ` tick.\n\nLast word [';

  test('leave the words whole however the pieces break, and never touch code, a link, or a footnote', () => {
    for (const size of [1, 2, 3, 5, 7, 11, 1000]) {
      const { text, marks } = through(said, size);
      expect({ size, text }).toEqual({ size, text: clean });
      expect(marks.map((m) => m.says)).toEqual(['status: healthy', 'uptime 4d', 'the last one']);
      expect(marks.map((m) => m.after.trimEnd())).toEqual(['is up.', '4 days', '\n\nLast'.slice(-6)]);
    }
  });

  test('one that never closes is dropped, and prose that only opens like one is kept', () => {
    expect(through('Up now [^status: hea', 4)).toEqual({ text: 'Up now', marks: [] });
    expect(through(`See [^${'long words '.repeat(40)}`, 50).text).toBe(`See [^${'long words '.repeat(40)}`.trimEnd());
  });
});
