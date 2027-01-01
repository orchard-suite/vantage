import { SHARED_HOST } from './hosts.ts';
import { describe, expect, test } from 'bun:test';
import type { AppContext } from '../context.ts';
import { setOrgSetting } from '../org-settings.ts';
import { bare, testUser } from '../testing.ts';
import type { Principal } from '../auth/principal.ts';
import { RETENTION_KEY, sweepConversations } from './retention.ts';
import { append, createConversation, deleteConversations, listConversations } from './store.ts';
import { keepingFacts, recordsSettings, type Records } from './records.ts';
import { readThing } from '../text/things.ts';
import { parseAddress } from '../text/address.ts';
import { sproutPrincipal } from './principal.ts';
import { looks, readRecord, searchRecords } from './record-reader.ts';

async function person(ctx: AppContext, subject: string, admin = false): Promise<Principal> {
  return (await testUser(ctx, subject, { admin })).principal;
}
const own = (p: Principal) => ({ orgId: p.orgId, userId: p.userId });
const records = (ctx: AppContext, p: Principal, r: Partial<Records>) => setOrgSetting(ctx.db, p.orgId, 'sprout', { records: { mode: 'records', floor_days: 0, readers: [], holds: [], ...r } });
const age = (ctx: AppContext, id: string, days: number) => ctx.db.query(`update sprout_conversation_rows set updated_at = now() - make_interval(days => $2), created_at = now() - make_interval(days => $2) where id = $1`, [id, days]);
const rows = async (ctx: AppContext, id: string) => (await ctx.db.query('select id from sprout_conversation_rows where id = $1', [id])).length;

