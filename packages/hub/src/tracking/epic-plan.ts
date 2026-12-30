/**
 * The plan an epic's start runs (VAN-3211). A person's Start on an epic is
 * a start of all its open work, so that work runs as a plan: it has a
 * place that shows how it goes, and a review when all of it is done
 * (VAN-3135). A start of one item makes no plan.
 *
 * Which plan. A part in a plan that runs stays there. The rest go in the
 * starter's own open plan for the epic, one filled from it or that holds
 * nothing but its parts, and with none, in a new one named as the epic is.
 * It is made in the epic's space where the starter writes that, else in
 * their own. A draft that also holds other work is never run for them:
 * the epic's parts leave it. A running plan takes work only from its
 * owner's own hand, so what an agent starts for them later gets a plan of
 * its own.
 *
 * The plan is filled as a draft and then run in the act that gives the
 * parts their goes, so a start cut short leaves a draft that the next
 * start of the epic finds and runs. Work the starter may start and may
 * not plan, since they do not write its space, starts outside it: a plan
 * never holds up a start.
 */
import type { AppContext } from '../context.ts';
import { accessibleWorkspaces } from '../authz.ts';
import { isAgent, type Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { isMine } from '../web/library.ts';
import type { EpicPart } from './epic-work.ts';
import { lockItems } from './feed.ts';
import { membersOf, namedBy } from './gate.ts';
import { kindById } from './kinds.ts';
import { isPlan } from './plans.ts';
import { kindToFile } from './projects.ts';
import type { ItemState } from './state.ts';
import { append, stateById } from './store.ts';
import { actorOf, put } from './write.ts';
import { ASIDE } from './zoom-read.ts';

/** What a plan filled from an epic says it was filled from. */
const fromEpic = (epic: string): string => `epic:${epic}`;

/** The starter's open plan for the epic, by key: the one that holds the most of what starts, and of those one that runs. */
async function ownPlan(db: Db, p: Principal, epic: ItemState, starts: readonly string[], runs: boolean): Promise<string | undefined> {
  const row = await maybe<{ key: string }>(
    db,
    `select i.key from items i join item_kinds k on k.id = i.kind_id
      where i.org_id = $1 and k.root = 'plan' and i.owner_kind = 'user' and i.owner_id = $2 and not ${ASIDE}
        and (i.class = 'not-started' or ($6 and i.class = 'in-progress'))
        and (i.labels ->> 'from' = $3 or (exists (select 1 from items x where x.plan_id = i.id) and not exists (select 1 from items x where x.plan_id = i.id and x.parent_id is distinct from $4)))
      order by (select count(*) from items x where x.plan_id = i.id and x.id = any($5::text[])) desc, i.class = 'in-progress' desc, i.key limit 1`,
    [p.orgId, p.userId, fromEpic(epic.key), epic.id, [...starts], runs],
  );
  return row?.key;
}

/** Makes the epic's plan, empty; none when the starter has no space to keep one in. */
async function newPlan(ctx: AppContext, p: Principal, epic: ItemState, key: string | undefined): Promise<string | undefined> {
  const writes = (await accessibleWorkspaces(ctx.db, p)).filter((w) => w.role === 'author');
  for (const space of [writes.find((w) => w.id === epic.workspaceId), writes.find((w) => isMine(w, p.userId))]) {
    const list = space && (await kindToFile(ctx, p, `${space.slug}/plans`));
    if (list && isPlan(list.definition)) return (await put(ctx, p, { kind: list.address, title: epic.title, labels: { from: fromEpic(epic.key) }, owner: 'me', byHub: true }, key ? `${key}:plan` : undefined)).key;
  }
  return undefined;
}

/** Puts an epic's parts that no running plan holds in its plan, in the epic's order; answers the plan's id, for the start to run, or none when no part of it needs one. */
export async function planEpic(ctx: AppContext, p: Principal, epic: ItemState, parts: readonly EpicPart[], key: string | undefined): Promise<string | undefined> {
  const writes = (await accessibleWorkspaces(ctx.db, p)).filter((w) => w.role === 'author').map((w) => w.id);
  const loose = new Set(
    (
      await ctx.db.query<{ id: string }>("select x.id from items x left join items pl on pl.id = x.plan_id where x.id = any($1::text[]) and x.workspace_id = any($2::text[]) and pl.class is distinct from 'in-progress'", [parts.map((w) => w.id), writes])
    ).map((r) => r.id),
  );
  const joins = parts.filter((w) => loose.has(w.id));
  const starts = joins.filter((w) => !w.carried).map((w) => w.id);
  if (!starts.length) return undefined;
  const plan = (await ownPlan(ctx.db, p, epic, starts, !isAgent(p))) ?? (await newPlan(ctx, p, epic, key));
  if (!plan) return undefined;
  let landed = 0;
  for (const w of joins) {
    try {
      await put(ctx, p, { item: w.key, plan }, key ? `${key}:plan:${w.key}` : undefined);
      landed++;
    } catch (err) {
      ctx.log.info('start.plan.refused', { item: w.key, plan, error: err as Error });
    }
  }
  return landed ? (await maybe<{ id: string }>(ctx.db, 'select id from items where org_id = $1 and key = $2', [p.orgId, plan]))?.id : undefined;
}

/** Runs the epic's plan in the start's own act, as whoever started the epic: their Start is the word that runs it. Nothing when it runs already. */
export async function runEpicPlan(tx: Db, p: Principal, planId: string, epic: ItemState): Promise<ItemState | undefined> {
  await lockItems(tx, [planId]);
  const s = await stateById(tx, planId, true);
  const kind = s && (await kindById(tx, s.kindId));
  if (!s || !kind || s.class !== 'not-started') return s;
  const to = kind.definition.moves.find((m) => m.from === s.state && kind.definition.states.find((x) => x.id === m.to)?.class === 'in-progress')?.to;
  if (!to) return s;
  const members = await membersOf(tx, p.orgId, kind.definition);
  const note = `Started with its epic, ${epic.key} (${epic.title}).`;
  return append(tx, { orgId: p.orgId, itemId: s.id, before: s, data: { type: 'moved', from: s.state, to, class: 'in-progress', note }, actor: actorOf(p), key: undefined, answer: `${s.key} runs: ${note}`, named: (x) => namedBy(kind.definition, x, members) });
}
