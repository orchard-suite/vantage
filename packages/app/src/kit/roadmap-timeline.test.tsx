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
  test("shades an outcome's plan and forecast band behind its parts", () => {
    const d: RoadmapData = { ...DATA, items: DATA.items.map((i) => (i.key === 'CMT-40' ? { ...i, planned: { start: '2026-02-02', end: '2026-03-18' } } : i)) };
    const { el } = draw(d);
    expect(el.querySelectorAll('.rm-tl-plan').length).toBe(1);
    expect(el.querySelectorAll('.rm-tl-band').length).toBe(2);
  });

  test('keeps work with no date in a tray, which a reader who may not write only opens', () => {
    const { el, asked } = draw(DATA);
    const tray = el.querySelector('.rm-tray')!;
    expect(tray.textContent).toContain('Not dated yet (1)');
    expect(el.querySelector('.rm-span[data-key="CMT-15"]')).toBeNull();
    (tray.querySelector('.rm-chip') as HTMLButtonElement).click();
    expect(asked).toEqual(['item CMT-15']);
  });

  test('tells an author the tray drags onto a lane', () => {
    const { el } = draw({ ...DATA, author: true }, { date: () => undefined });
    expect(el.querySelector('.rm-tray')!.textContent).toContain('drag one onto a lane to plan it');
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
