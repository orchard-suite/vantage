/**
 * How a read of items is narrowed (VAN-3024): the filters a caller names,
 * and what the caller may see. A list, a count, and a roadmap narrow the
 * same way, so a filter means the same everywhere.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { maybe } from '../db/db.ts';
import { badRequest } from '../http.ts';
import { findItem, visibleWhere, type Reach } from './access.ts';
import { checkScope, ownerOf, scopeSql } from './owner.ts';
import { dueWhere, type DueFilter } from './due.ts';
import { dayOf } from '../day.ts';
import type { ItemState } from './state.ts';

export interface FindQuery {
  readonly kinds?: readonly string[];
  readonly state?: string;
  readonly class?: ItemState['class'];
  /** `me`, or a person's email. */
  readonly holder?: string;
  readonly asker?: string;
  /** `me`, a person's email, or team:<slug>. */
  readonly owner?: string;
  /** A scope's id: the items in it and in every scope under it. */
  readonly scope?: string;
  /** Only items delegated to agents, or only items nobody delegated. */
  readonly delegated?: boolean;
  /** `me`, or a person's email: the items they watch. */
  readonly watcher?: string;
  /** `me`, or a person's email: the items an agent of theirs works now, under a live claim. */
  readonly working?: string;
  /** Only items not done and not parked. */
  readonly open?: boolean;
  /** Only these items, by key. */
  readonly keys?: readonly string[];
  readonly labels?: Readonly<Record<string, string>>;
  readonly parent?: string;
  /** Words in the title, the labels, or the body. */
  readonly q?: string;
  /** Only the items due soon, or only the items overdue, today in the hub's time zone. */
  readonly due?: DueFilter;
  readonly limit?: number;
  readonly offset?: number;
  /** Answer counts by this field instead of rows. */
  readonly countBy?: 'state' | 'class' | 'kind' | 'holder';
}

/**
 * The where clause every read of items narrows by: the query's filters and
 * what the caller may see, over `items i join item_kinds k`, with `$1` the
 * caller's organization. A list, a count, and a roadmap narrow the same way.
 */
export async function itemWhere(ctx: AppContext, p: Principal, q: FindQuery, reach: Reach): Promise<{ where: string[]; params: unknown[] }> {
  const params: unknown[] = [p.orgId];
  const where = ['i.org_id = $1'];
  const add = (sql: (n: number) => string, v: unknown): void => {
    params.push(v);
    where.push(sql(params.length));
  };
  if (q.kinds?.length) add((n) => `k.prefix = any($${n}::text[])`, q.kinds.map((k) => k.toUpperCase()));
  if (q.state) add((n) => `i.state = $${n}`, q.state);
  if (q.class) add((n) => `i.class = $${n}`, q.class);
  const person = async (who: string): Promise<string> => (who === 'me' ? p.userId : (await maybe<{ id: string }>(ctx.db, 'select id from users where org_id = $1 and lower(email) = lower($2)', [p.orgId, who]))?.id ?? '-');
  if (q.holder) add((n) => `i.holders ? $${n}`, await person(q.holder));
  if (q.asker) add((n) => `i.asker_id = $${n}`, await person(q.asker));
  if (q.watcher) add((n) => `i.watchers ? $${n}`, await person(q.watcher));
  if (q.working) add((n) => `(i.claim_user = $${n} and i.claim_agent is not null and i.claim_until > now())`, await person(q.working));
  if (q.open) where.push("i.class not in ('done', 'parked')");
  if (q.keys) add((n) => `i.key = any($${n}::text[])`, [...q.keys]);
  if (q.owner) {
    const o = await ownerOf(ctx.db, p, q.owner).catch(() => undefined);
    add((n) => `i.owner_kind = $${n}`, o?.kind ?? '-');
    add((n) => `i.owner_id = $${n}`, o?.id ?? '-');
  }
  if (q.scope) {
    params.push(await checkScope(ctx.db, p.orgId, q.scope));
    where.push(scopeSql(1, params.length));
  }
  if (q.delegated !== undefined) where.push(q.delegated ? 'i.delegated_by is not null' : 'i.delegated_by is null');
  for (const [name, value] of Object.entries(q.labels ?? {})) {
    if (!/^[a-z][a-z0-9_]*$/.test(name)) throw badRequest(`${name} is not a label name`);
    add((n) => `i.labels ->> '${name}' = $${n}`, value);
  }
  if (q.parent) {
    const parent = await findItem(ctx, p, q.parent, reach);
    add((n) => `i.parent_id = $${n}`, parent.item.id);
  }
  if (q.q?.trim()) add((n) => `i.search @@ plainto_tsquery('english', $${n})`, q.q.trim());
  if (q.due) {
    const d = dueWhere(q.due, params.length + 1, dayOf(), ctx.config.DUE_SOON_DAYS);
    params.push(...d.params);
    where.push(d.sql);
  }
  const vis = visibleWhere(reach, params.length + 1);
  params.push(...vis.params);
  where.push(vis.sql);
  return { where, params };
}
