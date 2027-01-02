/** A quiet conversation is summed up while its cache still lives, and its person never sees it move (VAN-5021 point 8). */
import { expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { COMPACT, type EventBody } from './contract.ts';
import { SHARED_HOST } from './hosts.ts';
import { compactQuiet, QUIET_FROM } from './quiet.ts';
import { append, conversationById, createConversation, eventsAfter } from './store.ts';

const HOUR = 3_600_000;

const base = world(async (t) => {
  const ada = await t.bearer('ada');
  const owner = { orgId: ada.principal.orgId, userId: ada.principal.userId };
  await t.ctx.db.query("insert into sprout_shared_hosts (org_id, seen_at) values ($1, now()) on conflict (org_id) do update set seen_at = now()", [owner.orgId]);
  return { owner };
});

const ended = (turn: string, context?: { tokens: number; cacheMs: number }, upkeep?: true): EventBody => ({ kind: 'turn.ended', turn, outcome: 'done', model: 'harbor-large', tokens: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 }, costUsd: 0, ms: 900, ...(context ? { context } : {}), ...(upkeep ? { upkeep } : {}) });

test('a conversation is summed up once, shortly before its cache ends, when it holds enough to pay, and keeps its place in the list', async () => {
  const t = await base();
  const { db } = t.ctx;
  /** A conversation whose last turn ended `minutes` ago and left that context. */
  const quiet = async (minutes: number, context?: { tokens: number; cacheMs: number }, more: readonly EventBody[] = []): Promise<string> => {
    const { id } = await createConversation(db, t.made.owner, 'harbor-large', SHARED_HOST);
    await append(db, id, [{ kind: 'sent', id: 'm1', text: 'What is left?' }, { kind: 'turn.started', turn: 't1', model: 'harbor-large' }, ...more, ended('t1', context), { kind: 'state', state: 'done' }]);
    await db.query("update sprout_hosted set session = 's1' where conversation_id = $1", [id]);
    await db.query('update sprout_conversation_rows set ended_at = now() - make_interval(mins => $2), sent_at = ended_at where id = $1', [id, minutes]);
    await db.query('update sprout_events set at = now() - make_interval(mins => $2) where conversation_id = $1', [id, minutes]);
    return id;
  };
  const big = { tokens: QUIET_FROM * 2, cacheMs: HOUR };
  const ripe = await quiet(56, big);
  await quiet(50, big);
  await quiet(61, big);
  await quiet(56, { tokens: QUIET_FROM - 1, cacheMs: HOUR });
  await quiet(56);
  await quiet(56, big, [{ kind: 'task.started', task: 'k1', description: 'Watch the release', background: true }]);

  const before = (await conversationById(db, ripe))!;
  const asked = await Promise.all([compactQuiet(db), compactQuiet(db)]);
  expect(asked.flat()).toEqual([ripe]);
  expect((await eventsAfter(db, ripe, 0, 50)).at(-1)).toMatchObject({ kind: 'queued', text: COMPACT, hub: true });

  // It ran: nothing of it is new to its person, and it is not asked again.
  await db.query("update sprout_queue set state = 'done' where conversation_id = $1", [ripe]);
  await append(db, ripe, [{ kind: 'sent', id: 'm2', text: COMPACT, hub: true }, ended('t2', big, true), { kind: 'state', state: 'done' }]);
  const after = (await conversationById(db, ripe))!;
  expect([after.sent_at, after.ended_at]).toEqual([before.sent_at, before.ended_at]);
  await db.query('update sprout_events set at = now() - make_interval(mins => 56) where conversation_id = $1', [ripe]);
  expect(await compactQuiet(db)).toEqual([]);
});
