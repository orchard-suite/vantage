/** The daily cold reader reads each card an agent wrote and sends its verdict back (VAN-0014 point 5). */
import { describe, expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { HUB_LINES } from '../packages/hub/src/tracking/hub-question-lines.ts';
import { readCards } from './cold-cards.ts';
import { scoreOf } from './cold-eval.ts';

describe("the day's cards", () => {
  test('each card is judged and its verdict sent back; one the machinery broke is left for the next run', async () => {
    const sent: { path: string; body: unknown }[] = [];
    const cards = [
      { item: 'SW-1', card: 'q1', text: 'a clear card' },
      { item: 'SW-2', card: 'q2', text: 'an empty box' },
      { item: 'SW-3', card: 'q3', text: 'boom' },
    ];
    const done = await readCards({
      rest: async (method, path, body) => {
        if (method === 'GET') return Response.json({ cards });
        sent.push({ path, body });
        return new Response(null, { status: 204 });
      },
      judge: async (text) => {
        if (text === 'boom') throw new Error('the judge gave no verdict');
        return text.includes('empty') ? { pass: false, why: 'the box says nothing' } : { pass: true, why: 'PASS' };
      },
      log: () => undefined,
    });
    expect(done).toEqual({ read: 2, failed: 1, faults: 1 });
    expect(sent).toEqual([
      { path: '/cards/SW-1/read', body: { card: 'q1', pass: true, why: 'PASS' } },
      { path: '/cards/SW-2/read', body: { card: 'q2', pass: false, why: 'the box says nothing' } },
    ]);
  });

  test('a case scores by the verdict it expects: the old card must fail', () => {
    expect(scoreOf({}, true)).toBe(1);
    expect(scoreOf({}, false)).toBe(0);
    expect(scoreOf({ expect: 'fail' }, false)).toBe(1);
    expect(scoreOf({ expect: 'fail' }, true)).toBe(0);
  });

  test("each question the hub writes itself has a cold reader's case, and the old card is the one that must fail", () => {
    const dir = join(import.meta.dir, 'cold', 'cases');
    const index = readFileSync(join(dir, 'index.ts'), 'utf8');
    for (const line of HUB_LINES) {
      expect(existsSync(join(dir, `hub-asks-${line}.ts`))).toBe(true);
      expect(index).toContain(`'hub-asks-${line}'`);
    }
    for (const page of ['item-page-with-a-question', 'inbox-page', 'today-page']) expect(index).toContain(`'${page}'`);
    expect(readFileSync(join(dir, 'old-who-owns-card.ts'), 'utf8')).toContain("expect: 'fail'");
  });
});
