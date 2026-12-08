/** The item tool's own schema refuses a too-long text with its length, in the hub's words. */
import { describe, expect, test } from 'bun:test';
import { z } from 'zod';
import { RUN_TEXT_MAX, WRITTEN_TITLE_MAX } from '@vantage/model/too-long';
import { ITEM, LEASE } from './item-tool.ts';

const said = (n: number): string => 'w'.repeat(n);
const refusals = (shape: z.ZodRawShape, input: unknown): string[] => z.object(shape).safeParse(input).error?.issues.map((i) => i.message) ?? [];

describe('the item tool names the length it refuses', () => {
  test('a split piece and a new plan past the written title limit', () => {
    const split = refusals(ITEM.shape, { actions: [{ item: 'SW-1', split: { into: [{ title: 'Cache the list prices' }, { title: said(WRITTEN_TITLE_MAX + 7) }] } }] });
    expect(split).toEqual([`this title is ${WRITTEN_TITLE_MAX + 7} characters; a title is 1 to ${WRITTEN_TITLE_MAX} characters: one short line in plain words; the detail goes in the body (guide#writing-for-a-person)`]);
    const stamp = refusals(ITEM.laptopShape, { actions: [{ item: 'SW-1', stamp: { title: said(WRITTEN_TITLE_MAX + 1) } }] });
    expect(stamp[0]).toStartWith(`this title is ${WRITTEN_TITLE_MAX + 1} characters`);
  });

  test("a run's summary and handoff, a hand-out, a choice, and a lease note", () => {
    expect(refusals(ITEM.shape, { actions: [{ item: 'SW-1', finish: { summary: said(RUN_TEXT_MAX + 1), handoff: said(RUN_TEXT_MAX + 2) } }] })).toEqual([
      expect.stringMatching(new RegExp(`^this summary is ${RUN_TEXT_MAX + 1} characters; a run summary`)),
      expect.stringMatching(new RegExp(`^this handoff note is ${RUN_TEXT_MAX + 2} characters`)),
    ]);
    expect(refusals(ITEM.shape, { actions: [{ item: 'SW-1', claim: true, handout: { words: said(2001), name: said(81), query: said(2002) } }] })).toEqual([
      expect.stringMatching(/^this name is 81 characters/),
      expect.stringMatching(/^this hand-out is 2001 characters/),
      expect.stringMatching(/^this query is 2002 characters/),
    ]);
    expect(refusals(ITEM.shape, { actions: [{ item: 'SW-1', ask: '**Ship it?**', choices: [{ label: 'Yes', line: 'Ship today.' }, { label: said(121), line: said(201) }] }] })).toEqual([
      expect.stringMatching(/^this choice is 121 characters/),
      expect.stringMatching(/^this choice line is 201 characters/),
    ]);
    expect(refusals(ITEM.shape, { actions: [{ item: 'SW-1', note: 'Seen.', from: said(2001) }] })[0]).toStartWith('this link is 2001 characters');
    expect(refusals(LEASE.shape, { address: 'SW-1', note: said(4001) })[0]).toStartWith('this note is 4001 characters');
  });
});
