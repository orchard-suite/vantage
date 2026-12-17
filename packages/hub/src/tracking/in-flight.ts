/**
 * The rule of VAN-3201 run over what is already on a hub, by the hub as
 * itself. An unknown moves into the normal work or to-do of whoever must
 * answer it, keeping its key, title, history, and what waits on it: one
 * answered by talking or an errand becomes a task, one answered by
 * research or a prototype becomes work on the work list. An emptied
 * unknown kind goes. A follow-up that says the person owes something is a
 * task, and moves to their Tasks. A watch whose check day passed with no
 * move since leaves the agent watchlist, with a note. A space that lacks
 * its Tasks or Work list gets it first, as every space does.
 * Every step is one event through the store; nothing is deleted but an
 * empty kind. Each worker of a release runs it as it starts, and the
 * maintenance pass drops stale watches between releases. What it cannot
 * move yet (no list to move to, a parent that takes no such part) it
 * leaves, logs, and tries at the next start.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { audit } from '../audit.ts';
import { dayOf } from '../day.ts';
import { append, HUB, stateById } from './store.ts';
import { itemTransaction, lockItems } from './feed.ts';
import { membersOf, namedBy } from './gate.ts';
import { kindsIn, takesPart, type KindRow } from './kinds.ts';
import { listsFor, taskKindIn, workKindIn } from './projects.ts';
import { stateIn } from './rekind.ts';
import { registerKind } from './register.ts';

/** How an unknown is answered, by its `by` label: these two by a person's own hand, so they land on a to-do. */
const BY_HAND = new Set(['talk', 'errand']);

export interface Settled {
  readonly unknowns: number;
  readonly owed: number;
  readonly dropped: number;
  readonly kinds: number;
  readonly labels: number;
  readonly left: number;
}

/** What one move came to: moved, already there (another worker of the release moved it first), or left for the next start. */
type Moved = 'moved' | 'there' | 'left';

/** Moves one item to another kind of its space, as the hub. */
async function moveTo(tx: Db, orgId: string, itemId: string, to: KindRow, why: string): Promise<Moved> {
  await lockItems(tx, [itemId]);
  const s = await stateById(tx, itemId, true);
  if (!s || s.kindId === to.id) return 'there';
  const parent = s.links.find((l) => l.rel === 'part-of')?.target;
  if (parent) {
    const pk = await maybe<Pick<KindRow, 'definition'>>(tx, 'select k.definition from items i join item_kinds k on k.id = i.kind_id where i.id = $1', [parent]);
    if (pk && !takesPart(pk, to)) return 'left';
  }
  const at = stateIn(to, s.state, s.class);
  const members = await membersOf(tx, orgId, to.definition);
  await append(tx, { orgId, itemId: s.id, before: s, data: { type: 'rekinded', kindId: to.id, from: s.kindId, state: at.id, class: at.class }, actor: HUB, key: undefined, answer: `${s.key} is now ${to.definition.name}: ${why}`, named: (x) => namedBy(to.definition, x, members) });
  return 'moved';
}

/** Gives each space the rows sit in the lists the hub gives every space, so an item has a Tasks and a Work list to move to. */
async function listed(ctx: AppContext, rows: readonly { readonly workspace_id: string }[]): Promise<void> {
  for (const id of new Set(rows.map((r) => r.workspace_id))) await listsFor(ctx, id);
}

