import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { drawIn } from '../testing/frame.tsx';
import { RUN, RUN_AT } from '../testing/floor-runs.ts';
import { RunView } from './run.tsx';
import { jobOnlyView } from '../../../hub/src/web/run-page.ts';
import type { DeskRun } from '../../../hub/src/desk/acts.ts';

withDom();

const VIEW: ViewOf<'run'> = {
  kind: 'run',
  title: 'Cache the prices',
  agent: { name: 'beacon', href: '/agents/agt_1', live: true },
  sub: 'A run by beacon for Ada Example',
  on: [{ k: 'SW-1', href: '/w/harbor/work/SW-1', title: 'Cache the prices' }],
  onMore: 0,
  started: 'Dec 5, 9:00 AM',
  status: { text: 'Working', tone: 'ok' },
  took: '41 m',
  total: 1,
  spend: '$1.12',
  handout: { by: 'by Ada Example, Dec 5', words: 'Take the cache work.', items: [{ k: 'SW-1' }] },
  steps: [{ key: { k: 'SW-1' }, what: 'claimed it', at: RUN_AT }],
  items: [{ key: { k: 'SW-1' }, title: 'Cache the prices', stands: 'not shipped, doing', releases: [] }],
  filed: [],
  summaries: [],
  proofs: [{ key: { k: 'SW-1' }, proof: 'commit 4242abc' }],
  facts: { id: 'run-a', person: { id: 'u-ada', name: 'Ada Example' }, client: 'claude-code', window: '9:00 AM to 9:41 AM', where: 'github.com/example/shop, branch cache' },
  before: '/runs/run-0',
  after: null,
  floor: RUN,
  reader: 'u1',
  job: null,
};

describe('a run', () => {
  test('draws what it was handed, its steps, what it changed, its proof, and its card while it works', () => {
    const c = drawIn(<RunView view={VIEW} />).container;
    expect(c.textContent).toContain('A run by beacon for Ada Example on SW-1, started Dec 5, 9:00 AM.');
    expect(c.querySelector('.rn-chips .pill.ok')?.textContent).toBe('Working');
    expect(c.querySelector('.rn-box blockquote')?.textContent).toBe('Take the cache work.');
    expect(c.querySelector('.rn-steps .rn-what')?.textContent).toBe('SW-1 claimed it');
    expect(c.querySelector('.rn-items .nobody')?.textContent).toBe('None yet');
    expect(c.querySelector('.rn-proof code')?.textContent).toBe('commit 4242abc');
    expect(c.querySelector('.ag-side .fcard[data-run=run-a]')).not.toBeNull();
    expect([...c.querySelectorAll('.rn-beside a')].map((a) => a.textContent)).toEqual(['Before this']);
  });

  test('a finished run with nothing to show says so, and draws no card', () => {
    const c = drawIn(<RunView view={{ ...VIEW, handout: null, steps: [], items: [], proofs: [], floor: null }} />).container;
    expect(c.querySelector('.fcard')).toBeNull();
    expect([...c.querySelectorAll('.fl-note')].map((p) => p.textContent)).toEqual(['It took no step on an item you can see.', 'It changed no item you can see.', 'Nothing finished yet.']);
  });

  test('a job run its runtime holds back says why, with its runtime and log, and no empty agent sections', () => {
    const j: DeskRun = {
      run: 'job-ins_1-a',
      template: 'nightly-digest',
      at: new Date('2026-12-10T08:00:00Z'),
      state: 'queued',
      made: [],
      moved: 0,
      report: null,
      open: null,
      moves: [],
      undone: 0,
      space: null,
      why: 'nightly-digest spent its budget for this window',
      runtime: { cost: null, started: null, ended: null, summary: null, url: 'https://runtime.example.com/#a', log: 'https://runtime.example.com/log/a', held: 'nightly-digest spent its budget for this window' },
    };
    const c = drawIn(<RunView view={{ kind: 'run', ...jobOnlyView(j, 'u1') }} />).container;
    expect(c.querySelector('#rn-job + p .pill')?.textContent).toBe('Waiting');
    expect(c.textContent).toContain('nightly-digest spent its budget for this window');
    expect([...c.querySelectorAll('.rn-box dt')].map((x) => x.textContent)).toEqual(['Fired']);
    expect([...c.querySelectorAll('.rn-beside a')].map((a) => a.textContent)).toEqual(['Open in its runtime', 'Its log']);
    expect(c.querySelector('#rn-steps')).toBeNull();
  });
});
