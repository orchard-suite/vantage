/** The runs panel and the template menu on an item's page (VAN-3065, ORC-0060). */
import { describe, expect, test } from 'bun:test';
import { handMenu, runsSection } from './item-runs-view.ts';
import type { Round } from '../tracking/item-runs.ts';
import type { LiveRun } from '../tracking/state.ts';

const API = '/api/v1/items/CR-1';
const round = (n: number, end: Round['end']): Round => ({ run: `g-${n}`, runtime: 'graft', agent: 'brief-writer', stage: 'work', lane: null, round: n, trigger: 'person', at: '2026-12-01T15:00:00Z', position: n * 10, steps: [{ step: 'write the brief', status: end ? 'failed' : 'started', links: ['https://graft.example.com/runs/7'], at: '2026-12-01T15:01:00Z' }], earlier: 0, end, acted: null });
const live = (over: Partial<LiveRun>): LiveRun => ({ run: 'g-2', runtime: 'graft', agent: 'brief-writer', stage: 'work', lane: null, round: 2, trigger: 'person', startedAt: '2026-12-01T15:00:00Z', step: 'write the brief', status: 'failed', steps: 1, outcome: 'failed', retry: true, endedAt: '2026-12-01T15:05:00Z', acted: null, ...over });

describe('the runs panel', () => {
  test('shows the newest round open, earlier ones folded, and a failed run asks for a person', () => {
    const ended = { outcome: 'failed' as const, retry: true, summary: 'The model refused the customer file.', evidence: [{ line: 'A brief exists', proof: [] }], at: '2026-12-01T15:05:00Z' };
    const html = runsSection({ api: API, rounds: [round(2, ended), round(1, { outcome: 'done', at: '2026-12-01T14:00:00Z' })], total: 2, live: live({}), author: true });
    expect(html).toContain('<h2 id="w-runs">Agent runs</h2>');
    expect(html.indexOf('Round 2')).toBeLessThan(html.indexOf('Earlier rounds'));
    expect(html).toContain('Needs someone');
    expect(html).toContain(`data-work="${API}/runs/act" data-body="{&quot;act&quot;:&quot;retry&quot;}"`);
    expect(html).toContain(`data-api="${API}/runs/act" data-body="{&quot;act&quot;:&quot;refine&quot;}"`);
    expect(html).toContain('not proven yet');
    expect(html).toContain(`data-api="${API}/notes" data-body="{&quot;to&quot;:&quot;run&quot;}"`);
    // A reader who does not write the item sees it, and acts on nothing.
    const viewer = runsSection({ api: API, rounds: [round(2, ended)], total: 1, live: live({}), author: false });
    expect(viewer).toContain('Needs someone');
    expect(viewer).not.toContain('data-work');
    // Once someone acted, or when a retry cannot help, it says so.
    expect(runsSection({ api: API, rounds: [round(2, ended)], total: 1, live: live({ acted: 'retry' }), author: true })).not.toContain('Needs someone');
    expect(runsSection({ api: API, rounds: [round(2, ended)], total: 1, live: live({ retry: false }), author: true })).not.toContain('&quot;retry&quot;');
  });

  test('a question offers its answers as buttons and words as a form; nothing shows when nothing ran', () => {
    const html = runsSection({ api: API, rounds: [round(1, null)], total: 1, live: live({ outcome: null, retry: null, endedAt: null, status: 'started' }), author: true, question: { note: 'Which logo?', options: ['Blue', 'Green'] } });
    expect(html).toContain('The agent asks');
    expect(html).toContain(`data-work="${API}/answer" data-body="{&quot;option&quot;:&quot;Green&quot;}"`);
    expect(html).toContain('Write to the run working it');
    expect(html).toContain('Working');
    expect(runsSection({ api: API, rounds: [], total: 0, live: null, author: true })).toBe('');
  });

  test('the owner gets the templates the catalog offers as a menu; anyone else gets none', () => {
    const offer = { templates: [{ name: 'brief-writer', title: 'brief-writer', discipline: 'work', version: 3, owner: null, model: null, tested: 'passed', agentId: 'agt_1' }], mayHand: true };
    expect(handMenu(API, offer)).toContain(`data-work="${API}/hand" data-body="{&quot;template&quot;:&quot;brief-writer&quot;}"`);
    expect(handMenu(API, { ...offer, mayHand: false })).toBe('');
    expect(handMenu(API, { templates: [], mayHand: true })).toBe('');
    expect(handMenu(API, undefined)).toBe('');
  });
});