/** Each open or closed unknown into its space's to-do or work list. */
async function moveUnknowns(ctx: AppContext): Promise<{ moved: number; left: number }> {
  const rows = await ctx.db.query<{ id: string; org_id: string; workspace_id: string; by: string | null }>(
    "select i.id, i.org_id, i.workspace_id, i.labels ->> 'by' as by from item_rows i join item_kinds k on k.id = i.kind_id where k.root = 'unknown' order by i.org_id, i.key",
  );
  let moved = 0;
  let left = 0;
  await listed(ctx, rows);
  for (const r of rows) {
    const ok = await itemTransaction(ctx.db, async (tx) => {
      const kinds = await kindsIn(tx, r.org_id, [r.workspace_id]);
      const hand = r.by !== null && BY_HAND.has(r.by);
      const to = hand ? taskKindIn(kinds) : (workKindIn(kinds) ?? taskKindIn(kinds));
      return to ? moveTo(tx, r.org_id, r.id, to, hand ? 'a question its owner answers by hand is on their to-do (VAN-3201)' : 'a question answered by research or a prototype is work (VAN-3201)') : 'left';
    });
    if (ok === 'moved') moved++;
    else if (ok === 'left') left++;
  }
  return { moved, left };
}

/** Each follow-up that says the person owes something, to their Tasks. */
async function moveOwed(ctx: AppContext): Promise<{ moved: number; left: number }> {
  const rows = await ctx.db.query<{ id: string; org_id: string; workspace_id: string }>(
    "select i.id, i.org_id, i.workspace_id from items i join item_kinds k on k.id = i.kind_id where k.root = 'follow-up' and i.labels ->> 'way' = 'owe' order by i.org_id, i.key",
  );
  let moved = 0;
  let left = 0;
  await listed(ctx, rows);
  for (const r of rows) {
    const ok = await itemTransaction(ctx.db, async (tx) => {
      const to = taskKindIn(await kindsIn(tx, r.org_id, [r.workspace_id]));
      return to ? moveTo(tx, r.org_id, r.id, to, 'what you owe is a task, not a watch your agents keep (VAN-3201)') : 'left';
    });
    if (ok === 'moved') moved++;
    else if (ok === 'left') left++;
  }
  return { moved, left };
}

/** Drops each open watch whose check day passed with no move since, with the note that says why. Answers how many it dropped. */
export async function dropStaleWatches(ctx: AppContext, orgId?: string, today = dayOf()): Promise<number> {
  const rows = await ctx.db.query<{ id: string; org_id: string; due: string }>(
    `select i.id, i.org_id, i.labels ->> 'due' as due from items i join item_kinds k on k.id = i.kind_id
      where k.root = 'follow-up' and i.class = 'not-started' and i.labels ->> 'due' ~ '^\\d{4}-\\d{2}-\\d{2}$' and (i.labels ->> 'due')::date < $1::date
        and not exists (select 1 from item_events e where e.item_id = i.id and e.at >= (i.labels ->> 'due')::date) and ($2::text is null or i.org_id = $2)
      order by i.org_id, i.key`,
    [today, orgId ?? null],
  );
  let dropped = 0;
  for (const r of rows) {
    const done = await itemTransaction(ctx.db, async (tx) => {
      await lockItems(tx, [r.id]);
      const s = await stateById(tx, r.id, true);
      const kind = s && (await maybe<KindRow>(tx, 'select * from item_kinds where id = $1', [s.kindId]));
      const to = kind?.definition.states.find((x) => x.class === 'parked');
      if (!s || !kind || !to || s.class !== 'not-started') return false;
      const members = await membersOf(tx, r.org_id, kind.definition);
      const note = `Dropped by the hub: its check day, ${r.due}, passed with nothing moving since (VAN-3201). Reopen it to watch again.`;
      await append(tx, { orgId: r.org_id, itemId: s.id, before: s, data: { type: 'moved', from: s.state, to: to.id, class: 'parked', note }, actor: HUB, key: undefined, answer: `${s.key} dropped: its check day passed`, named: (x) => namedBy(kind.definition, x, members) });
      return true;
    });
    if (done) dropped++;
  }
  return dropped;
}

/** The labels this rule retires: an unknown's `by` and a follow-up's `way: owe`, which no task keeps. */
const RETIRED_LABELS = ['by', 'way'] as const;

