/**
 * The schedule of every program at once as an outline (VAN-3180): what
 * Orchestrate's all zoom draws, from epics, programs, and sprints, never
 * from each part. Each program keeps only the cards a builder holds, a
 * person holds, a start is on, the reader is asked about, or a free
 * builder would start next; each epic,
 * each program, and each sprint carries what the rest would have said,
 * worked out here from every card. A program's cards come with its zoom.
 */
import type { ScheduleCard, ScheduleData, ScheduleProgram, StreamStand } from '@vantage/layout';
import { cardGroup, countOf, epicStand, marksOf, waitsOutside, yourKeys } from '@vantage/layout/groups';

type Counts = StreamStand['counts'];
const NONE = (): { you: number; building: number; ready: number; waiting: number } => ({ you: 0, building: 0, ready: 0, waiting: 0 });

/** The schedule with each program's cards cut to the few the all zoom names, and the rest said as counts; the program in view, when one is, keeps every card. */
export function outlineOf(d: ScheduleData, whole?: string): ScheduleData {
  const yours = yourKeys(d);
  const asked = new Set(d.moves.map((m) => m.key));
  const home = new Map<string, string>();
  for (const p of d.programs) {
    for (const k of Object.keys(p.cards)) home.set(k, p.id);
    for (const s of p.streams) home.set(s.key, p.id);
  }
  const sprints: Record<string, ReturnType<typeof NONE>> = {};
  const kept = (c: ScheduleCard): boolean => c.lane !== undefined || c.live !== undefined || c.held === true || c.starting !== undefined || asked.has(c.key);
  const programs = d.programs.map((p): ScheduleProgram => {
    const all = Object.values(p.cards);
    for (const c of all) if (c.plan) (sprints[c.plan] ??= NONE())[cardGroup(c, yours)]++;
    if (p.id === whole) return p;
    const streams = p.streams.map((s) => {
      const e = epicStand(d, p, s, yours);
      const seen = new Set<string>();
      const waits = waitsOutside(d, p, s.key).flatMap((w) => {
        if (seen.has(w.key)) return [];
        seen.add(w.key);
        const at = home.get(w.key);
        return [{ key: w.key, title: w.title ?? w.key, ...(w.url ? { url: w.url } : {}), ...(at ? { program: at } : {}) }];
      });
      const { shipped: _shipped, ...counts } = e.counts;
      const stand: StreamStand = { group: e.group, standing: e.standing, counts, open: e.run.length + e.unread, likely: e.likely, marks: marksOf(e, yours), plans: [...new Set(e.run.flatMap((c) => c.plan ?? []))], waits };
      return { ...s, stand };
    });
    // The next ready card stays too: a free builder's slot offers to start it.
    const next = p.order.map((k) => p.cards[k]).find((c): c is ScheduleCard => !!c && !c.live && !c.held && !c.starting && cardGroup(c, yours) === 'ready');
    const cards = Object.fromEntries(all.filter((c) => kept(c) || c === next).map((c) => [c.key, c]));
    const counts: Counts = countOf(all.map((c) => cardGroup(c, yours)));
    const names = p.names ? Object.fromEntries(Object.entries(p.names).filter(([k]) => Object.values(cards).some((c) => c.waitsOn.includes(k)))) : undefined;
    const { names: _names, ...rest } = p;
    return { ...rest, ...(names && Object.keys(names).length ? { names } : {}), streams, cards, order: p.order.filter((k) => cards[k]), counts };
  });
  return { ...d, programs, outline: true, sprints };
}
