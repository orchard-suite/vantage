/**
 * A tracker's request on its own clock (VAN-3155 point 18). A mirror writes
 * what happened when it reads it, so the log's times are the reads'. What
 * times a request against its lane's targets reads the tracker's times in
 * their place: when it was opened and closed there, when a stage last moved,
 * and when each comment was written, each by whom the tracker names. A
 * comment by anyone but the asker is the team's word, since only the asker
 * and the desk's own people write on its requests.
 */
import type { TargetEvent } from './targets.ts';

const time = (at: string | undefined, or: number): number => {
  const ms = at === undefined ? NaN : Date.parse(at);
  return Number.isNaN(ms) ? or : ms;
};

/** The events of one request with its tracker's times and people, in the order they happened; a request no tracker brought keeps its own. */
export function trackerCourse(askerId: string, events: readonly TargetEvent[]): readonly TargetEvent[] {
  if (!events.some((e) => e.data.type === 'created' && e.data.imported)) return events;
  /** When each comment was written, by its event's position. */
  const written = new Map<number, number>();
  const out = events.flatMap((e): TargetEvent[] => {
    const d = e.data;
    if (d.type === 'created' && d.imported) {
      const opened = { ...e, at: time(d.imported.opened, e.at), actorId: null };
      if (d.class !== 'done' && d.class !== 'parked') return [opened];
      const closed = time(d.imported.closed ?? d.imported.updated, e.at);
      return [{ ...opened, data: { ...d, class: 'not-started' } }, { ...opened, at: closed, data: { type: 'mirrored', at: new Date(closed).toISOString(), state: d.state, class: d.class } }];
    }
    if (d.type === 'mirrored') return [{ ...e, at: time(d.at, e.at), actorId: null }];
    if (d.type === 'noted' && d.said?.ref !== undefined) {
      written.set(e.position, time(d.said.at, e.at));
      return [{ ...e, at: written.get(e.position)!, actorId: d.said.by, actorKind: 'person', team: d.said.by !== null && d.said.by !== askerId }];
    }
    if (d.type === 'note-audience') return [{ ...e, at: written.get(d.note) ?? e.at }];
    return [e];
  });
  return out.map((e, i) => ({ e, i })).sort((a, b) => a.e.at - b.e.at || a.i - b.i).map(({ e }) => e);
}
