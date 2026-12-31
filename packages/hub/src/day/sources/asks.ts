/**
 * The asks that wait on a person (VAN-5057 point 2): each ask in their
 * Inbox at the moment it began to wait on them, with its lane, who asked,
 * and what waits behind it. One from an earlier day is still on the plate,
 * so the day draws it too, at its true time. It reads the hub's own Inbox,
 * so Today draws it before the person's tools answer. An ask cleared since
 * is no longer in the Inbox, and `settled.ts` tells it.
 */
import { agentSays } from '../../auth/agent-shown.ts';
import type { DaySource } from '../activity.ts';
import { deskOf } from '../../desk/held.ts';
import { deskHref } from '../../web/desk-model.ts';

export const asksSource: DaySource = {
  name: 'asks',
  live: false,
  kinds: ['asked'],
  async read(ctx, p, w) {
    const { desk } = await deskOf(ctx, p, (s) => s);
    const to = w.end.getTime();
    return {
      activity: desk.rows.flatMap((r) => {
        const at = Date.parse(r.at);
        if (r.lane === 'start' || r.lane === 'check' || !(at < to)) return [];
        const agent = r.form === 'question' && r.who.kind === 'agent';
        const items = r.holds?.length ?? 0;
        return [{ id: `asked:${r.id}`, kind: 'asked' as const, at: new Date(at).toISOString(), title: r.title, who: r.who.kind === 'hub' ? [] : [r.who.kind === 'agent' && r.who.shown ? agentSays(r.who.shown, r.who.shown.person?.id === p.userId) : r.who.name], key: r.key, href: deskHref('needs', r.id), page: r.keyHref, ...(r.asks ? { asks: r.asks } : {}), lane: r.lane, ...(agent || items ? { behind: { ...(agent ? { agents: 1 } : {}), ...(items ? { items } : {}) } } : {}) }];
      }),
    };
  },
};
