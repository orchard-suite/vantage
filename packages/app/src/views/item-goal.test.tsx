import { withDom } from '../testing/dom.ts';
import { afterEach, describe, expect, test } from 'bun:test';
import { act, fireEvent } from '@testing-library/react';
import type { GoalView } from '../../../hub/src/tracking/goal.ts';
import type { GoalPage } from '../../../hub/src/web/goal-view.ts';
import type { GoalSight, SightGoal } from '../../../hub/src/tracking/goal-sight.ts';
import { goalModel } from '../../../hub/src/web/goal-model.ts';
import { drawIn } from '../testing/frame.tsx';
import { GoalSection, ProgressBar } from './item-goal.tsx';

withDom();

const GOAL: GoalView = {
  progress: 0.75,
  attributed: 0.6,
  attested: 0.15,
  basis: 'children',
  own: { share: 20, progress: 0.4 },
  attestations: { count: 1, points: 15, last: '2027-03-02T10:00:00.000Z' },
  measure: { baseline: 40, target: 20, current: 25, unit: 'k USD', share: 0.75, how: 'manual', readings: 2, last: '2027-03-01T10:00:00.000Z' },
  children: { total: 2, closed: 1, rolled: 0.5, rows: [{ key: 'TEAM-1', title: 'Deploy daily', state: 'active', workspace: 'team', share: 60, progress: 1, attributed: 1, attested: 0 }, { key: 'PER-4', title: 'Lead the migration', state: 'active', workspace: 'ada', share: 30, progress: 0.4, attributed: 0.4, attested: 0, closed: true }] },
  toward: { total: 3, done: 1, counts: { 'not-started': 1, 'in-progress': 1, done: 1, parked: 0 } },
  parents: [{ key: 'ORG-1', title: 'Grow the business', workspace: 'org', share: 25 }],
  weights: 'the shares under DEPT-1 sum to 90, not 100',
  period: { start: '2027-01-01', end: '2027-12-31' },
};

const PAGE: GoalPage = {
  history: [
    { at: '2027-02-01T00:00:00.000Z', attributed: 0.4, attested: 0 },
    { at: '2027-03-02T10:00:00.000Z', attributed: 0.6, attested: 0.15 },
  ],
  attestations: [{ at: '2027-03-02T10:00:00.000Z', points: 15, note: 'The vendor contract, closed by phone.' }],
  author: true,
  attests: true,
};

const draw = (g: GoalView = GOAL, page: GoalPage = PAGE) => drawIn(<GoalSection g={goalModel('DEPT-1', g, page, 'dept')} />).container;

