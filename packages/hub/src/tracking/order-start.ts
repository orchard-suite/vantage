/**
 * Start, from an item's page (ORC-1025): a person orders the item in a
 * browser. The item becomes the last goal of their open order for its
 * program at that seat, or a new order opens with it. On their machine,
 * the order wakes the standing conversation they named for the program
 * (standing-run.ts), which opens the worker; with none named, Start says
 * so and offers the agent templates the item may be handed to.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { maybe } from '../db/db.ts';
import { badRequest, forbidden } from '../http.ts';
import { offerFor } from '../catalog/templates.ts';
import { findItem, type Found } from './access.ts';
import { isOwner } from './owner.ts';
import { isOrder, MACHINE } from './order.ts';
import { OPEN_ORDER } from './order-measures.ts';
import { standingWords, type Standing } from './standing-run.ts';
import type { Seat } from './wake-shape.ts';
import { link, put, type WriteAnswer } from './write.ts';

/** What Start offers on an item's page: the machine whose standing conversation it wakes, or, with none, the templates it may run on. */
export interface StartOffer {
  /** The standing conversation's machine, in words; absent when the person named none for the item's program. */
  readonly machine?: string;
  /** The agent templates the item may run on instead, by name and title. */
  readonly templates: readonly { readonly name: string; readonly title: string }[];
  /** The program it orders the item for. */
  readonly scope: string;
}

/** Where the item stands for an order of the reader's: its program (the scope it serves, or its workspace's), the open order of theirs it is already a goal of, and the conversation they named for that program. One statement, as the item page reads it. */
interface Footing {
  readonly scope: string | null;
  readonly inOrder: string | null;
  readonly standing?: Standing;
}

async function footingOf(ctx: AppContext, p: Principal, f: Found): Promise<Footing> {
  const r = await maybe<{ scope: string | null; in_order: string | null; run: string | null; seat: Seat | null }>(
    ctx.db,
    `with at as (select coalesce($4::text, (select w.scope from workspaces w where w.id = $5)) as scope)
     select at.scope,
            (select o.key from items o join item_kinds k on k.id = o.kind_id join item_links l on l.item_id = o.id and l.rel = 'waits-on' and l.target = $3
              where o.org_id = $1 and o.owner_kind = 'user' and o.owner_id = $2 and ${OPEN_ORDER} limit 1) as in_order,
            s.run_id as run, r.seat
       from at left join standing_runs s on s.org_id = $1 and s.user_id = $2 and s.scope_id = at.scope
               left join runs r on r.org_id = s.org_id and r.id = s.run_id`,
    [p.orgId, p.userId, f.item.id, f.item.scope, f.item.workspaceId],
  );
  const machine = r?.seat?.machine;
  return { scope: r?.scope ?? null, inOrder: r?.in_order ?? null, ...(r?.run && machine ? { standing: { run: r.run, seat: { ...r.seat!, machine } } } : {}) };
}

/** Why the reader may not order the item now, if they may not: only its owner orders it, open, not an order itself, and not already a goal of an open order of theirs. */
function barred(p: Principal, f: Found): string | undefined {
  if (isOrder(f.kind.definition)) return 'an order is not a goal of an order';
  if (f.item.class === 'done' || f.item.class === 'parked') return `${f.item.key} is closed`;
  if (!isOwner(f.item.owner, p)) return `only ${f.item.key}'s owner orders it`;
  if (f.locked || f.managed || f.bundled) return `${f.item.key} is read only here`;
  return undefined;
}

/** What Start offers the reader on the item's page, given the templates the page already read for it; none when they may not order it. */
export async function startOffer(ctx: AppContext, p: Principal, f: Found, offered: readonly { readonly name: string; readonly title: string }[]): Promise<StartOffer | undefined> {
  if (p.module || barred(p, f)) return undefined;
  const at = await footingOf(ctx, p, f);
  if (!at.scope || at.inOrder) return undefined;
  if (at.standing) return { machine: standingWords(at.standing), templates: [], scope: at.scope };
  return { templates: offered.map((t) => ({ name: t.name, title: t.title })), scope: at.scope };
}

