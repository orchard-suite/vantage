/** The timeline page shows the whole plan (VAN-3053): a parent's window, the tray, many milestones, wait lines, and the navigator. */
import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import '@testing-library/react';
import { ROADMAP_FIXTURE as DATA, type RoadmapData } from '@vantage/layout/core';
import { renderTimeline, type TimelineHost } from '../../../viewer/src/roadmap/timeline.ts';

withDom();

const frame = (): Promise<void> => new Promise((r) => requestAnimationFrame(() => r()));

function draw(data: RoadmapData, more: Partial<TimelineHost> = {}) {
  const asked: string[] = [];
  const scroller = document.body.appendChild(document.createElement('div'));
  const el = renderTimeline({ data, scale: 'month', item: (k) => void asked.push(`item ${k}`), open: (k) => void asked.push(`open ${k}`), zoom: (s) => void asked.push(`zoom ${s}`), scales: document.createElement('div'), ...more }, scroller);
  scroller.appendChild(el);
  return { el, asked };
}

describe('the timeline page', () => {
  test("shades an initiative's plan and forecast band behind its parts", () => {
    const d: RoadmapData = { ...DATA, items: DATA.items.map((i) => (i.key === 'CMT-40' ? { ...i, planned: { start: '2026-02-02', end: '2026-03-18' } } : i)) };
    const { el } = draw(d);
    expect(el.querySelectorAll('.rm-tl-plan').length).toBe(1);
    expect(el.querySelectorAll('.rm-tl-band').length).toBe(2);
  });

  test('keeps work with no date in a menu in the bottom bar, which a reader who may not write only opens', () => {
    const { el, asked } = draw(DATA);
    const tray = el.querySelector('.rm-nav details.rm-tray')!;
    expect(tray.querySelector('summary')?.textContent).toBe('Not dated1');
    expect(el.querySelector('.rm-tl-wrap > .rm-tray')).toBeNull();
    expect(el.querySelector('.rm-span[data-key="CMT-15"]')).toBeNull();
    (tray.querySelector('.rm-chip') as HTMLButtonElement).click();
    expect(asked).toEqual(['item CMT-15']);
  });

  test('tells an author the tray drags onto a lane', () => {
    const { el } = draw({ ...DATA, author: true }, { date: () => undefined });
    expect(el.querySelector('.rm-tray')!.textContent).toContain('Drag one onto a lane to plan it');
  });

  test('draws every milestone on the axis and in the foot, red at risk', () => {
    const second = { ...DATA.milestone!, key: 'CMT-31', title: 'Demo day', date: '2026-03-20', atRisk: false };
    const { el } = draw({ ...DATA, milestones: [second, DATA.milestone!] });
    expect([...el.querySelectorAll('.rm-tl-stone')].map((s) => s.classList.contains('risk'))).toEqual([false, true]);
    expect([...el.querySelectorAll('.rm-tl-foot')].map((f) => f.textContent).filter((t) => t?.startsWith('◆'))).toHaveLength(2);
  });

  test('joins waiting work to what it waits on', async () => {
    const { el } = draw(DATA);
    await frame();
    const titles = [...el.querySelectorAll('.rm-tl-waits path title')].map((t) => t.textContent);
    expect(titles).toContain('CMT-26 waits on CMT-9');
  });

  test('has a navigator over the whole range that zooms between the scales', () => {
    const { el, asked } = draw(DATA);
    const nav = el.querySelector('.rm-nav')!;
    expect(nav.querySelectorAll('.rm-nav-strip i').length).toBeGreaterThan(1);
    (nav.querySelector('[aria-label="Show fewer days"]') as HTMLButtonElement).click();
    (nav.querySelector('[aria-label="Show more days"]') as HTMLButtonElement).click();
    expect(asked).toEqual(['zoom 1', 'zoom -1']);
  });
});

describe('the layers', () => {
  const live: RoadmapData = { ...DATA, waiting: ['CMT-24'], items: DATA.items.map((i) => (i.key === 'CMT-26' ? { ...i, run: 'shop on laptop-1' } : i)) };

  test('an agent at work is a still mark on its bar, and work that waits on the reader is flagged', () => {
    const { el } = draw(live);
    expect(el.querySelector('.rm-span[data-key="CMT-26"] .rm-span-agent')?.getAttribute('title')).toBe('shop on laptop-1 works it');
    expect(el.querySelector('.rm-span[data-key="CMT-24"] .rm-span-you')?.textContent).toBe('You');
    expect(el.querySelector('.rm-span[data-key="CMT-24"]')?.getAttribute('title')).toContain('waits on you');
  });

  test('finished work behind today shows how sure it is', () => {
    const { el } = draw(DATA);
    const grade = (k: string) => el.querySelector(`.rm-span[data-key="${k}"] .rm-span-grade`)?.className;
    expect(grade('CMT-6')).toBe('rm-span-grade proven');
    expect(el.querySelector('.rm-span[data-key="CMT-6"]')?.getAttribute('title')).toContain('proven');
  });

  test('each layer turns off and on, and the choice is kept', () => {
    localStorage.clear();
    const { el } = draw(live);
    const box = (text: string) => [...el.querySelectorAll<HTMLLabelElement>('.rm-layers label')].find((l) => l.textContent?.includes(text))!.querySelector('input')!;
    expect([...el.querySelectorAll('.rm-layers label')].map((l) => l.textContent?.trim())).toEqual(['Wait lines', 'Milestones', 'Agents at work', 'Waits on you', 'Done history', 'Gaps']);
    box('Agents at work').click();
    box('Done history').click();
    expect(el.classList.contains('no-agents')).toBe(true);
    expect(el.classList.contains('no-done')).toBe(true);
    expect(draw(live).el.classList.contains('no-agents')).toBe(true);
    box('Agents at work').click();
    expect(el.classList.contains('no-agents')).toBe(false);
  });

  test("the gaps layer marks an item's own gaps and lists the plan's in a menu, and the facts read on the bar", () => {
    const gappy: RoadmapData = {
      ...DATA,
      items: DATA.items.map((i) => (i.key === 'CMT-24' ? { ...i, gaps: ['wait-unheld' as const], facts: ['stale' as const, 'blocked' as const] } : i)),
      gaps: [{ kind: 'decision-owes', key: 'SHOP-2001', title: 'One cart service', url: '/w/shop/decisions/SHOP-2001', why: 'it says what it means for the code, and no item carries it' }],
    };
    const { el } = draw(gappy);
    expect(el.querySelector('.rm-span[data-key="CMT-24"] .rm-gap')?.getAttribute('title')).toBe('waits on work nobody holds');
    const title = el.querySelector('.rm-span[data-key="CMT-24"]')?.getAttribute('title') ?? '';
    expect(title).toContain('stale');
    expect(title).toContain('waits on work nobody holds');
    const row = el.querySelector('.rm-nav details.rm-gaps');
    expect(row?.querySelector('summary')?.textContent).toBe('Gaps1');
    expect(row?.querySelector('a')?.getAttribute('title')).toContain('no item carries it');
    expect(row?.querySelector('a')?.getAttribute('href')).toBe('/w/shop/decisions/SHOP-2001');
    expect(row?.classList.contains('rm-gap')).toBe(true);
  });
});
