/**
 * A mirror's stored text passes the secret guard (VANW-909). New text is
 * masked before it is stored (`render/push-task.ts`); this masks what
 * earlier runs already copied, once per version of the guard's rules: the
 * titles, bodies, notes, and tracker history of every item in the mirror's
 * workspace, in place. Each item it masked is flagged with a `masked`
 * event, so its owner has the values rotated at the source.
 */
import { maskSecrets } from '@vantage/connectors';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { EventData } from '../tracking/state.ts';
import { kindById } from '../tracking/kinds.ts';
import { membersOf, namedBy } from '../tracking/gate.ts';
import { commit } from '../tracking/write.ts';
import { reindexMasked } from '../tracking/store.ts';

/** The version of the guard's rules; raising it sweeps every mirror again on its next run. */
export const MASK_RULES = 2;

const CHUNK = 200;
const TEXT_EVENTS = ['created', 'mirrored', 'changed', 'noted', 'note-edited', 'note-settled', 'tracked', 'rated'];

/** An event with every text it carries masked, and how many values went. */
export function maskEvent(d: EventData): { data: EventData; count: number } {
  let count = 0;
  const m = (s: string): string => {
    const r = maskSecrets(s);
    count += r.count;
    return r.text;
  };
  switch (d.type) {
    case 'created':
      return { data: { ...d, title: m(d.title) }, count };
    case 'mirrored':
    case 'changed':
      return { data: d.title === undefined ? d : { ...d, title: m(d.title) }, count };
    case 'noted':
      return { data: { ...d, text: m(d.text) }, count };
    case 'rated':
      return { data: { ...d, ...(d.text ? { text: m(d.text) } : {}) }, count };
    case 'note-edited':
      return { data: { ...d, text: m(d.text), was: m(d.was) }, count };
    case 'note-settled':
      return { data: { ...d, outcome: m(d.outcome) }, count };
    case 'tracked':
      return { data: { ...d, changes: d.changes.map((c) => ({ ...c, ...(c.from !== undefined ? { from: m(c.from) } : {}), ...(c.to !== undefined ? { to: m(c.to) } : {}) })) }, count };
    default:
      return { data: d, count: 0 };
  }
}

/** Masks one item's stored text in place; answers how many values went. */
async function maskItem(ctx: AppContext, item: { id: string; title: string }): Promise<number> {
  let count = 0;
  const events = await ctx.db.query<{ position: string; data: EventData }>('select position, data from item_events where item_id = $1 and type = any($2::text[])', [item.id, TEXT_EVENTS]);
  for (const e of events) {
    const r = maskEvent(e.data);
    if (!r.count) continue;
    count += r.count;
    await ctx.db.query('update item_events set data = $2 where position = $1', [e.position, JSON.stringify(r.data)]);
  }
  for (const b of await ctx.db.query<{ id: string; text: string }>('select id, text from item_bodies where item_id = $1', [item.id])) {
    const r = maskSecrets(b.text);
    if (!r.count) continue;
    count += r.count;
    await ctx.db.query('update item_bodies set text = $2 where id = $1', [b.id, r.text]);
  }
  const title = maskSecrets(item.title);
  count += title.count;
  if (count) await reindexMasked(ctx.db, item.id, title.text);
  return count;
}

/** Flags an item whose text was masked: one `masked` event with the count. */
export async function flagMasked(ctx: AppContext, p: Principal, item: { id: string; kind_id: string; org_id: string }, count: number): Promise<void> {
  const kind = await kindById(ctx.db, item.kind_id);
  if (!kind) throw new Error(`the kind of item ${item.id} is gone`);
  const members = await membersOf(ctx.db, item.org_id, kind.definition);
  await commit({ ctx, p, key: undefined, quiet: true }, item.id, async (_tx, before) => {
    if (!before) throw new Error(`item ${item.id} is gone`);
    return { events: [{ id: item.id, data: { type: 'masked' as const, count } }], line: `masked ${count} values in ${before.key}`, key: before.key, named: (x) => namedBy(kind.definition, x, members) };
  });
}

/** Sweeps a mirror's workspace when its stored text last passed older rules; answers how many items it masked. */
export async function maskMirror(ctx: AppContext, p: Principal, m: { workspace_id: string; masked_rules: number }): Promise<number> {
  if (m.masked_rules >= MASK_RULES) return 0;
  let flagged = 0;
  let values = 0;
  for (let after = ''; ; ) {
    const items = await ctx.db.query<{ id: string; title: string; kind_id: string; org_id: string }>('select id, title, kind_id, org_id from item_rows where workspace_id = $1 and id > $2 order by id limit $3', [m.workspace_id, after, CHUNK]);
    if (!items.length) break;
    for (const item of items) {
      const count = await maskItem(ctx, item);
      if (!count) continue;
      await flagMasked(ctx, p, item, count);
      flagged++;
      values += count;
    }
    after = items[items.length - 1]!.id;
  }
  await ctx.db.query('update workspace_mirrors set masked_rules = $2 where workspace_id = $1', [m.workspace_id, MASK_RULES]);
  ctx.log.info('mirror.masked', { workspaceId: m.workspace_id, items: flagged, values, rules: MASK_RULES });
  return flagged;
}
