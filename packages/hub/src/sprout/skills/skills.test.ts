/** The skills written in the hub (VAN-5042 point 16): the estate's, which fills the chief of staff slot, and a space's, which the shared host loads for its members. */
import { SHARED_HOST } from '../hosts.ts';
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import type { Principal } from '../../auth/principal.ts';
import { bare, type TestApp } from '../../testing.ts';
import { agent, type Agent } from '../../mcp/testing.ts';
import { sharedBack } from '../shared-back.ts';
import { createConversation, type ConversationRow } from '../store.ts';
import { until } from '../testing.ts';
import { conversationSkills } from './session.ts';
import { noteSkillUse } from './uses.ts';
import { chiefOfStaff } from './chief.ts';
import { CHIEF_FACTS } from '../chat-facts.ts';
import { CHIEF_OF_STAFF } from '../instructions.ts';

const skill = (name: string, more = ''): string => `---\nname: ${name}\ndescription: Use it to ${name}.\n${more}---\n\nSteps for ${name}.\n`;
const settings = (workspaces: string, more = ''): string => `skills:\n  workspaces: [${workspaces}]\n${more}`;

describe("Sprout's skills", () => {
  let t: TestApp;
  let admin: Agent;
  let bob: Agent;
  let eve: Agent;
  let adminP: Principal;
  let bobP: Principal;
  let eveP: Principal;
  const chat = (p: Principal): Promise<ConversationRow> => createConversation(t.ctx.db, { orgId: p.orgId, userId: p.userId }, 'claude-test', SHARED_HOST);
  const set = (text: string) => admin.attempt('vantage_write', { writes: [{ address: 'sprout', text }] });

  beforeAll(async () => {
    t = await bare();
    const a = await t.bearer('ada', { admin: true });
    const b = await t.bearer('bob');
    const e = await t.bearer('eve');
    [adminP, bobP, eveP] = [a.principal, b.principal, e.principal];
    [admin, bob, eve] = await Promise.all([agent(t, a.headers), agent(t, b.headers), agent(t, e.headers)]);
    await bob.call('vantage_tool', { tool: 'vantage_workspaces', arguments: { action: 'create', name: 'Shop', slug: 'shop' } });
  });
  afterAll(async () => {
    await t.ctx.db.close();
  });

  test("only an admin writes the estate's own, and no skill asks for a tool or a power", async () => {
    const tone = { address: 'skills/estate/tone', text: skill('tone') };
    expect((await bob.attempt('vantage_write', { writes: [tone] })).isError).toBe(true);
    expect(await admin.call('vantage_write', { writes: [tone] })).toContain('saved skills/estate/tone as version 1');
    expect((await admin.attempt('vantage_write', { writes: [{ address: 'skills/estate/tone', text: skill('tone', 'hooks: { Stop: [] }\n') }] })).text).toContain('is refused');
    expect((await admin.attempt('vantage_write', { writes: [{ address: 'skills/estate/tone', text: `${skill('tone')}\nToday: !\`date\`\n` }] })).text).toContain('runs a command as it loads');
    expect((await admin.attempt('vantage_write', { writes: [{ address: 'skills/estate/bare', text: 'No header.' }] })).text).toContain('needs a description');
  });

  test('a space writes skills once an admin turns them on, its owner only', async () => {
    const mine = { address: 'skills/shop/greet', text: skill('greet') };
    expect((await bob.attempt('vantage_write', { writes: [mine] })).text).toContain('shop does not write skills');
    expect((await set(settings('shop', '  marketplace: { repository: acme/market }\n'))).isError).toBe(true);
    expect((await set(settings('shop'))).isError).toBe(false);
    expect((await eve.attempt('vantage_write', { writes: [mine] })).isError).toBe(true);
    expect(await bob.call('vantage_write', { writes: [mine] })).toContain('space-shop:greet');
    expect(await bob.call('vantage_read', { addresses: ['skills/shop/greet'] })).toContain('Steps for greet.');
    expect(await eve.call('vantage_read', { addresses: ['skills'] })).not.toContain('greet');
  });

  test("the shared host is handed a member's space skills, at the versions the conversation began with, and nobody else's", async () => {
    const conv = await chat(bobP);
    const handed = async (id: string) => (await sharedBack(t.ctx, adminP, id)).skills;
    const greet = { plugin: 'space-shop', name: 'greet', text: skill('greet') };
    expect(await handed(conv.id)).toEqual([greet]);
    await bob.call('vantage_write', { writes: [{ address: 'skills/shop/greet', text: skill('greet').replace('Steps', 'New steps') }] });
    expect(await handed(conv.id)).toEqual([greet]);
    expect((await handed((await chat(bobP)).id))?.[0]?.text).toContain('New steps');
    expect(await handed((await chat(eveP)).id)).toBeUndefined();
  });

  test("the estate skill an admin names fills the chief of staff slot; with none, Vantage's own does", async () => {
    const chief = async (p: Principal): Promise<string> => {
      const { id } = await chat(p);
      return chiefOfStaff(t.ctx, p.orgId, id, await conversationSkills(t.ctx, p, id));
    };
    expect(await chief(bobP)).toBe(`${CHIEF_FACTS}\n\n${CHIEF_OF_STAFF}`);
    expect((await set(settings('shop', '  chief: space-shop:greet\n'))).text).toContain("is not one of the estate's own skills");
    expect((await set(settings('shop', '  chief: estate:tone\n'))).isError).toBe(false);
    expect(await chief(eveP)).toBe(`${CHIEF_FACTS}\n\nSteps for tone.`);
    await set(settings('shop'));
  });

  test("a skill a turn calls is counted against the conversation's version", async () => {
    const conv = await chat(bobP);
    const loaded = await conversationSkills(t.ctx, bobP, conv.id);
    noteSkillUse(t.ctx, conv, { kind: 'tool.started', turn: 't1', call: 'c1', name: 'Skill', input: { skill: 'space-shop:greet' } });
    const [use] = await until(() => t.ctx.db.query<{ skill_id: string | null }>('select skill_id from sprout_skill_uses where conversation_id = $1', [conv.id]), (r) => r.length > 0);
    expect(use?.skill_id).toBe(loaded.find((s) => s.name === 'greet')!.id);
    expect(await bob.call('vantage_read', { addresses: ['skills'] })).toMatch(/name: space-shop:greet\n(?:.*\n)*?\s+uses, 30 days: 1/);
  });
});
