import { describe, expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { firstScreenPoint, objectsIn, verdictOfPoints } from '../packages/hub/src/desk/cold-judge.ts';
import { HUB_LINES } from '../packages/hub/src/tracking/hub-question-lines.ts';
import { scoreOf, within } from './cold-eval.ts';

// A step of the cold reader that never ends faults its case at a deadline, never holding the eval run open.
describe('the cold reader', () => {
  test('a step that ends in time answers as it did', async () => {
    expect(await within(1_000, 'reading the page', Promise.resolve('words'))).toBe('words');
  });

  test('a step that never ends fails at its deadline, naming the step', async () => {
    const never = new Promise<string>(() => undefined);
    await expect(within(20, 'reading the page', never)).rejects.toThrow('reading the page did not end within 0 s');
  });
});

// The verdict follows from the judge's points and the page's own lines, so an unchanged page is judged the same way each time.
describe('the cold reader verdict', () => {
  const page = ['Goals [Search, filter, or ask]', 'Goals', '0 goals for 2026', '[Whose goals Commerce] 2025 2026', '[All goals] (box: Add a filter)', 'No goal for 2026.', 'Today Inbox 1 Orchestrate [More]'].join('\n');

  test('a point fails only on words the page truly has, never on the bars every page shares', () => {
    expect(verdictOfPoints('page', page, [{ n: 4, met: false, words: ['words the page never had', 'Inbox 1'] }]).pass).toBe(true);
    expect(verdictOfPoints('page', page, [{ n: 4, met: false, words: ['Whose goals'] }])).toEqual({ pass: false, why: 'point 4: "Whose goals"' });
  });

  test('a second line of controls before the data fails the first screen, by count', () => {
    const before = [{ line: 'Goals', is: 'title' }, { line: '0 goals for 2026', is: 'facts' }, { line: '[Whose goals Commerce] 2025 2026', is: 'controls' }] as const;
    expect(firstScreenPoint(page, before).met).toBe(true);
    expect(firstScreenPoint(page, [...before, { line: '[All goals] (box: Add a filter)', is: 'controls' }])).toEqual({ n: 5, met: false, words: ['[All goals] (box: Add a filter)'] });
  });

  test('a judge that corrects itself is read by its last answer', () => {
    expect(objectsIn('{"points": [{"n": 1}]} Wait, I left one out: {"points": [{"n": 1}, {"n": "2 {"}]}').at(-1)).toEqual({ points: [{ n: 1 }, { n: '2 {' }] });
  });
});

describe("the cold reader's cases", () => {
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
