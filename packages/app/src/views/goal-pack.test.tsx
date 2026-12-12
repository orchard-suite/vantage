import { withDom } from '../testing/dom.ts';
import { afterEach, describe, expect, test } from 'bun:test';
import { act, fireEvent } from '@testing-library/react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { drawIn } from '../testing/frame.tsx';
import { GoalPackView } from './goal-pack.tsx';

withDom();

type Pack = ViewOf<'goal-pack'>;

const pack = (o: Partial<Pack> = {}): Pack => ({
  kind: 'goal-pack',
  name: 'Ada',
  title: 'My Mid-year review 2027',
  checkpoint: 'mid-year',
  round: '2027',
  due: '2027-06-30',
  system: 'the review system',
  weekly: false,
  readOnly: false,
  goalsHref: '/w/ada/goals?year=2027',
  ask: { key: 'ADA-9', url: '/w/ada/work/ADA-9', done: false, to: 'done' },
  own: [
    { id: 'overall', name: 'Overall percent', how: 'computed', text: '65%' },
    { id: 'story', name: 'Narrative', how: 'open', ask: 'The year so far, in a paragraph.', keptOn: 'ADA-9' },
  ],
  goals: [
    { key: 'DEPT-1', url: '/w/team/work/DEPT-1', title: 'Ship faster', where: 'team', weight: 60, fields: [{ id: 'status', name: 'Status', how: 'computed', text: 'Completed' }, { id: 'comment', name: 'Comment', how: 'drafted', text: 'Weekly became daily.', max: 30, keptOn: 'DEPT-1' }] },
    { key: 'ADA-2', url: '/w/ada/work/ADA-2', title: 'Mentor two people', where: 'ada', fields: [{ id: 'status', name: 'Status', how: 'computed' }], stale: 'its number was never measured' },
  ],
  sent: 0,
  closed: 0,
  quiet: 0,
  rounds: [{ name: 'Mid-year review', href: '/w/ada/goals/pack/mid-year?round=2027', current: true }, { name: 'Weekly check-in', href: '/w/ada/goals/pack/check-in', current: false }],
  ...o,
});

const texts = (root: ParentNode, sel: string): string[] => [...root.querySelectorAll(sel)].map((e) => e.textContent ?? '');

const real = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = real;
});