/** Clears each retired label from an item whose kind no longer has it, so the item takes a note or a retitle again. Answers how many it cleared. */
async function clearRetiredLabels(ctx: AppContext): Promise<number> {
  const rows = await ctx.db.query<{ id: string; org_id: string }>(
    `select i.id, i.org_id from item_rows i join item_kinds k on k.id = i.kind_id
      where i.labels ?| $1::text[] and exists (select 1 from jsonb_object_keys(i.labels) l where l = any($1::text[]) and not exists (select 1 from jsonb_array_elements(k.definition -> 'labels') d where d ->> 'name' = l))
      order by i.org_id, i.key`,
    [[...RETIRED_LABELS]],
  );
  let cleared = 0;
  for (const r of rows) {
    const done = await itemTransaction(ctx.db, async (tx) => {
      await lockItems(tx, [r.id]);
      const s = await stateById(tx, r.id, true);
      const kind = s && (await maybe<KindRow & { version: string | null }>(tx, 'select k.*, d.head_version_id as version from item_kinds k left join documents d on d.id = k.document_id where k.id = $1', [s.kindId]));
      if (!s || !kind) return false;
      const labels = Object.fromEntries(RETIRED_LABELS.filter((l) => s.labels[l] !== undefined && !kind.definition.labels.some((x) => x.name === l)).map((l) => [l, null]));
      if (!Object.keys(labels).length) return false;
      const members = await membersOf(tx, r.org_id, kind.definition);
      await append(tx, { orgId: r.org_id, itemId: s.id, before: s, data: { type: 'relabeled', labels, version: kind.version ?? '' }, actor: HUB, key: undefined, answer: `${s.key} relabeled ${Object.keys(labels).map((l) => `${l} dropped`).join(', ')}: its kind keeps no such label (VAN-3201)`, named: (x) => namedBy(kind.definition, x, members) });
      return true;
    });
    if (done) cleared++;
  }
  return cleared;
}

/** Removes each unknown kind that holds no item now, and the document that defines it. */
async function removeEmptyUnknownKinds(ctx: AppContext): Promise<number> {
  const rows = await ctx.db.query<{ id: string; org_id: string; workspace_id: string; document_id: string; slug: string; name: string }>(
    `select k.id, k.org_id, k.workspace_id, k.document_id, d.slug, d.name from item_kinds k join documents d on d.id = k.document_id
      where k.root = 'unknown' and not exists (select 1 from item_rows i where i.kind_id = k.id)
        and not exists (select 1 from item_kinds o where o.definition ->> 'base' = k.address)`,
  );
  let removed = 0;
  for (const r of rows) {
    try {
      await ctx.db.transaction(async (tx) => {
        await registerKind(tx, { orgId: r.org_id, workspaceId: r.workspace_id, documentId: r.document_id, versionId: '', doc: undefined });
        await tx.query('delete from documents where id = $1', [r.document_id]);
        await audit(tx, ctx.log, { orgId: r.org_id, who: 'hub', what: 'document.delete', surface: 'system', target: `workspace:${r.workspace_id}`, details: { documentId: r.document_id, slug: r.slug, name: r.name, why: 'an unknown kind a space no longer keeps (VAN-3201)' } });
      });
      removed++;
    } catch (err) {
      ctx.log.warn('in-flight.kind.failed', { kindId: r.id, error: err as Error });
    }
  }
  return removed;
}

/** The whole pass, once: logs and answers what it moved, dropped, removed, and left. */
export async function settleInFlight(ctx: AppContext): Promise<Settled> {
  const unknowns = await moveUnknowns(ctx);
  const owed = await moveOwed(ctx);
  const dropped = await dropStaleWatches(ctx);
  const kinds = await removeEmptyUnknownKinds(ctx);
  const labels = await clearRetiredLabels(ctx);
  const out: Settled = { unknowns: unknowns.moved, owed: owed.moved, dropped, kinds, labels, left: unknowns.left + owed.left };
  ctx.log.info('in-flight.settled', { ...out });
  return out;
}
