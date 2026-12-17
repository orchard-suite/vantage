/** A part in the middle of an initiative never starts alone (VAN-5063): its stop opens the start from the top. */
import { describe, expect, test } from 'bun:test';
import { ROADMAP_FIXTURE } from '../../../layout/src/roadmap/fixture.ts';
import { SCHEDULE_FIXTURE } from '../../../layout/src/roadmap/schedule-fixture.ts';
import { frame, withDom } from '../test-dom.ts';
import { renderInitiatives } from './initiatives.ts';
import type { RoadmapSource, Steering } from './source.ts';

withDom();

describe('a part in the middle starts only from the top (VAN-5063)', () => {
  test('Start asks for the whole initiative, and a stop in the middle asks from the top, never for the part alone', () => {
    const asked: [string, string, string | undefined][] = [];
    const el = renderInitiatives({ data: SCHEDULE_FIXTURE, toggle: () => undefined, order: (p, k, up) => void asked.push([p, k, up]) });
    el.querySelector<HTMLButtonElement>('[data-stream="SW-50"] .in-order')!.click();
    el.querySelector<HTMLButtonElement>('.in-stop[data-key="SW-52"]')!.click();
    expect(asked).toEqual([['shop', 'SW-50', undefined], ['shop', 'SW-50', 'SW-52']]);
  });

  test('a stop in the middle sends one order of every part up to it, never the part alone', async () => {
    const { RoadmapSurface } = await import('./surface.ts');
    const handed: (readonly string[])[] = [];
    const steer: Steering = { moveGoal: async () => undefined, handOut: async (_k, _t, goals) => void handed.push(goals), nudge: async () => undefined };
    const src: RoadmapSource = { read: async () => ROADMAP_FIXTURE, one: async () => ROADMAP_FIXTURE, schedule: async () => SCHEDULE_FIXTURE, place: async () => undefined, date: async () => undefined, find: async () => new Set(), steer };
    const s = new RoadmapSurface(src, { look: 'initiatives' });
    document.body.append(s.el);
    await s.load();
    s.el.querySelector<HTMLButtonElement>('.in-stop[data-key="SW-52"]')!.click();
    s.el.querySelector<HTMLButtonElement>('.rm-sheet .in-foot button')!.click();
    await frame();
    expect(handed).toEqual([['SW-51', 'SW-52']]);
    s.el.remove();
  });
});
