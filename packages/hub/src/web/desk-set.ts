/**
 * The card of a set (tracking/request-set.ts): requests that share one
 * need, each with the moves its reader may make and the one the agent
 * picked, read as the Inbox draws them. Each request is read as its own
 * card reads it, so a set offers no move that card would not.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Asker } from '../desk/queue.ts';
import type { Stack } from '../desk/stack.ts';
import { stageOf } from '../desk/stage.ts';
import { HttpError } from '../http.ts';
import type { Mine } from '../tracking/mine.ts';
import { workspaceSlug } from '../text/links.ts';
import { findItem } from '../tracking/access.ts';
import { people } from '../tracking/read.ts';
import { NEW_WORK, type RequestSet } from '../tracking/request-set-shape.ts';
import { waits, type Act, type SetItem, type SetView } from './desk-stage-model.ts';

/** A pick moves the request; asking its asker moves nothing, and a move that waits on the item's page cannot be sent from here. */
const isPick = (a: Act): boolean => typeof a.body['to'] === 'string' && !waits(a);

/** The set's card: every request of it that still waits, in the rows' order. */
export async function setView(ctx: AppContext, p: Principal, s: Stack, set: RequestSet, m: Mine): Promise<SetView> {
  const facts = new Map((await ctx.db.query<{ key: string; asker_id: string | null }>('select key, asker_id from items where org_id = $1 and key = any($2::text[])', [p.orgId, s.rows.map((r) => r.key)])).map((r) => [r.key, r.asker_id]));
  const who = await people(ctx, [...facts.values()]);
  const read = await Promise.all(
    s.rows.map(async (row): Promise<SetItem | undefined> => {
      try {
        const { acts } = await stageOf(ctx, p, row, m, [], 'acts');
        const asker = who.get(facts.get(row.key) ?? '');
        return { row: row.id, key: row.key, title: row.title, href: row.href, ...(asker ? { asker } : {}), acts: acts.filter(isPick) };
      } catch (err) {
        // A request that moved since the queue was read, or that the reader may no longer see, left the set.
        if ((err instanceof HttpError && (err.status === 404 || err.status === 403)) || (err instanceof Error && /no longer waits/.test(err.message))) return undefined;
        throw err;
      }
    }),
  );
  const items = read.filter((x) => x !== undefined);
  const by = items.flatMap((i) => i.acts.flatMap((a) => a.needs?.suggestion?.by ?? []))[0];
  const agent: Asker = by ? { kind: 'agent', name: by, live: false } : { kind: 'hub' };
  const kinds = items.flatMap((i) => i.acts.flatMap((a) => a.needs?.inputs.flatMap((x) => (x.kind === 'work' ? [x.kinds] : [])) ?? []))[0] ?? [];
  const work = set.work === undefined ? undefined : await workOf(ctx, p, set.work, set.title);
  return { id: s.id, lane: s.lane, who: agent, need: set.need, ...(work ? { work } : {}), kinds, items };
}

/** The work a set names, as its card says it: new work by its title, an item by its own. */
async function workOf(ctx: AppContext, p: Principal, value: string, title: string | undefined): Promise<NonNullable<SetView['work']>> {
  if (value.startsWith(NEW_WORK)) return { value, title: title ?? '' };
  // Named by its key alone where the reader may not open it, and where it is a ticket in another tracker.
  const f = value.startsWith('ticket:') ? undefined : await findItem(ctx, p, value).catch(() => undefined);
  return f ? { value, title: f.item.title, href: `/w/${encodeURIComponent(await workspaceSlug(ctx, f.item.workspaceId))}/work/${encodeURIComponent(f.item.key)}` } : { value, title: value };
}