/** What a person does before Start runs on their machine: name a conversation there for the program. */
export const standingAsk = (scope: string): string => `No conversation on your machine stands for ${scope} yet. In the one you want, say it stands for ${scope}.`;

/** The words Start says when the person named no standing conversation for the program: what to do, and the templates it may run on instead. */
export function noStanding(scope: string, templates: readonly string[]): string {
  return `${standingAsk(scope)} ${templates.length ? `Or run it on an agent template: ${templates.join(', ')}.` : 'No agent template takes this item either.'}`;
}

/**
 * Orders the item for the reader: the last goal of their open order for
 * its program at that seat, or the first of a new one. The seat is
 * `machine` (the default), which needs a standing conversation, or an
 * agent template the item offers. Sent twice with one key, it lands once.
 */
export async function startFromPage(ctx: AppContext, p: Principal, ref: string, seat: string | undefined, key: string): Promise<WriteAnswer> {
  const f = await findItem(ctx, p, ref);
  const why = barred(p, f);
  if (why) throw (why.startsWith('only') ? forbidden(why) : badRequest(why));
  const { scope, inOrder, standing: named } = await footingOf(ctx, p, f);
  if (inOrder) throw badRequest(`${f.item.key} is already a goal of your order ${inOrder}`);
  if (!scope) throw badRequest(`${f.item.key} serves no program, so no order of yours is for it; give it a scope first`);
  const at = seat?.trim() || MACHINE;
  const standing = at === MACHINE ? named : undefined;
  if (at === MACHINE) {
    if (!standing) throw badRequest(noStanding(scope, ((await offerFor(ctx, p, f.item))?.templates ?? []).map((t) => t.name)));
  } else if (!((await offerFor(ctx, p, f.item))?.templates ?? []).some((t) => t.name === at)) {
    throw badRequest(`no agent template ${at} takes ${f.item.key}; ${f.item.key}#templates lists the ones it offers`);
  }
  const open = await maybe<{ key: string }>(
    ctx.db,
    `select o.key from items o join item_kinds k on k.id = o.kind_id
      where o.org_id = $1 and o.owner_kind = 'user' and o.owner_id = $2 and o.scope = $3 and ${OPEN_ORDER} and coalesce(nullif(trim(o.labels ->> 'seat'), ''), $5) = $4
      order by o.created_at desc limit 1`,
    [p.orgId, p.userId, scope, at, MACHINE],
  );
  const order = open?.key ?? (await opened(ctx, p, f, scope, at, key));
  const linked = await link(ctx, p, order, { rel: 'waits-on', target: f.item.key }, `${key}:goal`);
  const where = standing ? `it wakes your conversation (${standingWords(standing)})` : `it runs on ${at}`;
  ctx.log.info('order.started-from-page', { item: f.item.key, order, seat: at, opened: !open, status: linked.status });
  return { status: linked.status, key: order, line: `${f.item.key} is the last goal of ${open ? 'your order' : 'a new order'} ${order}; ${where}` };
}

/** A new order for the program, filed in the item's space when that space keeps orders, else in the person's own. */
async function opened(ctx: AppContext, p: Principal, f: Found, scope: string, seat: string, key: string): Promise<string> {
  const spaces = await ctx.db.query<{ slug: string }>(
    `select slug from workspaces where disabled_at is null and ((id = $1 and kind in ('personal', 'team')) or (org_id = $2 and kind = 'personal' and owner_user_id = $3)) order by (id = $1) desc`,
    [f.item.workspaceId, p.orgId, p.userId],
  );
  const scopeName = (await maybe<{ name: string }>(ctx.db, 'select name from scopes where org_id = $1 and id = $2', [p.orgId, scope]))?.name ?? scope;
  let last: unknown;
  for (const s of spaces) {
    try {
      const made = await put(ctx, p, { kind: `${s.slug}/orders`, title: `${scopeName}, started from its pages`, scope, labels: { seat } }, `${key}:order`);
      return made.key;
    } catch (err) {
      last = err;
    }
  }
  throw last ?? badRequest('you keep no space an order can be filed in');
}
