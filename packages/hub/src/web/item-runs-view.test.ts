/** The runs panel and the template menu on an item's page (VAN-3065, ORC-0060). */
import { describe, expect, test } from 'bun:test';
import { delegationSection, handMenu, runsSection, yourMove } from './item-runs-view.ts';
import type { Round } from '../tracking/item-runs.ts';
import type { LiveRun } from '../tracking/state.ts';

const API = '/api/v1/items/CR-1';
const round = (n: number, end: Round['end']): Round => ({ run: `g-${n}`, runtime: 'graft', agent: 'brief-writer', stage: 'work', lane: null, round: n, trigger: 'person', at: '2026-12-01T15:00:00Z', position: n * 10, steps: [{ step: 'write the brief', status: end ? 'failed' : 'started', links: ['https://graft.example.com/runs/7'], at: '2026-12-01T15:01:00Z' }], earlier: 0, end, acted: null });
const live = (over: Partial<LiveRun>): LiveRun => ({ run: 'g-2', runtime: 'graft', agent: 'brief-writer', stage: 'work', lane: null, round: 2, trigger: 'person', startedAt: '2026-12-01T15:00:00Z', step: 'write the brief', status: 'failed', steps: 1, outcome: 'failed', retry: true, endedAt: '2026-12-01T15:05:00Z', acted: null, ...over });

describe('the runs panel', () => {
  test('shows the newest round open and earlier ones folded', () => {
    const ended = { outcome: 'failed' as const, retry: true, summary: 'The model refused the customer file.', evidence: [{ line: 'A brief exists', proof: [] }], at: '2026-12-01T15:05:00Z' };
    const html = runsSection({ api: API, rounds: [round(2, ended), round(1, { outcome: 'done', at: '2026-12-01T14:00:00Z' })], total: 2, live: live({}), author: true });
    expect(html).toContain('<h2 id="w-runs">Agent runs</h2>');
    expect(html.indexOf('Try 2')).toBeLessThan(html.indexOf('Earlier tries'));
    expect(html).toContain('no evidence yet');
    expect(html).toContain(`data-api="${API}/notes" data-body="{&quot;to&quot;:&quot;run&quot;}"`);
    expect(runsSection({ api: API, rounds: [], total: 0, live: null, author: true })).toBe('');
  });

  test("a failed run is the reader's move: try again, change and try again, or cancel, with what is left", () => {
    const ended = { outcome: 'failed' as const, retry: true, at: '2026-12-01T15:05:00Z' };
    const runs = { api: API, rounds: [round(2, ended)], total: 1, live: live({}), author: true };
    const open = [{ n: 1, text: 'A brief exists', tick: null }];
    const html = yourMove({ runs, open });
    expect(html).toContain('Your move');
    expect(html).toContain('Try 2 failed.');
    expect(html).toContain('A brief exists');
    expect(html).toContain(`data-work="${API}/runs/act" data-body="{&quot;act&quot;:&quot;retry&quot;}"`);
    expect(html).toContain(`data-api="${API}/runs/act" data-body="{&quot;act&quot;:&quot;refine&quot;}"`);
    expect(html).toContain(`data-work="${API}/runs/act" data-body="{&quot;act&quot;:&quot;withdraw&quot;}"`);
    // Mark done only where a done move is open to the reader.
    expect(html).not.toContain('Mark done');
    expect(yourMove({ runs, open, done: { to: 'done', label: 'Mark done' } })).toContain(`data-work="${API}/move" data-body="{&quot;to&quot;:&quot;done&quot;}"`);
    // Not the reader's move when they do not write it, once someone acted, or with nothing to answer.
    expect(yourMove({ runs: { ...runs, author: false }, open })).toBe('');
    expect(yourMove({ runs: { ...runs, live: live({ acted: 'retry' }) }, open })).toBe('');
    expect(yourMove({ runs: { ...runs, live: live({ retry: false }) }, open })).not.toContain('&quot;retry&quot;');
    expect(yourMove({ runs: undefined, open })).toBe('');
  });

  test('a question is the reader\'s move with its answers as buttons; the run that asked no longer shows as working', () => {
    const runs = { api: API, rounds: [round(1, null)], total: 1, live: live({ outcome: null, retry: null, endedAt: null, status: 'started' }), author: true, question: { note: 'Which logo?', options: ['Blue', 'Green'] } };
    const card = yourMove({ runs, open: [] });
    expect(card).toContain('Which logo?');
    expect(card).toContain(`data-work="${API}/answer" data-body="{&quot;option&quot;:&quot;Green&quot;}"`);
    expect(card).toContain(`data-api="${API}/answer"`);
    const panel = runsSection(runs);
    expect(panel).not.toContain('Working');
    expect(panel).toContain("Write to the agent's next try");
    // With no question, a round with no end still works.
    expect(runsSection({ ...runs, question: undefined })).toContain('Working');
  });

  test('the owner gets the templates the catalog offers as a menu; anyone else gets none', () => {
    const offer = { templates: [{ name: 'brief-writer', title: 'brief-writer', discipline: 'work', version: 3, owner: null, model: null, tested: 'passed', agentId: 'agt_1' }], mayHand: true };
    expect(handMenu(API, offer)).toContain(`data-work="${API}/hand" data-body="{&quot;template&quot;:&quot;brief-writer&quot;}"`);
    expect(handMenu(API, { ...offer, mayHand: false })).toBe('');
    expect(handMenu(API, { templates: [], mayHand: true })).toBe('');
    expect(handMenu(API, undefined)).toBe('');
  });

  test('the delegation names the reader as you', () => {
    const d = { by: 'owner@example.com', agent: 'test', may: [], mayNot: [] };
    expect(delegationSection(d, 'owner@example.com')).toContain('<p>You delegated it to <b>test</b>.</p>');
    expect(delegationSection(d, 'someone@example.com')).toContain('<b>owner@example.com</b> delegated it');
  });
});
