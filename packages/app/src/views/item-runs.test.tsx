import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import type { Round } from '../../../hub/src/tracking/item-runs.ts';
import type { LiveRun } from '../../../hub/src/tracking/state.ts';
import type { RunsShown } from '../../../hub/src/web/item-model.ts';
import { runResult, type ShownRound } from '../../../hub/src/web/run-result.ts';
import { drawIn } from '../testing/frame.tsx';
import { Delegation, HandMenu, Runs, YourMove } from './item-runs.tsx';
import { item } from './item-fixture.ts';
import { ItemCase } from './item.tsx';

withDom();

const API = '/api/v1/items/CR-1';
const FILES = [
  { id: 'f-9', name: 'summary.html' },
  { id: 'f-7', name: 'brief.md' },
];
const round = (n: number, end: Round['end']): ShownRound => {
  const r: Round = { run: `g-${n}`, runtime: 'graft', agent: 'brief-writer', stage: 'work', lane: null, round: n, trigger: 'person', at: '2026-12-01T15:00:00Z', position: n * 10, steps: [{ step: 'write the brief', status: end ? 'failed' : 'started', links: ['https://graft.example.com/runs/7'], at: '2026-12-01T15:01:00Z' }], earlier: 0, end, acted: null };
  return { ...r, result: runResult(r, FILES, new Map(), API) };
};
const live = (over: Partial<LiveRun>): LiveRun => ({ run: 'g-2', runtime: 'graft', agent: 'brief-writer', stage: 'work', lane: null, round: 2, trigger: 'person', startedAt: '2026-12-01T15:00:00Z', step: 'write the brief', status: 'failed', steps: 1, outcome: 'failed', retry: true, endedAt: '2026-12-01T15:05:00Z', acted: null, ...over });
const failed = { outcome: 'failed' as const, retry: true, at: '2026-12-01T15:05:00Z' };
const panel = (o: Partial<RunsShown> = {}): RunsShown => ({ api: API, rounds: [round(2, failed)], total: 1, live: live({}), author: true, ...o });
const texts = (root: ParentNode, sel: string): string[] => [...root.querySelectorAll(sel)].map((e) => e.textContent ?? '');

/** Draws the reader's move for an item whose runs are `p`. */
const move = (p: RunsShown | undefined, o: { open?: string[]; done?: string } = {}) => drawIn(<YourMove item={item({ ...(p ? { agents: { runs: p } } : {}), move: { open: o.open ?? [], ...(o.done ? { done: o.done } : {}) } })} />).container;

