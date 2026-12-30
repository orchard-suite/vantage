/**
 * The reads of the kinds that point at one thing (VAN-5058 point 5,
 * VAN-5059 point 2): an item and a program, each read as the person who
 * opens the dashboard, from its home's own rows. A thing the reader may
 * not see, or that is gone, reads as missing and says so; it never fails
 * the page. The saved queries a person may pin are listed through the
 * catalog's `for=` (VAN-5058 point 8), never with the hub's own reach; a
 * pinned one reads as a panel (VAN-5072).
 */
import { HttpError } from '../http.ts';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { catalogAsk } from '../catalog/setting.ts';
import { catalogCall } from '../catalog/ask.ts';
import { personOf } from '../standards/steward.ts';
import { get } from '../tracking/read.ts';
import { listScopes } from '../scopes/repo.ts';
import { scopeSetting } from '../scopes/setting.ts';
import { lineProse } from '../web/criteria-view.ts';
import type { PinnedItem, TodayProgram, Unread } from '../web/today-model.ts';
import type { WidgetSize } from './kinds.ts';
import { programRow } from './read.ts';

/** How many of a saved query's rows each size of its widget shows. */
export const ORRERY_ROWS: Readonly<Partial<Record<WidgetSize, number>>> = { m: 8, l: 25 };

/** A pinned item as the reader sees it now. */
export async function pinnedItem(ctx: AppContext, p: Principal, key: string, size: WidgetSize): Promise<PinnedItem | Unread> {
  const [got] = await get(ctx, p, [key]);
  if (!got || !('card' in got)) return { missing: got && 'error' in got ? `${key} is not one you can open: ${got.error}` : `${key} is not one you can open` };
  const c = got.card;
  const g = c.goal;
  return {
    key: c.key,
    title: c.title,
    href: `/w/${encodeURIComponent(c.kind.split('/')[0]!)}/work/${encodeURIComponent(c.key)}`,
    kindName: c.kindName,
    state: c.stateText,
    cls: c.class,
    ...(c.turn && c.class !== 'done' && c.class !== 'parked' ? { turn: c.turn } : {}),
    ...(g ? { goal: { progress: g.progress ?? 0, ...(g.pace !== undefined ? { pace: g.pace } : {}), behind: g.behind === true } } : {}),
    ...(size === 'm' && c.criteria?.length ? { criteria: c.criteria.map((x) => ({ line: lineProse(x.md ?? x.text), met: x.tick !== null })) } : {}),
  };
}

/** A pinned program as the reader sees it now: its health and its work. */
export async function pinnedProgram(ctx: AppContext, p: Principal, id: string): Promise<TodayProgram | Unread> {
  const scopes = await listScopes(ctx.dbRead, p.orgId, (await scopeSetting(ctx.dbRead, p.orgId)).source);
  const s = scopes.find((x) => x.id === id && x.kind === 'program');
  if (!s) return { missing: `program ${id} is not one this hub knows` };
  try {
    const { weight: _w, ...row } = await programRow(ctx, p, { id: s.id, name: s.name });
    return row;
  } catch (err) {
    ctx.log.debug('widget.program.unread', { scope: id, error: err as Error });
    return { missing: `${s.name} is not one you can open` };
  }
}

const QuerySchema = z.object({ id: z.string(), title: z.string() }).loose();

/** The saved queries the reader may open in the catalog, as the catalog lists them for them; none where the hub reads no catalog. */
export async function orreryQueries(ctx: AppContext, p: Principal): Promise<{ readonly id: string; readonly title: string }[]> {
  const setting = catalogAsk(ctx.config);
  if (!setting) return [];
  const person = await personOf(ctx.db, p);
  const got = z.object({ queries: z.array(QuerySchema) }).parse(await catalogCall(ctx, p.orgId, setting, 'GET', `/v1/queries?for=${encodeURIComponent(person)}`));
  return got.queries.map((q) => ({ id: q.id, title: q.title }));
}

