/**
 * The open work under a waiting revision (VAN-0025, VAN-3087): the check on
 * the marks its writer sends with it, made when it is proposed so a wrong
 * one never reaches its ruler, and what accepting it does to each item, as
 * the ruler's card and the record's page say it before anyone accepts.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { accessibleWorkspaces } from '../authz.ts';
import { badRequest } from '../http.ts';
import { itemLink } from '../text/links.ts';
import type { Marks } from './footing.ts';
import { MOVED_MAX } from './footing-read.ts';
import { heldBy } from './held.ts';
import { ITEM_GROUND } from './sql-rules.ts';
import { shakenBy, writableOf, type Shaken } from './shaken.ts';

interface Changed {
  readonly id: string;
  readonly ref: string;
}

/** What accepting a revision does to an item: it stays as it is, it goes back to be planned, or it keeps its place and its owner checks it. */
export type Fate = 'stays' | 'planned' | 'owner';

export interface RulingWork {
  readonly items: readonly { readonly key: string; readonly title: string; readonly url: string; readonly fate: Fate }[];
  /** How many more sit in spaces the reader cannot open. */
  readonly hidden: number;
}

/** The fate as a person reads it beside the item. */
export const FATE_TEXT: Readonly<Record<Fate, string>> = { stays: 'stays as it is', planned: 'goes back to be planned', owner: 'its owner checks it' };

/** Every open item a change to the record reaches: what was approved against it, what rests on it, and what is out of date already. */
async function workUnder(ctx: AppContext, orgId: string, record: Changed): Promise<Shaken[]> {
  const moved = await shakenBy(ctx, orgId, [{ kind: 'record', id: record.id, ref: record.ref, changes: true, accepts: false, planned: true }]);
  const seen = new Set(moved.map((s) => s.id));
  const rests = await ctx.db.query<{ id: string; key: string; title: string; slug: string; ws: string }>(
    `select i.id, i.key, i.title, w.slug, w.id as ws from ${ITEM_GROUND} g join items i on i.id = g.item_id join workspaces w on w.id = i.workspace_id
      where g.record_id = $2 and i.org_id = $1 and i.class not in ('done', 'parked') order by i.number, i.key`,
    [orgId, record.id],
  );
  return [...moved, ...rests.filter((r) => !seen.has(r.id)).map((r) => ({ id: r.id, key: r.key, title: r.title, ws: r.ws, url: itemLink(ctx, r.slug, r.key), pinned: true }))];
}

/** Refuses a proposed revision whose marks name work that does not rest on the record, or that its writer may not write. */
export async function checkRevisionMarks(ctx: AppContext, p: Principal, record: Changed, marks: Marks | undefined): Promise<void> {
  const given = Object.keys(marks ?? {});
  if (!given.length) return;
  const mine = await writableOf(ctx, p, await workUnder(ctx, p.orgId, record));
  const keys = new Set(mine.map((s) => s.key));
  const stray = given.filter((k) => !keys.has(k));
  if (!stray.length) return;
  const named = mine.slice(0, MOVED_MAX).map((s) => `${s.key} ${s.title} ${s.url}`);
  const more = mine.length > MOVED_MAX ? `; ${mine.length - MOVED_MAX} more: vantage_outline {"address": "?rests-on: ${record.ref} state: open"}` : '';
  throw badRequest(`touches names ${stray.join(', ')}, which this revision of ${record.ref} leaves standing: no open item you write by that name rests on ${record.ref}. ${mine.length ? `Mark only what rests on it: ${named.join('; ')}${more}` : `Nothing you write rests on it, so send the revision with no touches`}`);
}

/** What accepting the record's waiting revision does to each open item under it, with the reader as the one who accepts. */
export async function workOfRevision(ctx: AppContext, p: Principal, record: Changed, marks: Marks | undefined): Promise<RulingWork> {
  const [all, held, spaces] = await Promise.all([workUnder(ctx, p.orgId, record), heldBy(ctx, ctx.db, p.orgId, `record:${record.id}`), accessibleWorkspaces(ctx.db, p)]);
  const open = new Set(spaces.map((w) => w.id));
  const seen = all.filter((s) => open.has(s.ws));
  const holds = new Set(held.map((s) => s.id));
  const back = new Map((await writableOf(ctx, p, seen)).map((s) => [s.id, s.back]));
  const fate = (s: Shaken): Fate => {
    if (holds.has(s.id)) return back.get(s.id) ? 'planned' : 'owner';
    // Work nobody marked and nothing holds goes out of date when it was approved against the record; planned work does not.
    return !s.pinned || (marks?.[s.key] === 'holds' && back.has(s.id)) ? 'stays' : 'owner';
  };
  return { items: seen.map((s) => ({ key: s.key, title: s.title, url: s.url, fate: fate(s) })), hidden: all.length - seen.length };
}
