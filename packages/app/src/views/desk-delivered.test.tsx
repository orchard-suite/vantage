/** The Desk's Delivered part (VAN-5040): what jobs made, by day, folded, new until opened, each thing one tap away, and Undo that says first what it takes back. */
import { withDom } from '../testing/dom.ts';
import { afterEach, describe, expect, test } from 'bun:test';
import { act, fireEvent } from '@testing-library/react';
import type { DeliveryView } from '../../../hub/src/web/desk-model.ts';
import { drawIn } from '../testing/frame.tsx';
import { Delivered, dayOf } from './desk-delivered.tsx';
import { DeskSide } from './desk-side.tsx';
import type { DeskModel } from '../../../hub/src/web/desk-model.ts';

withDom();

const NOW = new Date();
// A delivery of this moment: one a minute old is yesterday's in the first minute of a day.
const AT = NOW.toISOString();

const delivery = (o: Partial<DeliveryView> = {}): DeliveryView => ({
  run: 'r1',
  template: 'goals',
  at: AT,
  state: 'done',
  words: '2 notes, a measure',
  things: [
    { kind: 'note', title: 'GOAL-1 (Ship faster)', href: '/w/me/work/GOAL-1' },
    { kind: 'note', title: 'GOAL-2 (Spend less)', href: '/w/me/work/GOAL-2' },
    { kind: 'measure', title: 'GOAL-2 (Spend less)', href: '/w/me/work/GOAL-2' },
  ],
  acts: [],
  fresh: true,
  space: null,
  ...o,
});

function wire(answer: unknown = {}): { readonly sent: { url: string; method: string }[] } {
  const sent: { url: string; method: string }[] = [];
  globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
    sent.push({ url, method: init.method ?? 'GET' });
    return new Response(JSON.stringify(answer), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  return { sent };
}

const real = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = real;
});
const settle = () => act(() => new Promise((r) => setTimeout(r, 0)));

describe('the Delivered part', () => {
  test('groups deliveries by the day they ran, each a fold that says what it holds, with each thing one tap away', () => {
    const yesterday = new Date(NOW.getTime() - 86_400_000).toISOString();
    const { container, getAllByRole } = drawIn(<Delivered list={[delivery(), delivery({ run: 'r0', at: yesterday, words: 'a page', things: [{ kind: 'page', title: 'Morning brief', href: '/w/me/morning-brief' }], fresh: false })]} />);
    expect([...container.querySelectorAll('.dv-day h3')].map((h) => h.textContent)).toEqual(['Today', 'Yesterday']);
    expect([...container.querySelectorAll('summary .dv-what')].map((s) => s.textContent)).toEqual(['goals made 2 notes, a measure', 'goals made a page']);
    expect(container.querySelectorAll('.pill.info').length).toBe(1);
    expect(getAllByRole('link', { name: 'GOAL-2 (Spend less)', hidden: true }).map((a) => a.getAttribute('href'))).toEqual(['/w/me/work/GOAL-2', '/w/me/work/GOAL-2']);
    expect(dayOf(AT, NOW)).toBe('Today');
  });

  test("a workspace job's delivery names its workspace (VAN-5040 point 8)", () => {
    const { container } = drawIn(<Delivered list={[delivery({ template: 'triage', space: 'Shop floor' })]} />);
    expect(container.querySelector('summary .dv-what')?.textContent).toBe('triage in Shop floor made 2 notes, a measure');
  });

  test('a long kind folds with one line that says how many', () => {
    const notes = Array.from({ length: 5 }, (_, i) => ({ kind: 'note' as const, title: `GOAL-${i} (Goal ${i})`, href: `/w/me/work/GOAL-${i}` }));
    const { container } = drawIn(<Delivered list={[delivery({ things: notes })]} />);
    expect(container.querySelector('.dv-things details summary')?.textContent).toBe('5 notes');
  });

  test('opening a new delivery says it was seen; the one the address names opens', async () => {
    const { sent } = wire();
    const { container } = drawIn(<Delivered list={[delivery(), delivery({ run: 'r2', fresh: false })]} open="r2" />);
    const folds = container.querySelectorAll('details.dv-run');
    expect([...folds].map((d) => (d as HTMLDetailsElement).open)).toEqual([false, true]);
    const first = folds[0] as HTMLDetailsElement;
    first.open = true;
    fireEvent(first, new Event('toggle'));
    await settle();
    expect(sent).toEqual([{ url: '/api/v1/desk/deliveries/r1/look', method: 'POST' }]);
  });

  test('Undo the run says first what it will take back, then undoes it; each act keeps its own Undo and Dismiss', async () => {
    const { sent } = wire({ lines: ['would undo 1 change run r1 made: GOAL-2@9 measured 40'], undoable: true });
    const { getByText, getByRole, container } = drawIn(<Delivered list={[delivery({ acts: [{ id: 'x1', title: 'Moved Salary notes into Ada', href: '/w/area/salary-notes', undo: true }] })]} open="r1" />);
    expect([...container.querySelectorAll('.dv-acts button')].map((b) => b.textContent)).toEqual(['Undo', 'Dismiss']);
    fireEvent.click(getByText('Undo what it did'));
    await settle();
    expect(sent[0]).toEqual({ url: '/api/v1/desk/deliveries/r1/undo', method: 'GET' });
    expect(container.querySelector('.dv-plan')?.textContent).toContain('would undo 1 change');
    fireEvent.click(getByRole('button', { name: 'Undo it' }));
    await settle();
    expect(sent[1]).toEqual({ url: '/api/v1/desk/deliveries/r1/undo', method: 'POST' });
  });

  test('a run with nothing to take back says so and offers no undo', async () => {
    wire({ lines: ['Nothing it did can be undone: what it wrote and made stays.'], undoable: false });
    const { getByText, container } = drawIn(<Delivered list={[delivery()]} open="r1" />);
    fireEvent.click(getByText('Undo what it did'));
    await settle();
    expect(container.querySelector('.dv-plan')?.textContent).toContain('Nothing it did can be undone');
    expect([...container.querySelectorAll('.dv-undo button')].map((b) => b.textContent)).toEqual(['Close']);
  });

  test("the part's tab counts what is new, and nothing asks the reader to accept a delivery", () => {
    const m: DeskModel = {
      desk: { rows: [], mentioned: [], counts: { all: 0, approve: 0, answer: 0, do: 0, decide: 0, start: 0, check: 0 }, more: 0 },
      tab: 'updates',
      view: 'inbox',
      upkeep: [],
      ahead: [],
      stage: { empty: true, gone: false },
      told: [],
      floor: { working: [], stopped: [] },
      shipped: [],
      timeline: [],
      delivered: [delivery(), delivery({ run: 'r2' }), delivery({ run: 'r3', fresh: false })],
      reader: 'u-1',
      snoozed: [],
    };
    const { container } = drawIn(<DeskSide m={m} part="delivered" onPart={() => undefined} />);
    const tab = [...container.querySelectorAll<HTMLElement>('.df-parts button')].find((b) => b.textContent?.startsWith('Delivered'))!;
    expect(tab.textContent).toContain('2');
    expect(container.textContent).not.toMatch(/accept|approve/i);
  });
});
