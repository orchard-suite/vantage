/**
 * The asks a person's day brought (VAN-5057 point 2): each ask in their
 * Inbox that began to wait on them within the day, at that moment, with
 * its lane. It reads the hub's own Inbox, so Today draws it before the
 * person's tools answer. An ask cleared since is no longer in the Inbox,
 * and the day no longer draws it: the lane shows what still waits.
 */
import type { DaySource } from '../activity.ts';
import { deskOf } from '../../desk/held.ts';
import { deskHref } from '../../web/desk-model.ts';

export const asksSource: DaySource = {
  name: 'asks',
  live: false,
  kinds: ['asked'],
  async read(ctx, p, w) {
    const { desk } = await deskOf(ctx, p, (s) => s);
    const from = w.start.getTime();
    const to = w.end.getTime();
    return {
      activity: desk.rows.flatMap((r) => {
        const at = Date.parse(r.at);
        if (r.lane === 'start' || r.lane === 'check' || !(at >= from && at < to)) return [];
        return [{ id: `asked:${r.id}`, kind: 'asked' as const, at: new Date(at).toISOString(), title: r.title, who: [], key: r.key, href: deskHref('needs', r.id), lane: r.lane }];
      }),
    };
  },
};
