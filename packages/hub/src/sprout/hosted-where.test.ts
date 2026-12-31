/** A conversation the hub runs: what its session opens with, what it hears as its work goes somewhere, and what it hears again once its context lost it. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import type { Principal } from '../auth/principal.ts';
import { randomId } from '../crypto.ts';
import { whereTouched } from '../mcp/where.ts';
import { agent } from '../mcp/testing.ts';
import { writePrefs } from '../prefs/repo.ts';
import { bare, type TestApp } from '../testing.ts';
import { fakeShed } from '../toolshed/testing.ts';
import type { EventBody } from './contract.ts';
import { heardNothing, movedInto, noteContext } from './hosted-where.ts';
import { SHARED_HOST } from './hosts.ts';
import { sproutPrincipal } from './principal.ts';
import { sharedBack } from './shared-back.ts';
import { append, createConversation } from './store.ts';

const SHED = fakeShed([
  { name: 'technology', layer: 'technology', persona: 'engineer' },
  { name: 'platform', under: 'technology', layer: 'platform', people: ['lee@example.com'], builders: [{ name: 'platform-builder', template: 'builder' }] },
]);

describe('a conversation the hub runs', () => {
  let t: TestApp;
  let admin: Principal;
  let lee: Principal;
  const space = async (slug: string): Promise<string> => (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [slug]))[0]!.id;
  /** A conversation of Lee's, kept in a space where one is named. */
  const chat = async (o: { in?: string; builder?: string } = {}): Promise<{ id: string; org_id: string; user_id: string }> => {
    const row = await createConversation(t.ctx.db, { orgId: lee.orgId, userId: lee.userId }, 'opus', SHARED_HOST, undefined, undefined, undefined, undefined, o.in ? await space(o.in) : undefined, o.builder);
    if (o.builder) await t.ctx.db.query("update sprout_conversation_rows set works = 'start' where id = $1", [row.id]);
    return { id: row.id, org_id: lee.orgId, user_id: lee.userId };
  };
  const parts = async (id: string, opening = false): Promise<string[]> => ((await sharedBack(t.ctx, admin, id, opening)).stack?.parts ?? []).map((x) => `${x.layer} ${x.name}`);
  /** What the answer about a thing in a space brings its agent. */
  const touch = async (id: string, slug: string): Promise<string | undefined> => whereTouched(t.ctx, (await sproutPrincipal(t.ctx.db, lee.userId, id))!)('vantage_outline', { address: slug });
  const say = (id: string, body: EventBody) => append(t.ctx.db, id, [body]);

  beforeAll(async () => {
    t = await bare(SHED.hub);
    const a = await t.bearer('ada', { admin: true });
    const l = await t.bearer('lee');
    [admin, lee] = [a.principal, l.principal];
    const [as, ls] = [await agent(t, a.headers), await agent(t, l.headers)];
    for (const [name, slug] of [['Shop', 'shop'], ['Billing', 'billing']] as const) await ls.call('vantage_tool', { tool: 'vantage_workspaces', arguments: { action: 'create', name, slug } });
    await as.call('vantage_write', { writes: [{ address: 'instructions', text: 'Be plain.' }, { address: 'instructions/persona/engineer', text: 'Speak as to an engineer.' }, { address: 'instructions/domain/technology', text: 'Test first.' }, { address: 'instructions/domain/platform', text: 'Name every resource.' }] });
    await ls.call('vantage_write', { writes: [{ address: 'instructions/shop', text: 'Call orders tickets.' }, { address: 'instructions/billing', text: 'Round to cents.' }] });
    await writePrefs(t.ctx.db, lee.userId, { 'sprout.instructions': 'Call me Lee.' });
  });
  afterAll(async () => {
    SHED.stop();
    await t.ctx.db.close();
  });

  const WHO = ['estate estate', 'persona engineer', 'domain technology', 'domain platform'];

  test("opens with its person's whole stack, and a builder's with no word of its person's", async () => {
    expect(await parts((await chat()).id)).toEqual([...WHO, 'person standing']);
    expect(await parts((await chat({ in: 'shop' })).id)).toEqual([...WHO, 'space shop', 'person standing']);
    const built = await chat({ in: 'shop', builder: 'platform-builder' });
    expect(await parts(built.id)).toEqual([...WHO, 'space shop']);
    expect((await sharedBack(t.ctx, admin, built.id)).builder).toBe('platform-builder');
  });

  test('hears another space once, and again after a compaction; the space it opened in stays', async () => {
    const c = await chat({ in: 'shop' });
    await parts(c.id, true);
    expect(await touch(c.id, 'shop')).toBeUndefined();
    expect(await touch(c.id, 'billing')).toContain('Round to cents.');
    expect(await touch(c.id, 'billing')).toBeUndefined();
    await noteContext(t.ctx.db, c, { kind: 'compacted', trigger: 'auto', before: 200_000 }, async () => undefined);
    expect(await touch(c.id, 'shop')).toBeUndefined();
    expect(await touch(c.id, 'billing')).toContain('Round to cents.');
    // A session that begins with nothing of what was said hears it again too.
    await heardNothing(t.ctx.db, c);
    expect(await touch(c.id, 'billing')).toContain('Round to cents.');
  });

  test('a chat opened in a space hears a second space it touches later, once, and never its own again', async () => {
    const c = await chat({ in: 'shop' });
    expect((await parts(c.id, true)).filter((x) => x.startsWith('space'))).toEqual(['space shop']);
    expect(await movedInto(t.ctx, t.ctx.db, c, 'shop')).toBeUndefined();
    const heard = [await touch(c.id, 'shop'), await touch(c.id, 'billing'), await touch(c.id, 'shop'), await touch(c.id, 'billing')];
    expect(heard.map((x) => x?.match(/Round to cents\.|Call orders tickets\./g) ?? [])).toEqual([[], ['Round to cents.'], [], []]);
  });

  test("hears again what a subagent alone was told, and not what a task with no hub tool ran beside", async () => {
    const c = await chat();
    const task = randomId();
    await say(c.id, { kind: 'task.started', task, description: 'Look', call: 'call-1', background: false });
    expect(await touch(c.id, 'billing')).toContain('Round to cents.');
    const ended = { kind: 'task.ended', task, status: 'completed', summary: '' } as const;
    await noteContext(t.ctx.db, c, ended, async () => undefined);
    expect(await touch(c.id, 'billing')).toBeUndefined();
    await say(c.id, { kind: 'tool.started', turn: 't', call: 'call-2', name: 'mcp__vantage__vantage_outline', input: {}, parent: 'call-1' });
    await noteContext(t.ctx.db, c, ended, async () => undefined);
    expect(await touch(c.id, 'billing')).toContain('Round to cents.');
  });

  test('hears the instructions of a space its person moves it into, with the word of the move', async () => {
    const c = await chat();
    expect(await movedInto(t.ctx, t.ctx.db, c, 'shop')).toContain('Call orders tickets.');
    expect(await movedInto(t.ctx, t.ctx.db, c, 'shop')).toBeUndefined();
    expect(await touch(c.id, 'shop')).toBeUndefined();
  });
});
