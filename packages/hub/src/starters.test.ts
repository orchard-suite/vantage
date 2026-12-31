/** Who may start builders in a space: its owner says, an editor asks, a reader does neither, and what the right covers is looked at again before a builder begins. */
import { describe, expect, test } from 'bun:test';
import { world } from './testing.ts';
import type { Principal } from './auth/principal.ts';
import { createAgent } from './auth/agents.ts';
import { readDesk } from './desk/read.ts';
import { access } from './governance/access.ts';
import { mayStart, startReach, startsIn } from './starters.ts';
import { setOrgSetting } from './org-settings.ts';
import { spaces } from './shared/facts.ts';
import { findItem } from './tracking/access.ts';
import { goNet, goPass } from './tracking/go-check.ts';
import { listsFor } from './tracking/projects.ts';
import { link } from './tracking/link-write.ts';
import { answerQuestion, ask } from './tracking/questions.ts';
import { startOf } from './tracking/start-asks.ts';
import { startAnswer, startItem } from './tracking/start.ts';
import { claim } from './tracking/work.ts';
import { move, put, release } from './tracking/write.ts';
import { goLeadOf } from './web/item-go.ts';
import { planPageOf } from './web/plan-page.ts';
import { startWords } from './web/start-words.ts';

const WORK = (prefix: string): string => `title: Built work\nkind: { prefix: ${prefix}, name: Built work, base: agentic-work, parts: [${prefix}] }\nviews: []\n`;

/** Shop is ada's: bo edits it, cy reads it, di edits it and may start builders, eve is on a team that may. Dock is finn's, where di only edits. root is a Platform admin. */
const shop = world(async (t) => {
  const sign = (name: string) => t.bearer(name, { admin: false });
  const [ada, bo, cy, di, eve, finn] = [await sign('ada'), await sign('bo'), await sign('cy'), await sign('di'), await sign('eve'), await sign('finn')];
  const root = await t.bearer('root', { admin: true });
  const put2 = (path: string, headers: Record<string, string>, body: unknown, method = 'PUT') => t.json(path, { method, headers, body: JSON.stringify(body) });
  for (const [who, name] of [[ada, 'Shop'], [finn, 'Dock']] as const) {
    expect((await put2('/api/v1/workspaces', who.headers, { name }, 'POST')).status).toBe(201);
  }
  const team = `team-${ada.principal.orgId.slice(-6)}`.toLowerCase();
  await t.ctx.db.query('insert into teams (id, org_id, slug, name) values ($1, $2, $3, $4)', [team, ada.principal.orgId, 'floor', 'Floor crew']);
  await t.ctx.db.query('insert into team_members (org_id, team_id, user_id) values ($1, $2, $3)', [ada.principal.orgId, team, eve.principal.userId]);
  expect((await put2('/api/v1/workspaces/shop/members', ada.headers, { members: [{ who: 'bo@example.com', role: 'author' }, { who: 'cy@example.com', role: 'viewer' }, { who: 'di@example.com', role: 'author' }, { who: 'team:floor', role: 'author' }] })).status).toBe(200);
  expect((await put2('/api/v1/workspaces/dock/members', finn.headers, { members: [{ who: 'di@example.com', role: 'author' }] })).status).toBe(200);
  expect((await put2('/api/v1/workspaces/shop/starters', ada.headers, { add: ['di@example.com', 'team:floor'] })).status).toBe(200);
  for (const [who, slug, prefix] of [[ada, 'shop', 'SW'], [finn, 'dock', 'DW']] as const) expect((await put2(`/api/v1/workspaces/${slug}/documents`, who.headers, { yaml: WORK(prefix) }, 'POST')).status).toBe(201);
  const own = ((await t.json('/api/v1/workspaces', { headers: di.headers })).body['workspaces'] as { id: string; slug: string; kind: string }[]).find((w) => w.kind === 'personal')!;
  await listsFor(t.ctx, own.id);
  const file = async (p: Principal, kind: string, title: string): Promise<string> => (await put(t.ctx, p, { kind, title }, `f-${title}`)).key;
  const one = await file(ada.principal, 'SW', 'Cache the prices');
  const two = await file(ada.principal, 'SW', 'Show the prices');
  const three = await file(ada.principal, 'SW', 'Weigh the basket');
  const berth = await file(finn.principal, 'DW', 'Paint the berth');
  return { ada, bo, cy, di, eve: { ...eve, principal: { ...eve.principal, teamIds: [team] } }, finn, root, own, one, two, three, berth };
});