/** Every write the page sends, answered as done. */
function wire(): { url: string; body: unknown }[] {
  const sent: { url: string; body: unknown }[] = [];
  globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
    sent.push({ url, body: JSON.parse(String(init.body)) });
    return new Response(JSON.stringify({ status: 'done', line: 'kept' }), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  return sent;
}

describe("a person's pack for a round of a checkpoint (VAN-3161)", () => {
  test("lists each goal with its fields, then the person's own, each with a copy button, and marks a stale number", () => {
    const c = drawIn(<GoalPackView view={pack()} />).container;
    expect(c.querySelector('h1')?.textContent).toBe('My Mid-year review 2027');
    expect(texts(c, '.gp-goal-head h2')).toEqual(['Ship faster', 'Mentor two people', 'For the whole review']);
    expect(texts(c, '.gp-name')).toEqual(['Status', 'Comment', 'Status', 'Overall percent', 'Narrative']);
    // A field with words has a button that copies them; one with none has none.
    expect([...c.querySelectorAll('.gp-acts button[title^="Copy"]')].map((b) => b.getAttribute('title'))).toEqual(['Copy Status', 'Copy Comment', 'Copy Overall percent']);
    expect(texts(c, '.gp-how')).toEqual(['From the record', 'A draft from the record', 'From the record', 'From the record', 'Not written yet']);
    expect(c.querySelector('.gp-goal .gl-warn')?.textContent).toBe('Look first: its number was never measured. Measure it');
    expect(c.querySelector('.gp-round')?.textContent).toContain('Due 2027-06-30. Copy each field into the review system, then mark it sent.');
    expect(c.querySelector('.ws-meta a[aria-current="page"]')?.textContent).toBe('Mid-year review');
  });

  test('the person changes a drafted field in place, within what the review system takes, and marks the round sent', async () => {
    const sent = wire();
    const c = drawIn(<GoalPackView view={pack()} />).container;
    const comment = [...c.querySelectorAll('.gp-field')].find((f) => f.querySelector('.gp-name')?.textContent === 'Comment')!;
    fireEvent.click([...comment.querySelectorAll('button')].find((b) => b.textContent === 'Change')!);
    const box = comment.querySelector('textarea')!;
    expect(box.value).toBe('Weekly became daily.');
    // Past the most the review system takes, it is not kept.
    fireEvent.change(box, { target: { value: 'x'.repeat(31) } });
    expect(comment.querySelector('.gp-count')?.textContent).toBe('31 of 30 characters');
    expect((comment.querySelector('button[type="submit"]') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(box, { target: { value: 'We ship every day now.' } });
    fireEvent.submit(comment.querySelector('form')!);
    await act(() => new Promise((r) => setTimeout(r, 0)));
    expect(sent).toEqual([{ url: '/api/v1/items/DEPT-1/checkpoint', body: { id: 'mid-year', round: '2027', fields: { comment: 'We ship every day now.' } } }]);
    // The person's own field is kept on the task that asks for the round, and Mark it sent moves that task.
    const story = [...c.querySelectorAll('.gp-field')].find((f) => f.querySelector('.gp-name')?.textContent === 'Narrative')!;
    fireEvent.click([...story.querySelectorAll('button')].find((b) => b.textContent === 'Write it')!);
    fireEvent.change(story.querySelector('textarea')!, { target: { value: 'A good half.' } });
    fireEvent.submit(story.querySelector('form')!);
    await act(() => new Promise((r) => setTimeout(r, 0)));
    expect(sent[1]).toEqual({ url: '/api/v1/items/ADA-9/checkpoint', body: { id: 'mid-year', round: '2027', fields: { story: 'A good half.' } } });
    fireEvent.click([...c.querySelectorAll('.gp-round button')].find((b) => b.textContent === 'Mark it sent')!);
    await act(() => new Promise((r) => setTimeout(r, 0)));
    expect(sent[2]).toEqual({ url: '/api/v1/items/ADA-9/move', body: { to: 'done' } });
  });

  test('a manager reads it and changes nothing; a sent round says so, and what moved since', () => {
    const view = pack({ title: "Ada's Mid-year review 2027", readOnly: true, ask: { key: 'ADA-9', url: '/w/ada/work/ADA-9', done: true }, sent: 2, own: [], goals: [{ key: 'DEPT-1', url: '/w/team/work/DEPT-1', title: 'Ship faster', where: 'team', fields: [{ id: 'status', name: 'Status', how: 'computed', text: 'Completed', sentAs: 'In Progress' }, { id: 'comment', name: 'Comment', how: 'written', text: 'Weekly became daily.' }], sent: { day: '2027-06-28', changed: true } }] });
    const c = drawIn(<GoalPackView view={view} />).container;
    expect(texts(c, 'button').filter((t) => ['Change', 'Write it', 'Mark it sent'].includes(t))).toEqual([]);
    expect(c.querySelector('.gp-round.done')?.textContent).toContain('Sent. 2 of 1 goals are kept as sent.');
    expect(c.querySelector('.gp-sent.changed')?.textContent).toBe(' Sent 2027-06-28, changed since');
    expect(texts(c, '.gp-how')).toEqual(['From the record', 'Sent as In Progress', 'Their words']);
  });

  test('a weekly check-in lists only the goals that need their owner, each with one click to say how sure they are', async () => {
    const sent = wire();
    const view = pack({ title: 'My Weekly check-in, week of 2027-06-21', checkpoint: 'check-in', round: '2027-06-21', weekly: true, own: [], quiet: 2, goals: [{ key: 'ADA-2', url: '/w/ada/work/ADA-2', title: 'Mentor two people', where: 'ada', fields: [{ id: 'confidence', name: 'Confidence', how: 'computed' }], unsure: true }] });
    const c = drawIn(<GoalPackView view={view} />).container;
    expect(texts(c, '.gp-goal-head h2')).toEqual(['Mentor two people']);
    expect(texts(c, '.dec-page > .gl-none')).toEqual(['2 more goals need nothing this week.']);
    fireEvent.click([...c.querySelectorAll('.gl-conf-pick button')].find((b) => b.textContent === 'High')!);
    await act(() => new Promise((r) => setTimeout(r, 0)));
    expect(sent).toEqual([{ url: '/api/v1/items/ADA-2/confidence', body: { level: 'high' } }]);
    // A week where nothing needs them says so.
    const none = drawIn(<GoalPackView view={pack({ weekly: true, own: [], goals: [], quiet: 3 })} />).container;
    expect(texts(none, '.dec-page > .gl-none')).toEqual(['Nothing needs you this week: all 3 goals are up to date.']);
  });

  test('a draft the record moved past says so', () => {
    const behind = pack({ goals: [{ key: 'DEPT-1', url: '/w/team/work/DEPT-1', title: 'Ship faster', where: 'team', fields: [{ id: 'comment', name: 'Comment', how: 'drafted', text: 'Weekly became daily.', behind: true, keptOn: 'DEPT-1' }] }], own: [] });
    expect(texts(drawIn(<GoalPackView view={behind} />).container, '.gp-how')).toEqual(['A draft, older than the record']);
  });

  test('a goal with nothing to draft from says why its field is empty', () => {
    const quiet = pack({ goals: [{ key: 'DEPT-2', url: '/w/team/work/DEPT-2', title: 'Label every shelf', where: 'team', fields: [{ id: 'comment', name: 'Comment', how: 'open', keptOn: 'DEPT-2' }], silent: true }], own: [] });
    expect(texts(drawIn(<GoalPackView view={quiet} />).container, '.gp-goal > .gl-none')).toContain('No draft yet: nothing was noted or measured on it since the last checkpoint.');
  });
});
