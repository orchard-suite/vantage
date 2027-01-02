/** The people of a service desk (VAN-5108): what their standing opens and what it never does, and who gets the next ticket. */
import { describe, expect, test } from 'bun:test';
import { dayOf } from '../day.ts';
import { agent } from '../mcp/testing.ts';
import { pageModel, world } from '../testing.ts';
import { draftPass } from './draft.ts';
import { deskQuiet } from './quiet.ts';
import { callHours } from './team-calls.ts';

/** Ada owns two spaces that take requests; Gus and Fay work both desks and Hal runs the first, none of them a member. Bob asks, and Cy is on no desk. */
const shop = world(async (t) => {
  const [ada, bob, cy, gus, fay, hal] = [await t.bearer('ada', { admin: true }), await t.bearer('bob'), await t.bearer('cy'), await t.bearer('gus'), await t.bearer('fay'), await t.bearer('hal')];
  const send = async (who: { headers: Record<string, string> }, path: string, method: string, body: unknown): Promise<Record<string, unknown>> => {
    const r = await t.json(path, { method, headers: { ...who.headers, 'idempotency-key': JSON.stringify(body) }, body: JSON.stringify(body) });
    expect(r.status, JSON.stringify(r.body)).toBeLessThan(300);
    return r.body as Record<string, unknown>;
  };
  for (const [name, prefix] of [['Shop', 'ASK'], ['Harbor', 'HAR']] as const) {
    await send(ada, '/api/v1/workspaces', 'POST', { name });
    await send(ada, `/api/v1/workspaces/${name.toLowerCase()}/documents`, 'POST', { yaml: `title: ${name} requests\nkind: { prefix: ${prefix}, name: ${name} requests, base: request }\nviews: []\n` });
    await send(ada, `/api/v1/workspaces/${name.toLowerCase()}/documents`, 'POST', { yaml: `title: ${name} plans\nkind: { prefix: ${prefix}P, name: ${name} plans, base: task }\nviews: []\n` });
    await send(ada, `/api/v1/workspaces/${name.toLowerCase()}/desk`, 'PUT', { agents: ['gus@example.com', 'fay@example.com'], ...(name === 'Shop' ? { managers: ['hal@example.com'] } : {}) });
  }
  for (const [kind, title] of [['ASK', 'Price labels print half'], ['HAR', 'The dock light is out'], ['ASK', 'Till 3 will not open']] as const) await send(bob, '/api/v1/items', 'PUT', { kind, title, body: 'It stopped this morning.' });
  return { ada, bob, cy, gus, fay, hal };
});

type Hub = Awaited<ReturnType<typeof shop>>;
type Who = { headers: Record<string, string> };
const status = async (t: Hub, who: Who, path: string): Promise<number> => (await t.json(path, { headers: who.headers })).status;
const queue = async (t: Hub, who: Who) => (await pageModel(t, '/desk', who.headers, 'service-desk')).view.tickets;
/** A person's own press, as their browser sends it: a word on a token is their agent's. */
const press = (t: Hub, who: string): Record<string, string> => ({ 'x-forwarded-user': who, 'x-forwarded-email': `${who}@example.com`, origin: t.ctx.config.PUBLIC_URL, 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID() });
const take = async (t: Hub, who: Who, ticket?: string): Promise<string | null> => (await t.json('/api/v1/service-desk/take', { method: 'POST', headers: who.headers, body: JSON.stringify(ticket ? { ticket } : {}) })).body['href'] as string | null;

