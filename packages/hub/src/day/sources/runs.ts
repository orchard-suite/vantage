/**
 * What a person's agents did in their day (VAN-5057 point 2): each item
 * their runs worked as one piece, from its first run to its last or to now
 * while one works, with its big moments and how it ended; and each job
 * that ran for them, as a tick at its time. A session on no item is no
 * piece: how busy it was shows on the pulse. Read from the hub's own runs,
 * so Today draws it before the person's tools answer.
 */
import type { DaySource } from '../activity.ts';
import type { Activity } from '../activity.ts';
import { floorRuns } from '../../floor/read.ts';
import { runHref } from '../../floor/words.ts';
import { laneRunOf, momentsOf, piecesOf } from '../../floor/lane.ts';
import { recentRuns } from '../../desk/acts.ts';
import { runStand, unrun } from '../../jobs/run-state.ts';

/** The most runs one day reads. */
const RUNS = 120;

/** How a job's run stands on the day: one that waits its turn is under way, and only one that waits on a person's word waits. */
function jobStand(state: string): NonNullable<Activity['run']> {
  const s = runStand(state);
  if (s === 'waiting') return state.toLowerCase().startsWith('awaiting') ? 'waiting' : 'working';
  return s === 'working' ? 'working' : s === 'failed' || unrun(s) ? 'stopped' : 'finished';
}

export const runsSource: DaySource = {
  name: 'runs',
  live: false,
  kinds: ['run'],
  async read(ctx, p, w) {
    const window = { start: w.start.getTime(), end: w.end.getTime() };
    const [runs, jobs] = await Promise.all([floorRuns(ctx, p, { person: p.userId, since: w.start, limit: RUNS }), recentRuns(ctx, p, Math.ceil((Date.now() - window.start) / 86_400_000) + 1, RUNS)]);
    const end = Math.min(window.end, Date.now());
    // A job's run says only when it fired: it spans to now while it works, and is a mark at its time once done or held back unrun.
    const fired: Activity[] = jobs.flatMap((j) => {
      const at = j.at.getTime();
      const run = jobStand(j.state);
      const live = run === 'working' || run === 'waiting';
      if (at >= window.end || (at < window.start && !live)) return [];
      return [{ id: `job:${j.run}`, kind: 'run' as const, job: true, at: new Date(Math.max(at, window.start)).toISOString(), end: new Date(live ? Math.max(at, end) : at).toISOString(), title: j.template, who: [], href: runHref(j.run), run }];
    });
    const told = new Set(jobs.map((j) => j.run));
    const routine = runs.filter((r) => r.job === 'routine');
    const worked = runs.filter((r) => r.job !== 'routine');
    const ticks = routine.flatMap((r): Activity[] => {
      const lane = told.has(r.id) ? null : laneRunOf(r, window);
      return lane ? [{ id: lane.id, kind: 'run', job: true, at: lane.start, end: lane.end, title: r.name, who: [], ...(lane.href ? { href: lane.href } : {}), run: lane.state }] : [];
    });
    const pieces = piecesOf(worked, await momentsOf(ctx.dbRead, p.orgId, worked, window), window);
    return {
      activity: [
        ...fired,
        ...ticks,
        ...pieces.map(({ id, title, key, href, state, start, end: to, ...piece }): Activity => ({ id, kind: 'run', at: start, end: to, title, who: [], ...(key ? { key } : {}), ...(href ? { href } : {}), run: state, piece })),
      ],
    };
  },
};