async function seeded() {
  const t = await shop();
  const item = async (key: string) => (await findItem(t.ctx, t.made.root.principal, key)).item;
  const press = (who: { principal: Principal }, key: string, nth = 1) => startItem(t.ctx, { ...who.principal }, key, false, `s-${key}-${who.principal.userId}-${nth}`);
  const pass = () => goPass(t.ctx, t.made.ada.principal.orgId);
  const starters = (who: { headers: Record<string, string> }, body: unknown) => t.json('/api/v1/workspaces/shop/starters', { method: 'PUT', headers: who.headers, body: JSON.stringify(body) });
  const net = () => goNet(t.ctx, t.made.ada.principal.orgId);
  const asked = async (who: { principal: Principal }): Promise<string[]> => (await readDesk(t.ctx, who.principal, (s) => s)).desk.rows.filter((r) => r.form === 'question').map((r) => r.key).sort();
  const answer = async (who: { principal: Principal }, key: string, option: string) => answerQuestion(t.ctx, who.principal, key, { option }, undefined);
  return { t, ...t.made, item, press, pass, net, starters, asked, answer };
}

const refusal = (run: Promise<unknown>): Promise<string> => run.then(() => 'not refused', (e: unknown) => (e as Error).message);

describe('who may start builders in a space', () => {
  test('the page and a write give one answer for every person in every space', async () => {
    const w = await seeded();
    const held = await spaces(w.t.ctx.db, w.ada.principal.orgId);
    const said: Record<string, string[]> = {};
    for (const slug of ['shop', 'dock']) {
      const ws = held.bySlug.get(slug)!;
      const may: string[] = [];
      for (const name of ['ada', 'bo', 'cy', 'di', 'eve', 'finn', 'root'] as const) {
        const p = w[name].principal;
        const page = (await startsIn(w.t.ctx.db, p))(ws);
        expect([slug, name, await mayStart(w.t.ctx.db, p.userId, ws.id)]).toEqual([slug, name, page]);
        if (page) may.push(name);
      }
      said[slug] = may;
    }
    expect(said).toEqual({ shop: ['ada', 'di', 'eve', 'root'], dock: ['finn', 'root'] });
    // An item's page says what a press does as the write that takes it would: start, ask, or neither.
    const presses = await Promise.all((['ada', 'bo', 'cy', 'di'] as const).map(async (name) => {
      const p = w[name].principal;
      const f = await findItem(w.t.ctx, p, w.two);
      const page = await startOf(w.t.ctx, p, f);
      expect([name, (await startReach(w.t.ctx.db, p.userId, [f.item.id])).get(f.item.id)]).toEqual([name, page]);
      return page;
    }));
    expect(presses).toEqual(['starts', 'asks', undefined, 'starts']);
    // One press on blocked work starts what is in its way too, but only what the presser may start: di only edits Dock, and bo starts nothing (VAN-5084).
    for (const on of [w.one, w.berth]) await link(w.t.ctx, w.di.principal, w.two, { rel: 'waits-on', target: on }, `way-${on}`);
    const chains = await Promise.all([w.di, w.bo, w.cy].map(async ({ principal: p }) => (await startAnswer(w.t.ctx, p, await findItem(w.t.ctx, p, w.two))).chain));
    expect(chains).toEqual([[w.one, w.two], undefined, undefined]);
    // A space opened to the whole organization gives its writers no start, and an app never starts.
    await w.t.ctx.db.query("insert into grants (id, org_id, workspace_id, subject_kind, subject_id, role) select 'g-all', org_id, id, 'org', org_id, 'author' from workspaces where slug = 'shop'");
    await w.t.ctx.db.query("update grants set starts = true where id = 'g-all'");
    expect(await mayStart(w.t.ctx.db, w.finn.principal.userId, held.bySlug.get('shop')!.id)).toBe(false);
    // The admin's Access page says the same, an owner's own line included.
    const { grants } = await access(w.t.ctx.db, w.root.principal.orgId);
    expect(grants.filter((g) => g.starts && g.to === 'user').map((g) => `${g.workspace} ${g.who.split('@')[0]}`).sort()).toEqual(['dock finn', 'shop ada', 'shop di']);
    expect(grants.filter((g) => g.to === 'org').map((g) => g.starts)).toEqual([false]);
  });

  test('only the owner or a Platform admin gives it, only an editor holds it, and it goes with their edit role', async () => {
    const w = await seeded();
    for (const who of [w.bo, w.di]) expect((await w.starters(who, { add: ['bo@example.com'] })).status).toBe(403);
    expect(String((await w.starters(w.ada, { add: ['cy@example.com'] })).body['error'])).toContain('is not an author of shop');
    expect((await w.starters(w.root, { add: ['bo@example.com'] })).status).toBe(200);
    const role = (r: string) => w.t.json('/api/v1/workspaces/shop/members', { method: 'PUT', headers: w.ada.headers, body: JSON.stringify({ members: [{ who: 'bo@example.com', role: r }] }) });
    const shopId = (await w.item(w.one)).workspaceId;
    expect(await mayStart(w.t.ctx.db, w.bo.principal.userId, shopId)).toBe(true);
    await role('viewer');
    await role('author');
    expect(await mayStart(w.t.ctx.db, w.bo.principal.userId, shopId)).toBe(false);
  });

  test("a reader starts nothing; an editor's start waits for one yes, which starts it in the name of whoever gave it", async () => {
    const w = await seeded();
    const no = await refusal(w.press(w.cy, w.one));
    expect(no).toContain('Ask ada');
    expect((await w.item(w.one)).go).toBeNull();
    expect((await startAnswer(w.t.ctx, w.bo.principal, await findItem(w.t.ctx, w.bo.principal, w.one))).go.label).toBe('Ask to start');
    await w.press(w.bo, w.one);
    await w.press(w.bo, w.two);
    await w.pass();
    expect((await w.item(w.one)).go).toMatchObject({ by: w.bo.principal.userId, held: 'right' });
    // Its page says it waits for a yes, never that bo has no machine to run it.
    const lead = await goLeadOf(w.t.ctx, w.ada.principal, await findItem(w.t.ctx, w.ada.principal, w.one));
    expect([lead?.asks, lead?.stuck]).toEqual([true, undefined]);
    // The owner and those who may start are asked, bo and cy are not.
    const keys = await w.asked(w.ada);
    expect(keys.length).toBe(1);
    expect(await w.asked(w.di)).toEqual(keys);
    expect([await w.asked(w.bo), await w.asked(w.cy)]).toEqual([[], []]);
    expect(await refusal(w.answer(w.bo, keys[0]!, 'Yes, start it'))).toContain('no open question');
    for (const k of keys) await w.answer(w.di, k, (await w.item(k)).questions[0]!.choices![0]!.label);
    await w.pass();
    for (const k of [w.one, w.two]) {
      const s = await w.item(k);
      // di owns neither, so it goes to di's own agents, never the owner's.
      expect([s.go!.by, s.go!.held === 'right', s.questions.length, s.delegate]).toEqual([w.di.principal.userId, false, 0, { agentId: null, userId: w.di.principal.userId, by: w.di.principal.userId }]);
    }
    expect(await w.asked(w.ada)).toEqual([]);
  });

  test('Not now takes the start back and asks nobody again', async () => {
    const w = await seeded();
    await w.press(w.bo, w.one);
    await w.pass();
    await w.answer(w.ada, w.one, 'Not now');
    await w.pass();
    const s = await w.item(w.one);
    expect([s.go, s.questions]).toEqual([null, []]);
  });

  test('taking the right back holds what has not begun, and leaves a builder at work alone', async () => {
    const w = await seeded();
    const laptop = await createAgent(w.t.ctx.db, { orgId: w.di.principal.orgId, userId: w.di.principal.userId, name: 'vantage', client: 'vantage', host: 'laptop-1' });
    await w.press(w.di, w.one);
    await w.press(w.di, w.two);
    // The second waits for the first, so it is started and nothing is at work on it yet.
    await link(w.t.ctx, w.di.principal, w.two, { rel: 'waits-on', target: w.one }, 'l1');
    await w.pass();
    await claim(w.t.ctx, { ...w.di.principal, agent: { id: laptop.id, label: 'vantage on laptop-1' }, surface: 'mcp', run: 'run-1' }, w.one, undefined, 'c1');
    expect((await w.starters(w.ada, { remove: ['di@example.com'] })).status).toBe(200);
    await w.net();
    expect((await w.item(w.one)).claim?.userId).toBe(w.di.principal.userId);
    expect((await w.item(w.two)).go?.held).toBe('right');
    expect(await w.asked(w.ada)).toContain(w.two);
    // Given again, it goes on with no answer owed.
    await w.starters(w.ada, { add: ['di@example.com'] });
    await w.net();
    const two = await w.item(w.two);
    expect([two.go?.held === 'right', two.questions.length]).toEqual([false, 0]);
  });

  test('a plan starts what its person may start, asks for the rest, and its button says so first', async () => {
    const w = await seeded();
    const { ctx } = w.t;
    const di = w.di.principal;
    const plan = (await put(ctx, di, { kind: `${w.own.slug}/plans`, title: 'Sprint 1', owner: 'me' }, 'plan')).key;
    for (const k of [w.one, w.two, w.berth]) await put(ctx, di, { item: k, plan }, `in-${k}`);
    const page = await planPageOf(ctx, di, await findItem(ctx, di, plan), { slug: w.own.slug, name: 'Home' });
    expect(page.starting).toEqual({ mine: 2, asks: 1, who: ['finn'], not: 0 });
    expect(startWords(page.starting)).toBe('Start 2, ask finn for 1');
    expect(page.open.now).toBe(2);
    await move(ctx, di, plan, { to: 'running' }, 'run');
    await w.pass();
    await w.pass();
    expect([(await w.item(w.one)).go?.held === 'right', (await w.item(w.berth)).go?.held]).toEqual([false, 'right']);
    expect([await w.asked(w.finn), (await w.asked(w.ada)).includes(w.berth)]).toEqual([[w.berth], false]);
    // Work that joins a plan that runs takes the right of whoever adds it, never the plan's.
    await w.starters(w.ada, { remove: ['di@example.com'] });
    await w.answer(w.finn, w.berth, 'Yes, start it');
    await put(ctx, di, { item: w.three, plan }, 'join');
    await w.pass();
    await w.pass();
    expect((await w.item(w.three)).go).toMatchObject({ by: di.userId, held: 'right' });
    expect((await w.item(w.berth)).go).toMatchObject({ by: w.finn.principal.userId });
  });

  test('an agent that claims one item starts no other its person may not start', async () => {
    const w = await seeded();
    const agent = await createAgent(w.t.ctx.db, { orgId: w.bo.principal.orgId, userId: w.bo.principal.userId, name: 'vantage', client: 'vantage', host: 'laptop-1' });
    const session: Principal = { ...w.bo.principal, agent: { id: agent.id, label: 'vantage on laptop-1' }, surface: 'mcp', run: 'run-b' };
    const a = await claim(w.t.ctx, session, w.one, undefined, 'c1', { words: 'Build these', items: [w.one, w.two] });
    // Working an item themselves stays open to an editor; a builder on another is a start.
    expect(a.status).toBe('done');
    await w.pass();
    expect((await w.item(w.one)).claim?.userId).toBe(w.bo.principal.userId);
    expect((await w.item(w.two)).go?.held).toBe('right');
    expect((await startReach(w.t.ctx.db, w.cy.principal.userId, [(await w.item(w.two)).id])).size).toBe(0);
  });

  test('an answer to the agent that asked starts a builder only for whoever may start one there', async () => {
    const w = await seeded();
    const { ctx } = w.t;
    await setOrgSetting(ctx.db, w.ada.principal.orgId, 'sprout', { hosts: { own_machines: false, shared: true } });
    for (const [who, starts] of [[w.bo, false], [w.di, true]] as const) {
      const p = who.principal;
      const agent = await createAgent(ctx.db, { orgId: p.orgId, userId: p.userId, name: 'vantage', client: 'vantage', host: 'laptop-1' });
      const session: Principal = { ...p, agent: { id: agent.id, label: 'vantage on laptop-1' }, surface: 'mcp', run: `run-${p.userId}` };
      const key = (await put(ctx, p, { kind: 'SW', title: `Cache the orders of ${starts}`, owner: 'me' }, `own-${starts}`)).key;
      await claim(ctx, session, key, undefined, `claim-${starts}`);
      await ask(ctx, session, key, 'Should the cache live a week?', `ask-${starts}`, { header: 'A question', why: 'The work waits on it.', words: true, asks: 'yours' });
      await release(ctx, session, key, undefined, `rest-${starts}`);
      await answerQuestion(ctx, p, key, { text: 'A week.' }, `answer-${starts}`);
      expect([starts, (await w.item(key)).answer?.go]).toEqual([starts, starts ? p.userId : undefined]);
    }
  });
});