describe('the people of a desk', () => {
  test('read and answer every desk they work from one queue, and open nothing else of its space', async () => {
    const t = await shop();
    const { gus, hal } = t.made;
    const rows = await queue(t, gus);
    expect(rows.map((r) => [r.title, r.desk, r.owner])).toEqual([['Price labels print half', 'Shop', undefined], ['The dock light is out', 'Harbor', undefined], ['Till 3 will not open', 'Shop', undefined]]);
    // Hal runs one desk alone, so the other's ticket is not his to see.
    expect((await queue(t, hal)).map((r) => r.title)).toEqual(['Price labels print half', 'Till 3 will not open']);
    expect(await status(t, hal, '/w/harbor/work/HAR-1')).toBeGreaterThanOrEqual(400);
    const a = await agent(t, gus.headers);
    expect(await a.call('vantage_read', { addresses: ['ASK-1'] })).toContain('It stopped this morning.');
    for (const closed of ['/w/shop', '/w/shop/shop-plans', '/api/v1/workspaces/shop/documents', '/api/v1/workspaces/shop/members']) expect([closed, (await status(t, gus, closed)) >= 400]).toEqual([closed, true]);
    const plan = await t.json('/api/v1/items', { method: 'PUT', headers: { ...gus.headers, 'idempotency-key': 'plan' }, body: JSON.stringify({ kind: 'ASKP', title: 'Move the till', body: 'To the door.' }) });
    expect(plan.status).toBe(403);
  });

  test('are the only ones the Desk and its tickets open for, and only its owner names them', async () => {
    const t = await shop();
    const { bob, cy, gus } = t.made;
    for (const who of [bob, cy]) expect([await status(t, who, '/desk'), (await t.json('/api/v1/service-desk/take', { method: 'POST', headers: who.headers, body: '{}' })).status]).toEqual([404, 403]);
    expect(await status(t, cy, '/w/shop/work/ASK-1')).toBeGreaterThanOrEqual(400);
    const add = await t.json('/api/v1/workspaces/shop/desk', { method: 'PUT', headers: gus.headers, body: JSON.stringify({ agents: ['cy@example.com'] }) });
    expect(add.status).toBeGreaterThanOrEqual(403);
  });

  test('never get the same ticket twice, and one taken off the desk loses it at once', async () => {
    const t = await shop();
    const { ada, gus, fay } = t.made;
    const first = (await queue(t, gus))[0]!.id;
    // Both press the same first row at once: one gets it, and the other the next one.
    const got = await Promise.all([take(t, gus, first), take(t, fay, first)]);
    expect(new Set(got).size).toBe(2);
    expect(got).toContain('/w/shop/work/ASK-1');
    expect((await queue(t, gus)).filter((r) => r.mine)).toHaveLength(1);
    await t.json('/api/v1/workspaces/shop/desk', { method: 'PUT', headers: ada.headers, body: JSON.stringify({ remove: ['gus@example.com'] }) });
    expect((await queue(t, gus)).map((r) => r.title)).toEqual(['The dock light is out']);
  });

  test('end a reply with what happens next: a wait leaves their list until its day or the customer\'s word, a promise stands by its time, and a ticket nobody had is the one\'s who answered', async () => {
    const t = await shop();
    const { gus, fay, cy } = t.made;
    const mine = async () => (await queue(t, gus)).map((r) => [r.title, r.owed!.what, r.waits ?? false, r.owner ? 'owned' : 'nobody']);
    const reply = async (who: string, key: string, then?: unknown) => t.json(`/api/v1/items/${key}/notes`, { method: 'POST', headers: press(t, who), body: JSON.stringify({ text: 'Is the light red?', audience: 'public', ...(then ? { then } : {}) }) });
    const ahead = (hours: number): string => new Date(Date.now() + hours * 3_600_000).toISOString();

    expect((await reply('gus', 'ASK-1', { what: 'wait', at: ahead(30) })).status).toBeLessThan(300);
    expect(await mine()).toContainEqual(['Price labels print half', 'chase', true, 'owned']);
    // The day it was set to comes: it stands in the list again, late, and nobody pressed a thing.
    await t.ctx.db.query(`update item_rows set next = jsonb_set(next, '{at}', '"2026-01-05T10:00:00.000Z"') where key = 'ASK-1'`);
    expect((await mine())[0]).toEqual(['Price labels print half', 'chase', false, 'owned']);
    // The customer writes: it is the desk's turn at once.
    await reply('gus', 'ASK-1', { what: 'wait', at: ahead(30) });
    expect((await reply('bob', 'ASK-1')).status).toBeLessThan(300);
    expect(await mine()).toContainEqual(['Price labels print half', 'word', false, 'owned']);

    // More words from a customer nobody answered yet are theirs, and the first answer is still owed.
    await reply('bob', 'ASK-2');
    expect(await mine()).toContainEqual(['Till 3 will not open', 'answer', false, 'nobody']);
    await reply('gus', 'ASK-2', { what: 'write', at: ahead(1) });
    expect((await queue(t, gus)).find((r) => r.key === 'ASK-2')?.says).toStartWith('You said you would write by');
    // A time that passed, and a next step from someone who works no desk, are refused.
    expect((await reply('gus', 'ASK-2', { what: 'write', at: ahead(-1) })).status).toBe(400);
    expect((await reply('bob', 'ASK-2', { what: 'wait' })).status).toBeGreaterThanOrEqual(400);

    // Handed on, always with why: to someone on the desk, who reads it, and to another desk, where it is a ticket of its own.
    const hand = (who: Who, body: unknown) => t.json('/api/v1/service-desk/hand', { method: 'POST', headers: { ...who.headers, 'idempotency-key': JSON.stringify(body) }, body: JSON.stringify(body) });
    expect((await hand(gus, { ticket: 'ASK-1', to: 'fay@example.com', why: ' ' })).status).toBe(400);
    expect((await hand(cy, { ticket: 'ASK-1', to: 'fay@example.com', why: 'Mine now' })).status).toBeGreaterThanOrEqual(400);
    expect((await hand(gus, { ticket: 'ASK-1', to: 'cy@example.com', why: 'You know it' })).status).toBe(404);
    expect((await hand(gus, { ticket: 'ASK-1', to: 'fay@example.com', why: 'You know this printer' })).status).toBe(200);
    expect((await queue(t, fay)).find((r) => r.key === 'ASK-1')?.mine).toBe(true);
    const page = (await pageModel(t, '/w/shop/work/ASK-1', fay.headers, 'ticket')).view;
    expect(page.said.map((s) => s.to)).toContain('team');
    expect(JSON.stringify(page.said)).toContain('You know this printer');
    expect((await hand(gus, { ticket: 'ASK-1', to: 'harbor', why: 'It is at the dock' })).status).toBe(200);
    expect((await queue(t, gus)).filter((r) => r.title === 'Price labels print half').map((r) => r.desk)).toEqual(['Harbor']);
  });

  test('work by the usual answers until the one who runs the desk decides another, and from that moment by theirs; only its owner decides who may ask', async () => {
    const t = await shop();
    const { ada, bob, cy, gus, hal } = t.made;
    const decide = async (who: Who, question: string, body: unknown) => (await t.json(`/api/v1/playbook/shop/${question}`, { method: 'PUT', headers: who.headers, body: JSON.stringify({ new: 'We changed this', ...(body as object) }) })).status;
    const asks = async (who: Who, question: string) => {
      const v = (await pageModel(t, `/playbook/shop/${question}`, who.headers, 'playbook')).view;
      if (v.at !== 'ask') throw new Error('no question');
      return v;
    };
    // Nobody decided yet: an agent reads the usual answers, decides nothing, and someone off the desk reads none of it.
    expect(JSON.stringify((await pageModel(t, '/playbook/shop', gus.headers, 'playbook')).view)).toContain('Whoever is free takes the next ticket.');
    expect([await decide(gus, 'take', { pick: ['manager'] }), await decide(hal, 'who-asks', { pick: ['named'] }), await decide(hal, 'take', { pick: ['nobody'] })]).toEqual([403, 403, 400]);
    expect([await status(t, gus, '/playbook/shop/take'), (await status(t, cy, '/playbook/shop')) >= 400]).toEqual([403, true]);

    expect(await decide(hal, 'take', { pick: ['manager'] })).toBe(200);
    const held = (await queue(t, gus)).find((r) => r.key === 'ASK-1')!;
    expect((await t.json('/api/v1/service-desk/take', { method: 'POST', headers: gus.headers, body: JSON.stringify({ ticket: held.id }) })).status).toBe(403);
    expect(await take(t, gus)).toBe('/w/harbor/work/HAR-1');

    // An answer that is a setting is the setting: each side shows what the other wrote.
    expect(await decide(hal, 'answer', { pick: ['2h'] })).toBe(200);
    const lanes = async () => (await t.ctx.db.query<{ lanes: { name: string; targets?: { answer?: number } }[] }>("select settings -> 'lanes' as lanes from workspaces where slug = 'shop'"))[0]!.lanes;
    const were = await lanes();
    expect(were.map((l) => l.targets?.answer)).toEqual(were.map(() => 2));
    await t.json('/api/v1/workspaces/shop', { method: 'PATCH', headers: ada.headers, body: JSON.stringify({ settings: { lanes: were.map((l) => ({ ...l, targets: { answer: 4 } })) } }) });
    expect((await asks(hal, 'answer')).answer.pick).toEqual(['4h']);
    await t.json('/api/v1/workspaces/shop', { method: 'PATCH', headers: ada.headers, body: JSON.stringify({ settings: { lanes: null } }) });
    expect((await asks(hal, 'answer')).parts.find((x) => x.on)?.decided).toBe(false);

    expect(await decide(ada, 'who-asks', { pick: ['named'] })).toBe(200);
    expect((await t.json('/api/v1/items', { method: 'PUT', headers: { ...bob.headers, 'idempotency-key': 'late' }, body: JSON.stringify({ kind: 'ASK', title: 'The scale reads high', body: 'By a few grams.' }) })).status).toBeGreaterThanOrEqual(400);
  });

  test('ask a customer who went quiet as often as they decided, then the ticket closes by itself, and the customer\'s next word opens it again', async () => {
    const t = await shop();
    const org = t.made.gus.principal.orgId;
    const say = (who: string, body: Record<string, unknown>) => t.json('/api/v1/items/ASK-1/notes', { method: 'POST', headers: press(t, who), body: JSON.stringify({ audience: 'public', ...body }) });
    const state = async (): Promise<string> => (await t.ctx.db.query<{ class: string }>("select class from items where key = 'ASK-1'"))[0]!.class;
    const late = Date.now() + 40 * 86_400_000;
    await t.json('/api/v1/playbook/shop/chase', { method: 'PUT', headers: t.made.hal.headers, body: JSON.stringify({ pick: ['once'], new: 'We ask once, then close' }) });
    const wait = { then: { what: 'wait', at: new Date(Date.now() + 3_600_000).toISOString() } };
    await say('gus', { text: 'Is the light red?', ...wait });
    // Asked once: silence brings it back to ask again, and closes nothing.
    expect([await deskQuiet(t.ctx, org, late), await state()]).toEqual([0, 'not-started']);
    await say('gus', { text: 'Did you see my question?', ...wait });
    expect([await deskQuiet(t.ctx, org), await deskQuiet(t.ctx, org, late), await state()]).toEqual([0, 1, 'done']);
    await say('bob', { text: 'Sorry, I was away. It is red.' });
    expect([await deskQuiet(t.ctx, org), await state()]).toEqual([1, 'not-started']);
    expect(await deskQuiet(t.ctx, org, late)).toBe(0);
  });

  test('follow the steps its manager wrote: a tick keeps who and when through a change of the list, a step for later brings the ticket back, and an agent reads the same steps', async () => {
    const t = await shop();
    const { gus, hal, cy } = t.made;
    const write = (who: Who, body: unknown, id = '') => t.json(`/api/v1/playbook/shop/plays${id && `/${id}`}`, { method: id ? 'PUT' : 'POST', headers: who.headers, body: JSON.stringify({ new: 'We wrote down what to do', ...(body as object) }) });
    const list = { title: 'A till will not open', steps: [{ text: 'Ask for a full restart' }, { kind: 'call', who: 'Bob', text: 'Call the till maker' }, { kind: 'later', when: '1d', text: 'Check that it still opens' }] };
    expect([(await write(gus, list)).status, (await write(hal, { ...list, types: ['no-such-type'] })).status, (await write(hal, { ...list, steps: [{ kind: 'call', text: 'Call them' }] })).status]).toEqual([403, 400, 400]);
    const made = (await write(hal, list)).body as unknown as { id: string; steps: { id: string; text: string }[] };
    const page = async (key: string) => (await pageModel(t, `/w/shop/work/${key}`, gus.headers, 'ticket')).view.play?.on;
    // The till's ticket finds it by its words, and the printer's does not.
    expect([(await page('ASK-2'))?.title, await page('ASK-1')]).toEqual(['A till will not open', undefined]);
    const tick = (who: Who, step: number, done = true) => t.json('/api/v1/service-desk/step', { method: 'POST', headers: { ...who.headers, 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify({ ticket: 'ASK-2', play: made.id, step: made.steps[step]!.id, done }) });
    expect((await tick(cy, 0)).status).toBeGreaterThanOrEqual(400);
    expect([(await tick(gus, 0)).status, (await tick(gus, 1)).status]).toEqual([200, 200]);
    const step = (await t.ctx.db.query<{ next: { what: string; at: string } }>("select next from items where key = 'ASK-2'"))[0]!.next;
    expect([step.what, Date.parse(step.at) > Date.now()]).toEqual(['write', true]);
    // The first step leaves the list and the second reads anew: what was done stays done, by whom.
    expect((await write(hal, { ...list, steps: [{ ...list.steps[1], id: made.steps[1]!.id, text: 'Ring the till maker' }, { ...list.steps[2], id: made.steps[2]!.id }] }, made.id)).status).toBe(200);
    expect((await page('ASK-2'))!.steps.map((s) => [s.text, s.done !== undefined])).toEqual([['Ask for a full restart', true], ['Ring the till maker', true], ['Check that it still opens', false]]);
    const done = await t.ctx.db.query<{ actor_id: string }>("select e.actor_id from item_events e join items i on i.id = e.item_id where i.key = 'ASK-2' and e.type = 'play'");
    expect(done.map((e) => e.actor_id)).toEqual([gus.principal.userId, gus.principal.userId]);
    expect(await (await agent(t, gus.headers)).call('vantage_read', { addresses: ['ASK-2'] })).toContain('3. Check that it still opens (next)');
  });

  test('read what is new from the moment it changes until they say they read it, and whoever runs the desk sees who has not', async () => {
    const t = await shop();
    const { gus, fay, hal } = t.made;
    const put = async (body: unknown) => (await t.json('/api/v1/playbook/shop/take', { method: 'PUT', headers: hal.headers, body: JSON.stringify(body) })).status;
    const news = async (who: Who) => (await pageModel(t, '/desk', who.headers, 'service-desk')).view.news;
    // A change somebody else works by goes out with a line, and the same answer again says nothing.
    expect([await put({ pick: ['manager'] }), await put({ pick: ['manager'], new: 'Hal gives out every ticket.', why: 'two people took the same one' })]).toEqual([400, 200]);
    expect(await put({ pick: ['manager'] })).toBe(200);
    expect([(await news(gus)).map((n) => n.line), (await news(hal)).length]).toEqual([['Hal gives out every ticket'], 0]);
    const knows = async () => {
      const v = (await pageModel(t, '/playbook/shop', hal.headers, 'playbook')).view;
      if (v.at !== 'parts') throw new Error('not the parts');
      return v.know!.map((k) => [k.line, k.read.length, k.not.length]);
    };
    expect(await knows()).toEqual([['Hal gives out every ticket', 0, 2]]);
    const [line] = await news(gus);
    expect((await t.json('/api/v1/playbook/shop/read', { method: 'POST', headers: gus.headers, body: JSON.stringify({ ids: [line!.id] }) })).status).toBe(204);
    expect([(await news(gus)).length, (await news(fay)).length, await knows()]).toEqual([0, 1, [['Hal gives out every ticket', 1, 1]]]);
    // Someone who starts after the change learned the desk as it is.
    await t.ctx.db.query("update desk_people set created_at = now() + interval '1 minute' where subject_id = $1", [fay.principal.userId]);
    expect(await news(fay)).toEqual([]);
  });

  test('have a Playbook an agent reads and changes as text: a write decides only what it changed, under one line, and none of it when any part is wrong', async () => {
    const t = await shop();
    const { ada, gus, hal } = t.made;
    const [runs, works] = [await agent(t, hal.headers), await agent(t, gus.headers)];
    const text = () => works.call('vantage_read', { addresses: ['playbook/shop'] });
    expect(await text()).toContain('says: Whoever is free takes the next ticket.');
    expect(await runs.call('vantage_outline', { address: 'playbook/shop' })).toContain('pick one of: ');
    const write = (who: typeof runs, doc: string) => who.call('vantage_write', { writes: [{ address: 'playbook/shop', text: doc }] }).catch((e: Error) => e.message);
    const rows = async () => (await t.ctx.db.query<{ question: string }>('select question from playbook_answers order by at')).map((r) => r.question);
    const good = `answers:\n  take: { pick: [manager] }\n  chase: { pick: [once] }\nplays:\n  - title: A till will not open\n    steps: [{ text: Ask for a full restart }]\n`;
    await write(works, `${good}new: Mine now\n`);
    await write(runs, good);
    await write(runs, `${good.replace('[once]', '[no-such-pick]')}new: We moved some things\n`);
    // Who may ask is the owner's alone, so nothing beside it holds either.
    await write(runs, `${good.replace('answers:', 'answers:\n  who-asks: { pick: [named] }')}new: We moved some things\n`);
    expect(await rows()).toEqual([]);
    expect(await write(runs, `${good}new: Hal gives out tickets\n`)).toContain('take, chase, "A till will not open"');
    expect(await rows()).toEqual(['take', 'chase']);
    expect((await pageModel(t, '/desk', gus.headers, 'service-desk')).view.news.map((n) => n.line)).toEqual(['Hal gives out tickets']);
    const whole = (await t.json('/api/v1/playbook/shop/plays', { headers: ada.headers })).body as { plays: { id: string }[] };
    expect(await write(runs, `plays:\n  - { id: ${whole.plays[0]!.id}, title: A till will not open, steps: [{ text: Ask for a full restart }] }\n`)).toBeDefined();
    expect((await t.json('/api/v1/playbook/shop/plays', { headers: ada.headers })).body).not.toEqual({ plays: [] });
  });

  test('send a reply Sprout wrote from what the customer may read: never a note of the team, never a number nobody gave', async () => {
    const t = await shop({ env: { AI_KEY_KIND: 'claude-subscription', AI_API_KEY: 'test-token', AI_MODEL: 'claude-test' } });
    const note = (who: string, text: string, audience: string) => t.json('/api/v1/items/ASK-2/notes', { method: 'POST', headers: press(t, who), body: JSON.stringify({ text, audience }) });
    await t.json('/api/v1/playbook/shop/plays', { method: 'POST', headers: t.made.hal.headers, body: JSON.stringify({ new: 'We have steps for tills', title: 'A till will not open', steps: [{ kind: 'reply', text: 'Ask for a full restart' }] }) });
    await note('gus', 'The warranty ran out, so stall them', 'team');
    await note('bob', 'The drawer clicks and stays shut', 'public');
    const draft = async () => (await t.json('/api/v1/service-desk/draft', { method: 'POST', headers: press(t, 'gus'), body: JSON.stringify({ ticket: 'ASK-2' }) })).body as { ask?: string; said?: string; failed?: unknown };
    let read = '';
    const say = (reply: string) => draftPass(t.ctx, { model: 'claude-test', ask: async (r) => ((read = JSON.stringify(r)), { text: JSON.stringify({ reply }), model: r.model, usage: { input: 9, output: 9, cacheRead: 0, cacheWrite: 0 } }) });
    expect(await draft()).toMatchObject({ ask: expect.any(String) });
    await say('Please restart the till. A new one costs $450.');
    expect(read).toContain('The drawer clicks');
    expect(read).not.toContain('warranty');
    expect(JSON.stringify(await draft())).not.toContain('450');
    await say('Please turn the till off and on once. I will write again {when}.');
    expect((await draft()).said).toBe('Please turn the till off and on once. I will write again {when}.');
  });

  test('have work given out, taken back, and covered by whoever runs the desk alone, and nobody works a ticket that is not theirs because someone is away', async () => {
    const t = await shop();
    const { cy, gus, fay, hal } = t.made;
    const press_ = (who: Who, method: string, path: string, body: unknown) => t.json(`/api/v1/${path}`, { method, headers: who.headers, body: JSON.stringify(body) }).then((r) => r.status);
    const team = async (who: Who, slug = 'shop') => (await pageModel(t, `/desk/team/${slug}`, who.headers, 'desk-team')).view;
    const has = async (who: Who) => (await queue(t, who)).filter((r) => r.mine).map((r) => [r.title, r.covered ?? false]);
    const [labels, till] = (await queue(t, hal)).map((r) => r.id) as [string, string];
    const give = (who: Who, id: string, to: string | null) => press_(who, 'POST', 'service-desk/give', { desk: 'shop', give: [{ id, to }] });
    const day = (n: number): string => dayOf(Date.now() + n * 86_400_000);

    expect([await give(gus, labels, 'gus@example.com'), await give(hal, labels, 'cy@example.com'), await give(hal, labels, 'gus@example.com'), await give(hal, till, 'fay@example.com')]).toEqual([403, 404, 200, 200]);
    expect([await has(gus), await has(fay)]).toEqual([[['Price labels print half', false]], [['Till 3 will not open', false]]]);
    expect(await give(hal, till, null)).toBe(200);
    expect([(await has(fay)).length, (await team(gus)).needs]).toEqual([0, []]);

    // Only for themselves, or by whoever runs the desk.
    const away = (who: Who, body: object) => press_(who, 'PUT', 'service-desk/away', { desk: 'shop', ...body });
    expect([await away(fay, { who: 'gus@example.com', back: day(3) }), await away(cy, { back: day(3) }), await away(gus, { back: day(0) }), await away(gus, { back: day(3) })]).toEqual([403, 403, 400, 204]);
    expect((await team(hal)).needs.map((n) => n.title)).toContainEqual(expect.stringMatching(/^gus is off until .*, and nobody covers$/i));
    expect(await has(fay)).toEqual([]);
    expect(await away(hal, { who: 'gus@example.com', back: day(3), cover: 'fay@example.com' })).toBe(204);
    expect(await has(fay)).toEqual([['Price labels print half', true]]);
    // Nobody covers, and the desk decided that anyone may take them then.
    await away(hal, { who: 'gus@example.com', back: day(3) });
    expect(await take(t, fay, labels)).not.toBe('/w/shop/work/ASK-1');
    await t.json('/api/v1/playbook/shop/cover', { method: 'PUT', headers: hal.headers, body: JSON.stringify({ pick: ['desk'], new: 'They go back to the desk' }) });
    expect(await take(t, hal, labels)).toBe('/w/shop/work/ASK-1');
    expect(await away(gus, { back: null })).toBe(204);
    expect((await team(hal)).people.some((p) => p.off)).toBe(false);
  });

  test('are never held to a call that came while the desk was closed', () => {
    // The desk works weekdays from 9 to 5, and it is Wednesday at noon.
    const calendar = {
      between: (from: number, to: number): number => {
        let n = 0;
        for (let at = from; at < to; at += Math.min(3_600_000, to - at)) if (new Date(at).getUTCDay() % 6 && new Date(at).getUTCHours() >= 9 && new Date(at).getUTCHours() < 17) n += Math.min(3_600_000, to - at);
        return n;
      },
    };
    const call = (at: string, rang: readonly string[], by?: string) => ({ blueprint: 'call', key: at, title: 'Call', fields: { started_at: at, outcome: by ? 'answered' : 'unanswered' }, relations: { rang: rang.map((key) => ({ blueprint: 'person', key, title: key })), agents: by ? [{ blueprint: 'person', key: by, title: by }] : [] } });
    const c = callHours(
      [call('2026-12-16T10:05:00Z', ['gus'], 'gus'), call('2026-12-15T12:10:00Z', []), call('2026-12-14T13:10:00Z', []), call('2026-12-14T12:30:00Z', ['gus']), call('2026-12-15T12:40:00Z', ['gus'], 'gus'), call('2026-12-15T20:00:00Z', []), call('2026-12-13T12:00:00Z', []), call('2026-12-01T12:00:00Z', [])],
      calendar,
      Date.parse('2026-12-16T12:00:00Z'),
    );
    expect(c.hours.filter((h) => h.answered + h.missed + h.nobody)).toEqual([{ hour: 10, answered: 1, missed: 0, nobody: 0 }, { hour: 12, answered: 1, missed: 1, nobody: 1 }, { hour: 13, answered: 0, missed: 0, nobody: 1 }]);
    // The Sunday and the one three weeks ago are on no day it counts.
    expect([c.days, `${c.lead}${c.rest}`]).toEqual([5, 'All three missed calls came from 12 to 2, when one person took calls. One more came while the desk was closed.']);
  });
});
