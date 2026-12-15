/**
 * The runs of a person's agents in their day (VAN-5057 point 2): each
 * session or job that acted for them, from its start to its end, or to now
 * while it works, with how it stands. Read from the hub's own runs, so
 * Today draws it before the person's tools answer.
 */
import type { DaySource } from '../activity.ts';
import type { Activity } from '../activity.ts';
import { floorRuns } from '../../floor/read.ts';
import { runHref } from '../../floor/words.ts';
import { recentRuns } from '../../desk/acts.ts';
import { runStand, unrun } from '../../jobs/run-state.ts';

/** The most runs one day draws. */
const RUNS = 60;

export const runsSource: DaySource = {
  name: 'runs',
  live: false,
  kinds: ['run'],
  async read(ctx, p, w) {
    const [runs, jobs] = await Promise.all([floorRuns(ctx, p, { person: p.userId, since: w.start, limit: RUNS }), recentRuns(ctx, p, Math.ceil((Date.now() - w.start.getTime()) / 86_400_000) + 1, RUNS)]);
    const end = Math.min(w.end.getTime(), Date.now());
    // A job's run says only when it fired: it spans to now while it works, and is a mark at its time once done or held back unrun.
    const fired: Activity[] = jobs.flatMap((j) => {
      const at = j.at.getTime();
      const s = runStand(j.state);
      const run: Activity['run'] = s === 'waiting' ? 'waiting' : s === 'working' ? 'working' : s === 'failed' || unrun(s) ? 'stopped' : 'finished';
      const live = run === 'working' || run === 'waiting';
      if (at >= w.end.getTime() || (at < w.start.getTime() && !live)) return [];
      return [{ id: `job:${j.run}`, kind: 'run' as const, at: new Date(Math.max(at, w.start.getTime())).toISOString(), end: new Date(live ? Math.max(at, end) : at).toISOString(), title: j.template, who: [], href: runHref(j.run), run }];
    });
    return {
      activity: [...fired, ...runs.flatMap((r): Activity[] => {
        const from = Math.max(Date.parse(r.started), w.start.getTime());
        // A run that stopped ends at its last act, not when its session was last heard or marked stopped.
        const to = r.state === 'working' ? end : Math.min(Date.parse(r.state === 'stopped' ? (r.last?.at ?? r.ended ?? r.started) : (r.ended ?? r.heard)), w.end.getTime());
        if (from >= w.end.getTime() || to < w.start.getTime()) return [];
        const run = r.state === 'working' ? (r.waits ? 'waiting' : 'working') : r.state;
        return [{ id: `run:${r.id}`, kind: 'run' as const, at: new Date(from).toISOString(), end: new Date(Math.max(from, to)).toISOString(), title: r.agent.name, who: [], ...(r.item ? { key: r.item.key } : {}), href: runHref(r.id), run }];
      })],
    };
  },
};