describe('the runs panel', () => {
  test('shows the newest try open and earlier ones folded, and nothing when nothing ran', () => {
    const ended = { ...failed, summary: 'The model refused the customer file.', evidence: [{ line: 'A brief exists', proof: [] }] };
    const c = drawIn(<Runs p={panel({ rounds: [round(2, ended), round(1, { outcome: 'done', at: '2026-12-01T14:00:00Z' })], total: 2 })} />).container;
    expect(c.querySelector('h2#w-runs')?.textContent).toBe('Agent work');
    expect(texts(c, '.item-runs > .run-round .run-head b')).toEqual(['Try 2']);
    expect(c.querySelector('.run-earlier summary')?.textContent).toBe('Earlier tries 1');
    expect(c.querySelector('.run-evidence small')?.textContent).toBe('no evidence yet');
    expect(c.querySelector('.run-say textarea')).not.toBeNull();
    c.remove();
    expect(drawIn(<Runs p={panel({ rounds: [], total: 0, live: null })} />).container.innerHTML).toBe('');
  });

  test("a run's summary page leads its links and opens in a tab of its own", () => {
    const c = drawIn(<Runs p={panel({ rounds: [round(1, { outcome: 'done', at: '2026-12-01T14:00:00Z', report: 'f-9', commits: ['abc1234'] })] })} />).container;
    const a = c.querySelector('.run-links a');
    expect([a?.textContent, a?.getAttribute('href'), a?.getAttribute('target')]).toEqual(['Summary', `${API}/files/f-9/view`, '_blank']);
    expect(texts(c, '.run-links code')).toEqual(['abc1234']);
  });

  test('a done run asking for acceptance shows what it brought above the answers: its summary, each line with its proof by name, and its files', () => {
    const ended = { outcome: 'done' as const, at: '2026-12-01T15:05:00Z', summary: 'A **sandbox** is a short-lived machine.', evidence: [{ line: 'The definition is on this item', proof: ['f-7'] }], files: ['f-7', 'f-9'], report: 'f-9' };
    const c = move(panel({ rounds: [round(3, ended)], live: live({ outcome: 'done', retry: null }), question: { id: 'q1', header: 'Question', text: 'Done. Accept it, write what to change, or withdraw.', choices: [{ label: 'Accept', line: '' }, { label: 'Withdraw', line: '' }], multi: false } }));
    const r = c.querySelector('.ym-result');
    expect(r?.querySelector('.run-summary strong')?.textContent).toBe('sandbox');
    expect(texts(r!, '.run-evidence li span')).toEqual(['The definition is on this item']);
    const proof = r?.querySelector('.run-evidence small a');
    expect([proof?.textContent, proof?.getAttribute('href')]).toEqual(['brief.md', `${API}/files/f-7/view`]);
    expect(r?.querySelector('.run-links a')?.getAttribute('href')).toBe(`${API}/files/f-9/view`);
    // The question's card comes before the result.
    expect(c.querySelector('.iq')!.compareDocumentPosition(r!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(texts(c, '.iq [role="group"] button .font-medium')).toEqual(['Accept', 'Withdraw']);
  });

  test('a run that ended needing the reader leads the page, above its title, as a question does', () => {
    const c = drawIn(<ItemCase m={item({ agents: { runs: panel() }, move: { open: ['A brief exists'] } })} />).container;
    const card = c.querySelector('.ym');
    expect(card?.compareDocumentPosition(c.querySelector('h1')!)! & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(c.querySelectorAll('.ym')).toHaveLength(1);
  });

  test("a failed run is the reader's move: try again, change and try again, or withdraw, with what is left", () => {
    const c = move(panel(), { open: ['A brief exists'] });
    expect(c.querySelector('.ym-top')?.textContent).toBe('Your move');
    expect(c.querySelector('h2')?.textContent).toBe('Try 2 failed.');
    // What is left reads as still to do, marked open, never with a cross.
    expect(texts(c, '.ym-left li')).toEqual(['A brief exists']);
    expect(c.querySelector('.ym-lh')?.textContent).toBe('Still to do');
    expect(c.querySelector('.ym-left .ym-o')).toBeTruthy();
    expect(c.querySelector('.ym-left svg')).toBeNull();
    expect(texts(c, '.ym-acts > .btn')).toEqual(['Try again', 'Withdraw']);
    expect(c.querySelector('.ym-say summary')?.textContent).toBe('Change and try again');
    // Mark done only where a done move is open to the reader.
    expect(c.textContent).not.toContain('Mark done');
    c.remove();
    const done = move(panel(), { done: 'done' });
    expect(texts(done, '.ym-acts > .btn')).toContain('Mark done');
    done.remove();
    // Not the reader's move when they do not write it, once someone acted, or with nothing to answer.
    for (const p of [panel({ author: false }), panel({ live: live({ acted: 'retry' }) }), undefined]) {
      const none = move(p);
      expect(none.innerHTML).toBe('');
      none.remove();
    }
    expect(texts(move(panel({ live: live({ retry: false }) })), '.ym-acts > .btn')).toEqual(['Withdraw']);
  });

  test("a question is the reader's move in the chat's question card; the run that asked no longer shows as working", () => {
    const asked = panel({ rounds: [round(1, null)], live: live({ outcome: null, retry: null, endedAt: null, status: 'started' }), question: { id: 'q1', header: 'Logo', text: '**Which logo?**\n\nSee [the two logos](https://design.example.com/logos).', choices: [{ label: 'Blue', line: 'Matches the site.', pick: true }, { label: 'Green', line: 'Matches the sign.' }], multi: false } });
    const c = move(asked);
    // The question renders as Markdown: its bold is bold and its link a link (VAN-0010).
    expect(c.querySelector('.iq strong')?.textContent).toBe('Which logo?');
    expect(c.querySelector('.iq a')?.getAttribute('href')).toBe('https://design.example.com/logos');
    expect(texts(c, '.iq [role="group"] button .font-medium')).toEqual(['Blue (Recommended)', 'Green']);
    expect(c.querySelector('.iq-box textarea')).toBeTruthy();
    c.remove();
    const p = drawIn(<Runs p={asked} />).container;
    expect(p.querySelector('.pill')).toBeNull();
    expect(p.querySelector('.run-say textarea')?.getAttribute('placeholder')).toBe("Write to the agent's next try");
    p.remove();
    // With no question, a round with no end still works.
    const { question: _, ...plain } = asked;
    expect(drawIn(<Runs p={plain} />).container.querySelector('.pill')?.textContent).toBe('Working');
  });

  test('the templates the reader may hand it to are a menu; none offered draws nothing', () => {
    const c = drawIn(<HandMenu api={API} hand={[{ name: 'brief-writer', title: 'brief-writer', hint: 'Does the work, and you accept it, version 3' }]} />).container;
    expect(c.querySelector('summary')?.textContent).toBe('Hand to an agent');
    expect(texts(c, '[role=menuitem]')).toEqual(['brief-writer']);
    c.remove();
    expect(drawIn(<HandMenu api={API} hand={[]} />).container.innerHTML).toBe('');
  });

  test('the delegation names the reader as you', () => {
    const d = { by: 'owner@example.com', agent: 'test', may: [], mayNot: [] };
    const mine = drawIn(<Delegation d={d} me="owner@example.com" />).container;
    expect(mine.querySelector('p')?.textContent).toBe('You handed it to test.');
    mine.remove();
    expect(drawIn(<Delegation d={d} me="someone@example.com" />).container.querySelector('p')?.textContent).toBe('owner@example.com handed it to test.');
  });
});
