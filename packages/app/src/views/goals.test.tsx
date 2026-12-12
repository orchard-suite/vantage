import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { GoalLine } from '../../../hub/src/web/goal-view.ts';
import { drawIn } from '../testing/frame.tsx';
import { GoalsView } from './goals.tsx';

withDom();

const line = (key: string, o: Partial<GoalLine> = {}): GoalLine => ({ key, url: `/w/harbor/work/${key}`, title: `Goal ${key}`, cls: 'in-progress', state: 'active', weight: 50, parts: { attributed: 0.4, attested: 0.1 }, depth: 0, ...o });

const goals = (o: Partial<ViewOf<'goals'>> = {}): ViewOf<'goals'> => ({ kind: 'goals', name: 'Harbor', title: 'Goals for 2027', year: 2027, years: [{ year: 2026, href: '/w/harbor/goals?year=2026' }], boards: [{ text: 'HGL Harbor goals as a board', href: '/w/harbor?tab=work&kind=HGL' }], body: { kind: 'space', rows: [] }, ...o });

const texts = (root: ParentNode, sel: string): string[] => [...root.querySelectorAll(sel)].map((e) => e.textContent ?? '');

describe("a space's goals for a year", () => {
  test('nests goals under their parents, each with its weight, its bar, and a warning when its children miss 100', () => {
    const rows = [line('HGL-1', { under: 'ORG-1 (25%)', warn: 'the shares under HGL-1 sum to 90, not 100' }), (({ weight: _, ...g }) => g)(line('HGL-2', { depth: 1, parts: { attested: 0 } }))];
    const c = drawIn(<GoalsView view={goals({ body: { kind: 'space', rows } })} />).container;
    expect(c.querySelector('h1')?.textContent).toBe('Goals for 2027');
    expect(texts(c, '.ws-meta a')).toEqual(['2026']);
    expect(c.querySelector('.gl-boards a')?.getAttribute('href')).toBe('/w/harbor?tab=work&kind=HGL');
    const li = [...c.querySelectorAll('li.gl-row')] as HTMLElement[];
    expect(li.map((l) => l.style.getPropertyValue('--depth'))).toEqual(['0', '1']);
    expect(li[0]?.querySelector('.pill')?.textContent).toBe('under ORG-1 (25%)');
    expect(li[0]?.querySelector('.gl-bar')?.getAttribute('aria-label')).toBe('HGL-1: 50%, 40% attributed, 10% attested');
    expect(li[0]?.querySelector('.gl-warn')?.textContent).toBe('the shares under HGL-1 sum to 90, not 100');
    expect(texts(li[1]!, '.m')).toEqual(['active', 'No weight']);
    expect(li[1]?.querySelector('.gl-none')?.textContent).toBe('Not measured yet');
  });

  test("a goal's line shows how sure its owner is, and none until they say", () => {
    const rows = [line('HGL-1', { confidence: { level: 'low', day: '2027-03-02' } }), line('HGL-2')];
    const li = [...drawIn(<GoalsView view={goals({ body: { kind: 'space', rows } })} />).container.querySelectorAll('li.gl-row')];
    const mark = li[0]!.querySelector('.gl-conf')!;
    expect([mark.className, mark.textContent, mark.getAttribute('title'), mark.querySelectorAll('i.on').length]).toEqual(['gl-conf low', 'Low', "Its owner's confidence is low, set 2027-03-02", 1]);
    expect(li[1]!.querySelector('.gl-conf')).toBeNull();
  });

  test('says when a year or a space holds none', () => {
    expect(drawIn(<GoalsView view={goals()} />).container.querySelector('.dec-page > .gl-none')?.textContent).toBe('No goals for 2027 yet.');
    expect(drawIn(<GoalsView view={goals({ body: { kind: 'none' } })} />).container.querySelector('.dec-page > .gl-none')?.textContent).toBe('No goals here yet.');
  });
});

describe("a person's goals for a year", () => {
  const person = (o: Partial<Extract<ViewOf<'goals'>['body'], { kind: 'person' }>> = {}): ViewOf<'goals'> =>
    goals({ title: 'My goals for 2027', body: { kind: 'person', weight: 110, reviews: 'Mid-year review in July, end of year in December.', packs: [{ name: 'Mid-year review', href: '/w/me/goals/pack/mid-year?round=2027' }], readOnly: false, warn: 'the review weights for 2027 sum to 110, not 100', department: [line('DEPT-1', { where: 'team' })], personal: [], dropped: { count: 1, href: '/w/me/goals?year=2027&dropped=1' }, closed: 0, reports: [{ name: 'Someone', href: '/w/someone/goals?year=2027' }], ...o } });

  test('the weights, Department and Personal, the dropped folded away, and the reports', () => {
    const c = drawIn(<GoalsView view={person()} />).container;
    expect(c.querySelector('.gl-total')?.textContent).toBe('Review weights: 110 of 100. Mid-year review in July, end of year in December.');
    expect(c.querySelector('p.gl-warn')?.textContent).toBe('Weights: the review weights for 2027 sum to 110, not 100.');
    expect(texts(c, 'h2')).toEqual(['Department1', 'Personal0', 'Your reports']);
    expect(c.querySelector('#gl-dept + ul .pill')?.textContent).toBe('team');
    expect(texts(c, 'section .gl-none')).toEqual(['No personal goals for this year.']);
    expect(c.querySelector('a[href="/w/me/goals?year=2027&dropped=1"]')?.textContent).toBe('Show 1 dropped');
    // Each checkpoint's pack is one link away.
    expect(c.querySelector('a[href="/w/me/goals/pack/mid-year?round=2027"]')?.textContent).toBe('Mid-year review pack');
  });

  test('a manager reads them read only; the dropped open when asked; goals they may not open are counted', () => {
    const c = drawIn(<GoalsView view={person({ readOnly: true, dropped: { rows: [line('PER-3', { title: 'Old idea' })] }, closed: 1, reports: [] })} />).container;
    expect(c.querySelector('.gl-total')?.textContent).toContain('You read these as their manager; only they change them.');
    expect(c.querySelector('details.gl-dropped summary')?.textContent).toBe('1 dropped');
    expect(c.querySelector('details.gl-dropped .t')?.textContent).toBe('Old idea');
    expect(texts(c, '.dec-page > p.gl-none')).toEqual(['1 more you may not open.']);
  });
});