describe('a goal on its page', () => {
  test('one bar in two shades, both parts over time, its forms, the attestations, the owner beside the children, and what works toward it', () => {
    const c = draw();
    const bar = c.querySelector('.gl-head .gl-bar')!;
    expect(bar.querySelector('b')?.textContent).toBe('75%');
    expect([...bar.querySelectorAll('i')].map((i) => [i.className, (i as HTMLElement).style.width])).toEqual([
      ['gl-a', '60.0%'],
      ['gl-t', '15.0%'],
    ]);
    expect(bar.getAttribute('aria-label')).toBe('DEPT-1 progress: 75%, 60% attributed, 15% attested');
    expect(c.querySelector('.gl-parts')?.textContent).toContain("Attributed 60%, by its children and its owner's own work, by share");
    expect(c.querySelector('.gl-parts')?.textContent).toContain("On the owner's word 15%");
    expect(c.querySelector('.gl-chart')?.getAttribute('aria-label')).toBe('2 changes from 2027-02-01 to 2027-03-02, now 75%: 60% attributed, 15% attested');
    expect(c.querySelector('.gl-area-t')).not.toBeNull();
    expect(c.querySelector('form.work-measure')).not.toBeNull();
    expect(c.querySelector('form.work-attest')).not.toBeNull();
    expect(c.querySelector('h3')?.textContent).toBe("On the owner's word, 15 points");
    expect(c.querySelector('.gl-att .t')?.textContent).toBe('The vendor contract, closed by phone.');
    const kids = [...c.querySelectorAll('.gl-kids li')];
    expect(kids.map((k) => [k.querySelector('.k')?.textContent, k.querySelector('.t')?.textContent, k.querySelector('.m')?.textContent])).toEqual([
      ['Owner', "Its owner's own work", '20%'],
      ['TEAM-1', 'Deploy daily', '60%'],
      ['PER-4', 'Lead the migration', '30%'],
    ]);
    expect(kids[1]?.querySelector('a.k')?.getAttribute('href')).toBe('/w/team/work/TEAM-1');
    // A child the reader may not open shows its title, share, and progress, and no link (VAN-3108).
    expect(kids[2]?.querySelector('a')).toBeNull();
    expect(kids[2]?.querySelector('.k')?.getAttribute('title')).toBe('Its title and progress show here; you may not open it');
    expect(c.querySelector('.gl-toward')?.textContent).toContain('3 items link toward it; 1 done.');
    expect(c.querySelector('.gl-warn')?.textContent).toBe('Weights: the shares under DEPT-1 sum to 90, not 100.');
    expect(c.querySelector('a.gl-all')?.getAttribute('href')).toBe('/w/dept/goals?year=2027');
    expect(c.querySelector('.gl-up')?.textContent).toBe('Part of ORG-1 Grow the business 25% of it');
    expect(c.querySelector('.gl-up a')?.getAttribute('href')).toBe('/w/org/work/ORG-1');
  });

  test('a reader gets no form, one not its owner no attest form, and a goal read from a source no measure form', () => {
    const reader = draw(GOAL, { ...PAGE, author: false, attests: false });
    expect([reader.querySelector('.work-measure'), reader.querySelector('.work-attest')]).toEqual([null, null]);
    reader.remove();
    const author = draw(GOAL, { ...PAGE, attests: false });
    expect(author.querySelector('.work-attest')).toBeNull();
    author.remove();
    const sourced = draw({ ...GOAL, measure: { ...GOAL.measure, how: 'source', reads: 'catalog:svc#open' } });
    expect(sourced.querySelector('.work-measure')).toBeNull();
    expect(sourced.querySelector('.gl-src')?.textContent).toBe('Updated from catalog:svc#open each time its connector runs.');
  });

  test("a tick stands where the goal's own period is, and a goal behind it says so (VAN-3159)", () => {
    const c = draw({ ...GOAL, pace: 46 / 90, behind: true });
    const bar = c.querySelector('.gl-head .gl-bar.behind')!;
    expect(bar.querySelector<HTMLElement>('.gl-pace')?.style.left).toBe('51.1%');
    expect(bar.getAttribute('aria-label')).toContain('51% of its period gone, behind its pace');
    expect(c.querySelector('.gl-pacew.behind')?.textContent).toBe('Behind its pace: 51% of its period gone (2027-01-01 to 2027-12-31)');
    // On pace, the tick stays and nothing reads behind; with no period there is no tick.
    expect(draw({ ...GOAL, pace: 0.5 }).querySelector('.gl-pacew')?.textContent).toBe('50% of its period gone (2027-01-01 to 2027-12-31)');
    expect(draw(GOAL).querySelector('.gl-pace, .gl-pacew')).toBeNull();
  });

  test('its line of sight runs from the top down to it, with the goals beside each row folded (VAN-2035)', () => {
    const up = (key: string, title: string, o: Partial<SightGoal> = {}): SightGoal => ({ key, title, workspace: 'org', state: 'active', class: 'in-progress', owner: 'ada@example.com', attributed: 0.5, attested: 0, progress: 0.5, pace: 0.6, ...o });
    const sight: GoalSight = {
      key: 'DEPT-1',
      above: [{ goal: up('ORG-2', 'Run lean', { closed: true }), share: 25, carries: 0.25, beside: [{ goal: up('DEPT-2', 'Hire well'), share: 50 }, { share: 25 }], more: 0, above: [{ goal: up('ORG-1', 'Grow the business'), share: 40, carries: 0.4, beside: [], more: 0, above: [] }] }],
      tops: [{ goal: up('ORG-1', 'Grow the business'), carries: 0.1 }],
    };
    const c = draw(GOAL, { ...PAGE, sight });
    expect(c.querySelector('.gl-line h3')?.textContent).toBe('Line of sight');
    expect(c.querySelector('.gl-line .gl-basis')?.textContent).toBe('This goal carries 10% of ORG-1 Grow the business.');
    const rows = [...c.querySelectorAll('.gl-steps > .gl-step')];
    expect(rows.map((r) => [r.querySelector('.gl-step-row .k')?.textContent, r.querySelector('.gl-step-row .m')?.textContent, (r as HTMLElement).style.getPropertyValue('--depth'), r.classList.contains('self')])).toEqual([
      ['ORG-1', 'ada@example.com', '0', false],
      ['ORG-2', '40% of ORG-1', '1', false],
      ['DEPT-1', '25% of ORG-2', '2', true],
    ]);
    // A goal the reader may not open has no link; one they may does.
    expect([rows[0]!.querySelector('a.k')?.getAttribute('href'), rows[1]!.querySelector('a.k')]).toEqual(['/w/org/work/ORG-1', null]);
    // The goals beside this one under ORG-2: one named, one in a protected area, counted and never named.
    const beside = rows[2]!.querySelector('.gl-beside')!;
    expect(beside.querySelector('summary')?.textContent).toBe('2 beside it');
    expect([...beside.querySelectorAll('li')].map((li) => [li.querySelector('.k')?.textContent ?? null, li.querySelector('.t')?.textContent, li.querySelector('.m')?.textContent])).toEqual([
      ['DEPT-2', 'Hire well', 'share 50'],
      [null, 'A goal in a protected area', 'share 25'],
    ]);
    // A goal that is part of no goal draws no line.
    expect(draw(GOAL, { ...PAGE, sight: { key: 'DEPT-1', above: [], tops: [] } }).querySelector('.gl-line')).toBeNull();
    expect(draw({ ...GOAL, children: { ...GOAL.children, hidden: 2 } }).querySelector('.gl-kids li.gl-none')?.textContent).toBe('2 more in a protected area, counted here and not named');
  });

  test('nothing measured reads in words, and an attested part alone still draws', () => {
    expect(drawIn(<ProgressBar p={{ attested: 0 }} label="x" />).container.textContent).toBe('Not measured yet');
    expect(draw(GOAL, { ...PAGE, history: [] }).querySelector('.gl-chart + p, p.gl-none')?.textContent).toBe("No measure or owner's word yet.");
    expect(drawIn(<ProgressBar p={{ attested: 0.2 }} label="x" />).container.querySelector('.gl-bar')?.getAttribute('aria-label')).toBe('x: 20%, nothing attributed, 20% attested');
  });

  test("its owner's confidence shows beside its progress, and the owner says it in one click", async () => {
    // Nobody said yet: no mark; a reader who is not its owner gets no buttons.
    expect(draw().querySelector('.gl-conf')).toBeNull();
    expect(draw(GOAL, { ...PAGE, attests: false }).querySelector('form.work-confidence')).toBeNull();
    const c = draw({ ...GOAL, confidence: { level: 'medium', at: '2027-03-02T10:00:00.000Z', note: 'The vendor slipped a week.' } });
    const mark = c.querySelector('.gl-head .gl-conf')!;
    expect([mark.className, mark.textContent, mark.getAttribute('aria-label'), mark.querySelectorAll('i.on').length]).toEqual(['gl-conf medium', 'Medium confidence', "Its owner's confidence is medium, set 2027-03-02", 2]);
    expect(c.querySelector('.gl-sure')?.textContent).toBe('Its owner said so on 2027-03-02: The vendor slipped a week.');
    const buttons = [...c.querySelectorAll('form.work-confidence button')] as HTMLButtonElement[];
    expect(buttons.map((b) => [b.textContent, b.getAttribute('aria-pressed')])).toEqual([['High', 'false'], ['Medium', 'true'], ['Low', 'false']]);
    const sent: { url: string; body: unknown }[] = [];
    globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
      sent.push({ url, body: JSON.parse(String(init.body)) });
      return new Response(JSON.stringify({ status: 'done', line: 'DEPT-1 confidence low' }), { status: 200, headers: { 'content-type': 'application/json' } });
    }) as typeof fetch;
    // Low with no reason asks for one and sends nothing.
    fireEvent.click(buttons[2]!);
    expect(c.querySelector('#gl-why-need')?.textContent).toBe('Say what is in the way, then press Low again.');
    expect(sent).toEqual([]);
    fireEvent.change(c.querySelector('#gl-why')!, { target: { value: 'Two vendors went quiet.' } });
    fireEvent.click(buttons[2]!);
    await act(() => new Promise((r) => setTimeout(r, 0)));
    expect(sent).toEqual([{ url: '/api/v1/items/DEPT-1/confidence', body: { level: 'low', note: 'Two vendors went quiet.' } }]);
    // High is one click, with no reason.
    fireEvent.click(buttons[0]!);
    await act(() => new Promise((r) => setTimeout(r, 0)));
    expect(sent[1]).toEqual({ url: '/api/v1/items/DEPT-1/confidence', body: { level: 'high' } });
  });
});

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});
