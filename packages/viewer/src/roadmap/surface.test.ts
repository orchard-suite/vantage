/** A roadmap read again after its items move keeps the reader's place; a new scale opens on today. */
import { describe, expect, test } from 'bun:test';
import { ROADMAP_FIXTURE } from '../../../layout/src/roadmap/fixture.ts';
import { frame, withDom } from '../test-dom.ts';
import type { RoadmapSource } from './source.ts';

withDom();

const source: RoadmapSource = { read: async () => ROADMAP_FIXTURE, one: async () => ROADMAP_FIXTURE, place: async () => undefined, date: async () => undefined };

async function surface() {
  const { RoadmapSurface } = await import('./surface.ts');
  const s = new RoadmapSurface(source, { look: 'timeline' });
  document.body.append(s.el);
  await s.load();
  await frame();
  const body = s.el.querySelector<HTMLElement>('.rm-body')!;
  return { s, body };
}

describe('the roadmap surface', () => {
  test('a live read of the same timeline keeps where the reader scrolled, across and down', async () => {
    const { s, body } = await surface();
    Object.assign(body, { scrollLeft: 345, scrollTop: 120 });
    await s.load();
    await frame();
    expect(body.scrollLeft).toBe(345);
    expect(body.scrollTop).toBe(120);
  });

  test('a scale the reader picks opens on today', async () => {
    const { s, body } = await surface();
    body.scrollLeft = 345;
    s.el.querySelector<HTMLButtonElement>('.rm-seg button[aria-pressed="false"]')!.click();
    await frame();
    expect(body.scrollLeft).not.toBe(345);
  });
});
