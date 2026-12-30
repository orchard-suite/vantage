/** A roadmap read again after its items move keeps the reader's place; a new scale opens on today. */
import { expect, test } from 'bun:test';
import { ROADMAP_FIXTURE } from '../../../layout/src/roadmap/fixture.ts';
import { frame, withDom } from '../test-dom.ts';
import type { RoadmapSource } from './source.ts';

withDom();

const source: RoadmapSource = { read: async () => ROADMAP_FIXTURE, one: async () => ROADMAP_FIXTURE, place: async () => undefined, date: async () => undefined, find: async () => new Set() };

async function surface() {
  const { RoadmapSurface } = await import('./surface.ts');
  const s = new RoadmapSurface(source, { look: 'timeline' });
  document.body.append(s.el);
  await s.load();
  await frame();
  const body = s.el.querySelector<HTMLElement>('.rm-body')!;
  return { s, body };
}

test('a live read of the same timeline keeps where the reader scrolled, across and down', async () => {
  const { s, body } = await surface();
  Object.assign(body, { scrollLeft: 345, scrollTop: 120 });
  await s.load();
  await frame();
  expect(body.scrollLeft).toBe(345);
  expect(body.scrollTop).toBe(120);
});

test('the past a reader opened keeps every finished item once while new work finishes, and the lanes shelf opens to the oldest', async () => {
  const { RoadmapSurface } = await import('./surface.ts');
  const open = ROADMAP_FIXTURE.items.find((i) => i.class === 'in-progress')!;
  const lane = open.lane;
  const day = (n: number): string => new Date(Date.UTC(2026, 0, 1 + n)).toISOString().slice(0, 10);
  // Finished one a day, and read ten at a time: the first read and each page are cut as the hub cuts them.
  const all = Array.from({ length: 34 }, (_, n) => ({ ...open, key: `CMT-${900 + n}`, title: `Well ${n}`, class: 'done' as const, lane, began: day(n), ended: day(n) }));
  let finished = 30;
  const page = (before: number) => {
    const items = all.slice(Math.max(0, before - 10), before);
    return { items, ...(before > 10 ? { past: { from: items[0]!.ended, next: String(before - 10) } } : {}) };
  };
  const read = async () => ({ ...ROADMAP_FIXTURE, ...page(finished), items: [open, ...page(finished).items] });
  const s = new RoadmapSurface({ ...source, read, past: async (next) => ({ ...ROADMAP_FIXTURE, ...page(Number(next)) }) }, { look: 'lanes' });
  document.body.append(s.el);
  await s.load();
  const col = () => s.el.querySelector<HTMLElement>(`[data-lane="${lane}"]`)!;
  const earlier = () => col().querySelector<HTMLButtonElement>('[data-earlier]');
  col().querySelector<HTMLButtonElement>('.rm-shelf')!.click();
  earlier()!.click();
  await frame();
  finished = 34;
  await s.load();
  earlier()!.click();
  await frame();
  expect(earlier()).toBeNull();
  const keys = [...col().querySelectorAll<HTMLElement>('.rm-card')].map((c) => c.dataset['key']).filter((k) => k !== open.key);
  expect(keys.toSorted()).toEqual(all.map((i) => i.key));
});