describe('Sprout conversations as records (VAN-5029)', () => {
  test('an organization is private until it says otherwise', async () => {
    const { ctx } = await bare();
    const ana = await person(ctx, 'ana');
    const r = await recordsSettings(ctx.db, ana.orgId);
    expect(r.mode).toBe('private');
    const c = await createConversation(ctx.db, own(ana), 'claude-test', SHARED_HOST);
    expect(await deleteConversations(ctx.db, own(ana), [c.id])).toEqual({ removed: [c.id], hidden: [] });
    expect(await rows(ctx, c.id)).toBe(0);
    await ctx.db.close();
  });

  test('in records mode a delete hides a conversation from its person, and the sweep removes it once the floor has passed', async () => {
    const { ctx } = await bare();
    const ana = await person(ctx, 'ana');
    await records(ctx, ana, { floor_days: 400 });
    const c = await createConversation(ctx.db, own(ana), 'claude-test', SHARED_HOST);
    expect(await deleteConversations(ctx.db, own(ana), [c.id])).toEqual({ removed: [], hidden: [c.id] });
    expect(await listConversations(ctx.db, own(ana), 10)).toEqual([]);
    await setOrgSetting(ctx.db, ana.orgId, RETENTION_KEY, 30);
    await age(ctx, c.id, 100);
    expect(await sweepConversations(ctx, ana.orgId)).toBe(0);
    expect(await rows(ctx, c.id)).toBe(1);
    await age(ctx, c.id, 401);
    expect(await sweepConversations(ctx, ana.orgId)).toBe(1);
    expect(await rows(ctx, c.id)).toBe(0);
    await ctx.db.close();
  });

  test('a hold keeps what it covers past the floor until it is taken out', async () => {
    const { ctx } = await bare();
    const ana = await person(ctx, 'ana');
    const ben = await person(ctx, 'ben');
    await records(ctx, ana, { holds: [{ user_id: ana.userId, why: 'The supplier matter' }] });
    const held = await createConversation(ctx.db, own(ana), 'claude-test', SHARED_HOST);
    const free = await createConversation(ctx.db, own(ben), 'claude-test', SHARED_HOST);
    await deleteConversations(ctx.db, own(ana), [held.id]);
    await age(ctx, held.id, 200);
    await age(ctx, free.id, 200);
    await setOrgSetting(ctx.db, ana.orgId, RETENTION_KEY, 30);
    expect(await sweepConversations(ctx, ana.orgId)).toBe(1);
    expect(await rows(ctx, held.id)).toBe(1);
    expect(await rows(ctx, free.id)).toBe(0);
    await records(ctx, ana, {});
    expect(await sweepConversations(ctx, ana.orgId)).toBe(1);
    expect(await rows(ctx, held.id)).toBe(0);
    await ctx.db.close();
  });

  test('a named reader searches and reads, each look logged with why; an admin who is no reader is refused', async () => {
    const { ctx } = await bare();
    const ana = await person(ctx, 'ana');
    const rita = await person(ctx, 'rita');
    const ada = await person(ctx, 'ada', true);
    await records(ctx, ana, { readers: [rita.userId] });
    const c = await createConversation(ctx.db, own(ana), 'claude-test', SHARED_HOST);
    await append(ctx.db, c.id, [{ kind: 'sent', id: 'msg_1', text: 'What did the supplier quote?' }]);
    await deleteConversations(ctx.db, own(ana), [c.id]);
    await expect(searchRecords(ctx.db, rita, { text: 'supplier' })).rejects.toMatchObject({ status: 400 });
    const hits = await searchRecords(ctx.db, rita, { text: 'supplier', why: 'Audit of the supplier matter' });
    expect(hits).toMatchObject([{ id: c.id, person: 'ana@example.com', deleted: true }]);
    const read = await readRecord(ctx.db, rita, c.id, 'Audit of the supplier matter');
    expect(read.lines).toMatchObject([{ who: 'person', text: 'What did the supplier quote?' }]);
    await expect(searchRecords(ctx.db, ada, { why: 'Curious' })).rejects.toMatchObject({ status: 403 });
    await expect(readRecord(ctx.db, ada, c.id, 'Curious')).rejects.toMatchObject({ status: 403 });
    const log = await looks(ctx.db, ada);
    expect(log).toMatchObject([
      { reader: 'rita@example.com', conversation: c.id, why: 'Audit of the supplier matter' },
      { reader: 'rita@example.com', conversation: null, query: 'supplier', why: 'Audit of the supplier matter' },
    ]);
    await expect(looks(ctx.db, ana)).rejects.toMatchObject({ status: 403 });
    await ctx.db.close();
  });

  test('a conversation begun while private stays closed after records are turned on', async () => {
    const { ctx } = await bare();
    const ana = await person(ctx, 'ana');
    const rita = await person(ctx, 'rita');
    const before = await createConversation(ctx.db, own(ana), 'claude-test', SHARED_HOST);
    await records(ctx, ana, { readers: [rita.userId], floor_days: 400 });
    expect(await searchRecords(ctx.db, rita, { why: 'Audit' })).toEqual([]);
    await expect(readRecord(ctx.db, rita, before.id, 'Audit')).rejects.toMatchObject({ status: 404 });
    expect(await deleteConversations(ctx.db, own(ana), [before.id])).toEqual({ removed: [before.id], hidden: [] });
    await ctx.db.close();
  });

  test('an agent asked how chats are kept reads the truth of its own chat, kept or not', async () => {
    const { ctx } = await bare();
    const ana = await person(ctx, 'ana');
    const before = await createConversation(ctx.db, own(ana), 'claude-test', SHARED_HOST);
    await records(ctx, ana, { floor_days: 400 });
    const after = await createConversation(ctx.db, own(ana), 'claude-test', SHARED_HOST);
    const told = async (id: string): Promise<string> => (await readThing(ctx, (await sproutPrincipal(ctx.db, ana.userId, id))!, parseAddress('chats/keeping'))).text;
    expect(await told(before.id)).toContain('This chat is not kept as a record.');
    const text = await told(after.id);
    expect(text).toContain('This chat is kept as a record.');
    expect(text).toContain('not before 400 days after it was last touched');
    await ctx.db.close();
  });
});
