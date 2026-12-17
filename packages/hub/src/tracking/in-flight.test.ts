/** The rule of VAN-3201 run over a hub's existing rows: it moves what it must, loses nothing, and runs again as a no-op. */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import type { Db } from '../db/db.ts';
import { dropStaleWatches, settleInFlight } from './in-flight.ts';
import { link, put } from './write.ts';

const KINDS = [
  'title: Shop work\nkind: { prefix: SW, name: Shop work, base: people-work }\nviews: []\n',
  'title: Shop questions\nkind: { prefix: UNK, name: Shop questions, base: work-item }\nviews: []\n',
  'title: Watchlist\nkind: { prefix: FU, name: Watchlist, base: follow-up }\nviews: []\n',
];

/** A space as an older release left it: an Unknowns list with a talk and a research question, one owed follow-up, and one watch past its day. */
const older = world(async (t) => {
  const ada = await t.bearer('ada');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  for (const yaml of KINDS) expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  const p = ada.principal;
  // An unknown kind can no longer be made, so the list an older release made is put back as data.
  await t.ctx.db.query("update item_kinds set definition = definition || '{\"root\": \"unknown\"}' where address = $1", [`${ws.slug}/shop-questions`]);
  const talk = (await put(t.ctx, p, { kind: 'UNK', title: 'Ask the warehouse lead how orders arrive', owner: 'me' }, 'u1')).key;
  const research = (await put(t.ctx, p, { kind: 'UNK', title: 'Which queue takes the orders', owner: 'me' }, 'u2')).key;
  const waiting = (await put(t.ctx, p, { kind: 'SW', title: 'Queue the orders', owner: 'me' }, 'w1')).key;
  await link(t.ctx, p, waiting, { rel: 'waits-on', target: talk }, 'l1');
  const owed = (await put(t.ctx, p, { kind: 'FU', title: 'Send the supplier the new price list', owner: 'me', labels: { way: 'waiting', due: '2032-01-01' } }, 'f1')).key;
  const stale = (await put(t.ctx, p, { kind: 'FU', title: 'Hear back from the bank', owner: 'me', labels: { way: 'waiting', due: '2030-01-01' } }, 'f2')).key;
  const later = (await put(t.ctx, p, { kind: 'FU', title: 'Hear back from the landlord', owner: 'me', labels: { way: 'waiting', due: '2032-01-01' } }, 'f3')).key;
  await t.ctx.db.query(`update item_rows set labels = labels || '{"by": "talk"}' where key = $1`, [talk]);
  await t.ctx.db.query(`update item_rows set labels = labels || '{"by": "research"}' where key = $1`, [research]);
  await t.ctx.db.query(`update item_rows set labels = labels || '{"way": "owe"}' where key = $1`, [owed]);
  return { ws: ws.slug, talk, research, waiting, owed, stale, later };
});

const rootOf = async (db: Db, key: string): Promise<string | null> =>
  (await db.query<{ root: string | null }>('select k.root from item_rows i join item_kinds k on k.id = i.kind_id where i.key = $1', [key]))[0]?.root ?? null;

describe('settling what is in flight (VAN-3201)', () => {
  test('moves unknowns and owed follow-ups into the to-do and work list by their keys, removes the emptied list, and a second run moves nothing', async () => {
    const t = await older();
    const { ws, talk, research, waiting, owed, stale } = t.made;
    expect(await settleInFlight(t.ctx)).toEqual({ unknowns: 2, owed: 1, dropped: 0, kinds: 1, labels: 3, left: 0 });
    expect(await rootOf(t.ctx.db, talk)).toBe('task');
    expect((await t.ctx.db.query<{ address: string }>('select k.address from item_rows i join item_kinds k on k.id = i.kind_id where i.key = $1', [research]))[0]!.address).toBe(`${ws}/shop-work`);
    expect(await rootOf(t.ctx.db, owed)).toBe('task');
    expect(await rootOf(t.ctx.db, stale)).toBe('follow-up');
    // A moved item keeps no label its new kind lacks, so it takes a note again; a watch keeps its way.
    const labels = await t.ctx.db.query<{ key: string; labels: Record<string, unknown> }>('select key, labels from item_rows where key = any($1::text[])', [[talk, owed, stale]]);
    expect(Object.fromEntries(labels.map((r) => [r.key, [r.labels['by'], r.labels['way']]]))).toEqual({ [talk]: [undefined, undefined], [owed]: [undefined, undefined], [stale]: [undefined, 'waiting'] });
    // The item that waited on the question still waits on it, under the same key.
    expect(await t.ctx.db.query('select 1 as x from item_links l join item_rows a on a.id = l.item_id join item_rows b on b.id = l.target where a.key = $1 and b.key = $2 and l.rel = $3', [waiting, talk, 'waits-on'])).toHaveLength(1);
    // The hub moved it as itself, and its history says why.
    const events = await t.ctx.db.query<{ actor_kind: string; answer: string }>("select e.actor_kind, e.answer from item_events e join item_rows i on i.id = e.item_id where i.key = $1 and e.type = 'rekinded'", [talk]);
    expect(events).toEqual([{ actor_kind: 'system', answer: expect.stringContaining('on their to-do (VAN-3201)') }]);
    expect(await t.ctx.db.query("select 1 as x from item_kinds where root = 'unknown'", [])).toHaveLength(0);
    expect(await t.ctx.db.query('select 1 as x from documents d join workspaces w on w.id = d.workspace_id where w.slug = $1 and d.slug = $2', [ws, 'shop-questions'])).toHaveLength(0);
    expect(await settleInFlight(t.ctx)).toEqual({ unknowns: 0, owed: 0, dropped: 0, kinds: 0, labels: 0, left: 0 });
  });

  test('drops a watch whose check day passed with nothing moving since, with a note, and keeps one whose day is ahead', async () => {
    const t = await older();
    const { stale, later } = t.made;
    expect(await dropStaleWatches(t.ctx, undefined, '2031-01-01')).toBe(1);
    const rows = await t.ctx.db.query<{ key: string; class: string }>('select key, class from item_rows where key = any($1::text[]) order by key', [[stale, later]]);
    expect(Object.fromEntries(rows.map((r) => [r.key, r.class]))).toEqual({ [stale]: 'parked', [later]: 'not-started' });
    const note = await t.ctx.db.query<{ note: string }>("select e.data ->> 'note' as note from item_events e join item_rows i on i.id = e.item_id where i.key = $1 and e.type = 'moved'", [stale]);
    expect(note[0]!.note).toContain('its check day, 2030-01-01, passed');
  });
});
