import { describe, expect, test } from 'bun:test';
import type { Activity } from './activity.ts';
import { FOLD, foldDay, topSenders, type GapChapter, type TalkChapter } from './fold.ts';

const at = (hm: string): string => `2026-12-11T${hm}:00.000Z`;
const plus = (hm: string, m: number): string => new Date(Date.parse(at(hm)) + m * 60_000).toISOString();
const mail = (id: string, when: string, from = 'Ada', kind: Activity['kind'] = 'mail-in'): Activity => ({ id, kind, at: when, title: `Subject ${id}`, who: [from] });
const meeting = (id: string, from: string, to: string, kind: Activity['kind'] = 'meeting'): Activity => ({ id, kind, at: at(from), end: at(to), title: `Meeting ${id}`, who: ['Bob', 'Cy'], transcript: 'ready' });
const close = (key: string, when: string): Activity => ({ id: key, kind: 'closed', at: at(when), title: `Item ${key}`, who: [], key });
const NOW = Date.parse(at('15:40'));

describe('the fold', () => {
  test('an empty day has no chapters and counts nothing', () => {
    const f = foldDay([], NOW);
    expect(f.chapters).toEqual([]);
    expect(f.counts).toEqual({ in: 0, owed: 0, out: 0, saidIn: 0, saidOut: 0, talks: 0, talkMinutes: 0, closed: 0, asked: 0, settled: 0, runs: 0, jobs: 0, made: 0, missed: 0, took: 0, callsOwed: 0 });
    expect(f.justEnded).toBeUndefined();
  });

  test('forty mails in an hour fold into one group at its first time', () => {
    const forty = Array.from({ length: 40 }, (_, i) => mail(`m${i}`, plus('08:00', i * 1.4), i % 3 ? 'Gus' : 'Hal'));
    const f = foldDay(forty, NOW);
    expect(f.chapters).toHaveLength(1);
    const ch = f.chapters[0] as GapChapter;
    expect(ch.in).toHaveLength(1);
    expect(ch.in[0]!.folded).toBe(true);
    expect(ch.in[0]!.items).toHaveLength(40);
    expect(ch.in[0]!.at).toBe(at('08:00'));
    expect(topSenders(ch.in[0]!.items)[0]).toEqual(['Gus', 26]);
  });

  test('a run of mail stops at its span, and a short run stays as single rows', () => {
    const steady = Array.from({ length: 8 }, (_, i) => mail(`s${i}`, plus('09:00', i * 15)));
    const ch = foldDay([...steady, mail('x', at('14:00')), mail('y', at('14:10'))], NOW).chapters[0] as GapChapter;
    expect(ch.in.map((g) => [g.folded, g.items.length])).toEqual([[true, 5], [true, 3], [false, 1], [false, 1]]);
    expect(FOLD.mailSpan).toBe(60);
  });

  test('five meetings back to back are one chapter, and what came during joins it', () => {
    const five = [meeting('a', '09:00', '09:30'), meeting('b', '09:30', '10:00'), meeting('c', '10:04', '10:30'), meeting('d', '10:30', '11:00'), meeting('e', '11:05', '11:30', 'call')];
    const f = foldDay([...five, mail('during', at('10:15')), mail('sent', at('10:20'), 'Dee', 'mail-out'), mail('after', at('11:40'))], NOW);
    expect(f.chapters.map((c) => c.kind)).toEqual(['talk', 'gap']);
    const talk = f.chapters[0] as TalkChapter;
    expect(talk.talks.map((t) => t.id)).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect([talk.at, talk.end]).toEqual([at('09:00'), at('11:30')]);
    expect(talk.during.map((d) => d.id)).toEqual(['during', 'sent']);
    expect(f.counts.talkMinutes).toBe(141);
  });

  test('a gap of more than five minutes starts a new chain, and mail before a chain sits in its own chapter', () => {
    const f = foldDay([mail('early', at('08:10')), meeting('a', '09:00', '09:30'), meeting('b', '09:36', '10:00')], NOW);
    expect(f.chapters.map((c) => c.kind)).toEqual(['gap', 'talk', 'talk']);
  });

  test('closes fold when two come within half an hour', () => {
    const ch = foldDay([close('BEA-1', '12:00'), close('BEA-2', '12:20'), close('COM-3', '16:00')], NOW).chapters[0] as GapChapter;
    expect(ch.closed.map((g) => [g.folded, g.items.map((i) => i.key)])).toEqual([[true, ['BEA-1', 'BEA-2']], [false, ['COM-3']]]);
  });

  test('the conversation that ended last before now is just ended, never one still running', () => {
    const f = foldDay([meeting('done', '13:00', '14:00'), meeting('late', '15:00', '15:30'), meeting('now', '15:35', '16:00')], NOW);
    expect(f.justEnded).toBe('late');
  });

  test('asks and runs sit beside the chapters, counted, and never join a chapter of talk', () => {
    const ask = { id: 'q', kind: 'asked' as const, at: at('09:10'), title: 'Pick a cache', who: [], lane: 'answer' as const };
    const run = { id: 'r', kind: 'run' as const, at: at('08:30'), end: at('11:00'), title: 'Builder', who: [], run: 'finished' as const };
    const f = foldDay([meeting('a', '09:00', '09:30'), ask, run], NOW);
    expect(f.chapters.map((c) => c.kind)).toEqual(['talk']);
    expect((f.chapters[0] as TalkChapter).during).toEqual([]);
    expect(f.beside.map((a) => a.id)).toEqual(['r', 'q']);
    expect([f.counts.asked, f.counts.runs]).toEqual([1, 1]);
  });
});
