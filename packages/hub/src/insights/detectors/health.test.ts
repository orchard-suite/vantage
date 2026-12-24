/** The roadmap health detectors on fixture facts (VAN-3067): each finds what it names, with its evidence and its act, and leaves a healthy roadmap alone. */
import { describe, expect, test } from 'bun:test';
import type { Facts } from '../detector.ts';
import type { Health, RoadItem, Roadmap, WaitTarget } from '../health.ts';
import { waitOrder } from './wait-order.ts';
import { waitBroken, waitLoops } from './wait-broken.ts';
import { nowUnready } from './now-unready.ts';
import { nowUnordered } from './now-unordered.ts';
import { seamlessRecord } from './seamless-record.ts';

const HEALTHY: Health = { roadmaps: [], seamless: [] };
const facts = (h: Partial<Health>): Facts => ({ today: '2026-12-08', ticketWaits: [], runs: [], spend: [], cameBack: [], waits: [], milestones: [], departures: [], lostStewards: [], stale: [], doubles: [], unused: [], sizes: [], estimates: [], cardMisses: [], health: { ...HEALTHY, ...h }, grades: [], frictionWorse: [] });
const item = (key: string, x: Partial<RoadItem> = {}): RoadItem => ({ key, title: `${key} title`, horizon: 'now', rank: null, size: 'M', parent: 'PLAN-1', parts: 0, last: '2026-12-07', waitsOn: [], ...x });
const wait = (key: string, x: Partial<WaitTarget> = {}): WaitTarget => ({ key, horizon: 'now', rank: null, sameKind: true, state: 'planned', parked: false, open: true, ...x });
const road = (items: RoadItem[], x: Partial<Roadmap> = {}): Roadmap => ({ kind: 'shop/plan', name: 'Plan', scope: 'payments', horizons: ['now', 'next', 'later'], sized: true, outcomes: true, items, ...x });

describe('roadmap health', () => {
  test('a healthy roadmap raises nothing', () => {
    const f = facts({ roadmaps: [road([item('PLAN-2', { rank: 'a' }), item('PLAN-3', { rank: 'b', waitsOn: [wait('PLAN-2', { rank: 'a' })] })])] });
    for (const d of [waitOrder, waitBroken, nowUnready, nowUnordered, seamlessRecord]) expect(d.detect(f)).toEqual([]);
  });

  test('wait-order: an item planned after what waits on it, by horizon or by place, is one finding however many wait', () => {
    const f = facts({
      roadmaps: [
        road([
          item('PLAN-2', { waitsOn: [wait('PLAN-7', { horizon: 'later' })] }),
          item('PLAN-1', { horizon: 'next', waitsOn: [wait('PLAN-7', { horizon: 'later' })] }),
          item('PLAN-3', { rank: 'a', waitsOn: [wait('PLAN-4', { rank: 'b' })] }),
          item('PLAN-5', { horizon: 'later', waitsOn: [wait('PLAN-6', { horizon: 'now' })] }),
          item('PLAN-8', { waitsOn: [wait('PLAN-9', { horizon: 'later', open: false })] }),
        ]),
      ],
    });
    const found = waitOrder.detect(f);
    expect(found.map((x) => x.subject)).toEqual(['PLAN-7 holds work up', 'PLAN-4 holds work up']);
    expect(found.map((x) => x.title)).toEqual(['PLAN-7 is planned after 2 items that wait on it', 'PLAN-4 is planned after an item that waits on it']);
    expect(found[0]!.lead).toBe('They cannot start before PLAN-7. Move PLAN-7 up to now, or move them back to later.');
  });

  test('wait-broken: a loop of waits is one finding, and a wait on a dropped item is another', () => {
    const f = facts({
      roadmaps: [road([item('PLAN-3', { waitsOn: [wait('PLAN-2')] }), item('PLAN-2', { waitsOn: [wait('PLAN-4')] }), item('PLAN-4', { waitsOn: [wait('PLAN-3')] }), item('PLAN-5', { waitsOn: [wait('PLAN-6', { state: 'dropped', parked: true, open: false })] })])],
    });
    expect(waitLoops(f.health.roadmaps)).toEqual([['PLAN-2', 'PLAN-4', 'PLAN-3']]);
    const found = waitBroken.detect(f);
    expect(found.map((x) => x.title)).toEqual(['PLAN-2, PLAN-4, PLAN-3 wait on each other', 'PLAN-5 waits on PLAN-6, which is dropped']);
    expect(found[0]!.evidence.length).toBe(3);
  });

  test('now-unready: an item planned for now with no size, or untouched for a week', () => {
    const f = facts({ roadmaps: [road([item('PLAN-2', { size: null, rank: 'a' }), item('PLAN-3', { last: '2026-11-30', rank: 'b' }), item('PLAN-4', { horizon: 'next', size: null })])] });
    const found = nowUnready.detect(f);
    expect(found.map((x) => x.title)).toEqual(['PLAN-2 is planned for now but has no size', 'PLAN-3 is planned for now but has not changed since 2026-11-30']);
  });

  test('now-unordered: several items in now and none placed, one finding per kind', () => {
    const found = nowUnordered.detect(facts({ roadmaps: [road([item('PLAN-2'), item('PLAN-3'), item('PLAN-4', { horizon: 'next' })])] }));
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ subject: 'shop/plan#now', title: 'Plan has 2 items in now and no order' });
  });

  test('seamless-record: a record filed since the spine that sits on no seam', () => {
    const [x] = seamlessRecord.detect(facts({ seamless: [{ record: 'SHOP-3009', title: 'Buttons are green', status: 'accepted', scope: 'payments', decided: '2026-12-02', spine: 'shop/spine' }] }));
    expect(x).toMatchObject({ subject: 'SHOP-3009', title: "SHOP-3009 is cited nowhere in the program's design" });
    expect(x!.evidence[1]!.address).toBe('shop/spine');
  });
});
