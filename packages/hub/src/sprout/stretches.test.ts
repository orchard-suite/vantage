import { describe, expect, test } from 'bun:test';
import { foldedLane, type Stretch } from '@vantage/layout/folded-lane';
import { foldStretches, type WorkFacts, type WorkMark } from './stretches.ts';

const HOUR = 60;
const at = (minute: number): number => Date.UTC(2026, 11, 7, 12, minute);
const iso = (minute: number): string => new Date(at(minute)).toISOString();
const mark = (minute: number, kind: WorkMark['kind'], more: Partial<WorkMark> = {}): WorkMark => ({ chat: 'a', at: at(minute), kind, ...more });
const fold = (marks: WorkMark[], more: Partial<WorkFacts> = {}): Stretch[] =>
  foldStretches({ chats: [{ id: 'a', own: true, working: false, last: at(0) }], marks, steps: [], waits: [], open: true, long: 100, now: at(10 * HOUR), ...more });
const shape = (all: readonly Stretch[]) => all.map((s) => [s.from, s.to, s.restarts, s.then?.[0]?.on, s.then?.at(-1)?.to]);

describe("a builder's work, folded into stretches", () => {
  test('a turn a limit cut short, which the hub started again, splits one stretch in two', () => {
    const cut = [mark(0, 'turn.started'), mark(60, 'turn.ended', { cut: true }), mark(64, 'sent', { hub: true }), mark(64, 'turn.started'), mark(90, 'turn.ended')];
    expect(shape(fold(cut, { open: false }))).toEqual([[iso(0), iso(90), 1, undefined, undefined]]);
    // A person who wrote in between started a new one.
    expect(fold(cut.map((m) => (m.kind === 'sent' ? { ...m, hub: false } : m)), { open: false })).toHaveLength(2);
  });

  test('a wait is blamed on the wrong one: the reader, another person, other work, or nobody', () => {
    const asked = [mark(0, 'turn.started'), mark(30, 'ask', { ref: 'q' }), mark(31, 'turn.ended'), mark(300, 'ask.answered', { ref: 'q' }), mark(300, 'turn.started'), mark(330, 'turn.ended')];
    expect(shape(fold(asked, { open: false }))).toEqual([[iso(0), iso(30), undefined, 'you', iso(300)], [iso(300), iso(330), undefined, undefined, undefined]]);
    expect(fold(asked, { open: false, chats: [{ id: 'a', own: false, working: false, last: at(0) }] })[0]!.then?.[0]?.on).toBe('person');
    const idle = [mark(0, 'turn.started'), mark(30, 'turn.ended')];
    expect(fold(idle, { waits: [{ from: at(31), on: 'work' }] })[0]!.then).toEqual([{ from: iso(30), on: 'work' }]);
    // What it waited on changed part way: each is a wait of its own, never the longer one for both.
    expect(fold(idle, { waits: [{ from: at(30), to: at(50), on: 'you' }, { from: at(50), on: 'work' }] })[0]!.then).toEqual([{ from: iso(30), to: iso(50), on: 'you' }, { from: iso(50), on: 'work' }]);
    expect(fold(idle)[0]!.then?.[0]?.on).toBe('rest');
  });

  test('a short job ends the stretch, hours on a long one count as worked, or a turn whose end was lost runs forever', () => {
    const job = [mark(0, 'turn.started'), mark(10, 'task.started', { ref: 't' }), mark(12, 'turn.ended')];
    expect(shape(fold(job, { now: at(20) }))).toEqual([[iso(0), undefined, undefined, undefined, undefined]]);
    expect(shape(fold(job, { now: at(200) }))).toEqual([[iso(0), iso(12), undefined, 'job', undefined]]);
    const back = [...job, mark(200, 'task.ended', { ref: 't' }), mark(200, 'turn.started'), mark(210, 'turn.ended')];
    expect(shape(fold(back, { open: false }))).toEqual([[iso(0), iso(12), undefined, 'job', iso(200)], [iso(200), iso(210), undefined, undefined, undefined]]);
    expect(shape(fold([mark(0, 'turn.started')], { open: false, chats: [{ id: 'a', own: true, working: false, last: at(20) }] }))).toEqual([[iso(0), iso(20), undefined, undefined, undefined]]);
  });

  test('a stretch is long from the step that passed the line', () => {
    const [s] = fold([mark(0, 'turn.started'), mark(20, 'turn.ended')], { open: false, steps: [[at(1) / 60_000, 80], [at(12) / 60_000, 30]] });
    expect([s!.long, s!.steps.reduce((a, b) => a + b, 0)]).toEqual([iso(12), 110]);
  });

  test('a lane with more stretches than fit runs past its width', () => {
    const many = Array.from({ length: 60 }, (_, i): Stretch => ({ from: iso(i * 100), to: iso(i * 100 + 20), steps: [3, 0, 9, 1], then: [{ from: iso(i * 100 + 20), to: iso(i * 100 + 100), on: 'you' }] }));
    for (const [width, all] of [[320, many], [700, many], [320, many.slice(0, 3)], [60, many.slice(0, 1)]] as const) {
      const lane = foldedLane(all, { width, gap: 74, now: at(0) });
      const ends = [...lane.stretches, ...lane.pauses].map((s) => s.left + s.width);
      expect(Math.max(...ends)).toBeLessThanOrEqual(width + 0.5);
      expect(lane.stretches.length).toBeGreaterThan(0);
    }
  });
});
