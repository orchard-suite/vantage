/** Who approves a request before its team may accept it (VAN-3155 point 8): people, a team, and a person its asker names, each asked once, and never the asker. */
import { describe, expect, test } from 'bun:test';
import { headVersionOf, personCheck, world } from '../testing.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError } from '../http.ts';
import { agent } from '../mcp/testing.ts';
import { openingOf } from '../sprout/about.ts';
import { itemAgents } from '../web/item-runs-data.ts';
import { publicItem } from '../web/public-item.ts';
import { findItem, findReadable } from './access.ts';
import { answerQuestion, withdrawQuestion } from './questions.ts';
import { find } from './read.ts';
import { link, move, note, put } from './write.ts';
import { createWorker } from '../worker/loop.ts';

const kindYaml = (types: string) => `title: Shop requests
kind:
  prefix: ASK
  name: Shop requests
  base: request
  labels: [{ name: manager, type: text, title: Your manager }, { name: cost, type: number, title: What it costs }]
  types: [${types}]
views: []
`;
const TYPES = [
  '{ name: spend, nature: problem, asks: [manager, cost], approvers: [cy@example.com, "team:legal", "label:manager"], open: true }',
  '{ name: access, nature: problem, approvers: [cy@example.com] }',
  '{ name: broken-till, nature: problem }',
];

const shop = world(async (t) => {
  // ada runs the shop. bob, cy, dan, and eve only file there; eve and bob are the legal team.
  const [ada, bob, cy, dan, eve] = [await t.bearer('ada'), await t.bearer('bob'), await t.bearer('cy'), await t.bearer('dan'), await t.bearer('eve')];
  const ws = (await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Shop' }) })).body as { slug: string };
  const org = ada.principal.orgId;
  await t.ctx.db.query("insert into teams (id, org_id, slug, name) values ('t-legal', $1, 'legal', 'Legal')", [org]);
  await t.ctx.db.query("insert into team_members (org_id, team_id, user_id) values ($1, 't-legal', $2), ($1, 't-legal', $3)", [org, eve.principal.userId, bob.principal.userId]);
  for (const yaml of [kindYaml(TYPES.join(', ')), 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n']) expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  await personCheck(t.ctx.db, ws.slug);
  return { ada, bob, cy, dan, eve, slug: ws.slug };
});

type Who = { readonly principal: Principal };
const refusal = (run: Promise<unknown>): Promise<HttpError> => run.then(() => { throw new Error('not refused'); }, (e: unknown) => e as HttpError);

async function seeded() {
  const t = await shop();
  const { ctx } = t;
  const { ada } = t.made;
  let n = 0;
  const k = () => `k${n++}`;
  const names = new Map(Object.entries(t.made).flatMap(([name, x]) => (typeof x === 'object' ? [[x.principal.userId, name] as const] : [])));
  const item = async (key: string) => (await findItem(ctx, ada.principal, key)).item;
  /** Whom each open approval question asks. */
  const asked = async (key: string) => (await item(key)).questions.filter((q) => q.approval).map((q) => q.to.map((o) => names.get(o.id) ?? o.id).join('+')).sort();
  const spend = (labels: Record<string, string | number> = {}) => put(ctx, t.made.bob.principal, { kind: 'ASK', title: 'A card reader', body: 'The old one is broken.', labels: { type: 'spend', manager: 'dan@example.com', cost: 40, ...labels } }, k());
  const says = (who: Who, key: string, option: string, text?: string) => answerQuestion(ctx, who.principal, key, { option, ...(text ? { text } : {}) }, k());
  /** Accepts a request with work named, or answers why not. */
  const accept = async (key: string) => move(ctx, ada.principal, key, { to: 'accepted' }, k()).then(() => 'accepted', (e: unknown) => (e as HttpError).message);
  const works = async (key: string) => {
    const made = await put(ctx, ada.principal, { kind: 'SW', title: 'Buy a card reader' }, k());
    await link(ctx, ada.principal, key, { rel: 'proof', target: made.key! }, k());
  };
  return { t, ...t.made, k, item, asked, spend, says, accept, works };
}

describe("a request's approvers", () => {
  test('nobody is asked, or the accept goes through before every approver said yes', async () => {
    const { t, bob, cy, dan, eve, asked, spend, says, accept, works, item, k, ada } = await seeded();
    const { ctx } = t;
    await spend();
    await works('ASK-1');
    // bob asked, so the legal team is asked through its other member, and never bob.
    expect(await asked('ASK-1')).toEqual(['cy', 'dan', 'eve']);
    // Each is told, since nothing else would bring them to a space they do not open.
    expect((await ctx.db.query<{ email: string }>("select u.email from notifications n join users u on u.id = n.user_id where n.title like '%asks you on ASK-1%' order by 1")).map((r) => r.email)).toEqual(['cy@example.com', 'dan@example.com', 'eve@example.com']);
    const none = await accept('ASK-1');
    for (const x of ['cy@example.com', 'team:legal', 'dan@example.com']) expect(none).toContain(x);
    expect((await refusal(says(bob, 'ASK-1', 'Approve'))).status).toBe(409);
    expect((await refusal(says(ada, 'ASK-1', 'Approve'))).status).toBeGreaterThanOrEqual(400);
    await says(cy, 'ASK-1', 'Approve');
    await says(eve, 'ASK-1', 'Approve');
    const one = await accept('ASK-1');
    expect(one).toContain('It waits for dan@example.com to approve it');
    expect(one).not.toContain('cy@example.com');
    // Neither the team nor the owner takes the question back to get past it.
    expect((await refusal(withdrawQuestion(ctx, ada.principal, 'ASK-1', { note: 'Not needed.' }, k()))).status).toBeGreaterThanOrEqual(400);
    // Words alone decide nothing, and an agent answers for nobody.
    expect((await refusal(answerQuestion(ctx, dan.principal, 'ASK-1', { text: 'Fine by me.' }, k()))).status).toBe(400);
    expect((await refusal(answerQuestion(ctx, { ...dan.principal, agent: { id: 'a1', label: 'x' } } as Principal, 'ASK-1', { option: 'Approve' }, k()))).status).toBe(403);
    await says(dan, 'ASK-1', 'Approve');
    expect(await accept('ASK-1')).toBe('accepted');
    expect((await item('ASK-1')).questions).toEqual([]);
    // A type with no approvers asks nobody and waits for nobody.
    await put(ctx, bob.principal, { kind: 'ASK', title: 'The till will not open', labels: { type: 'broken-till' } }, k());
    await works('ASK-3');
    expect([await asked('ASK-3'), await accept('ASK-3')]).toEqual([[], 'accepted']);
  });

  test('a yes given to one ask passes another, once the words or the type change under it', async () => {
    const { t, ada, bob, cy, eve, dan, asked, spend, says, accept, works, item, k } = await seeded();
    const { ctx } = t;
    await spend();
    await works('ASK-1');
    for (const who of [cy, eve, dan]) await says(who, 'ASK-1', 'Approve');
    await put(ctx, bob.principal, { item: 'ASK-1', body: 'Ten new ones, please.' }, k());
    expect(await asked('ASK-1')).toEqual(['cy', 'dan', 'eve']);
    expect(await accept('ASK-1')).toContain('cy@example.com');
    // The question they had open is a new one now, so a page that is behind answers nothing.
    const old = (await item('ASK-1')).questions[0]!.id;
    await put(ctx, bob.principal, { item: 'ASK-1', title: 'Ten card readers' }, k());
    expect((await refusal(answerQuestion(ctx, cy.principal, 'ASK-1', { option: 'Approve', question: old }, k()))).status).toBe(409);
    // What the team writes for its agent is no word an approver read.
    await says(cy, 'ASK-1', 'Approve');
    await put(ctx, ada.principal, { item: 'ASK-1', body: 'Ten new ones, please.\n\n## For the agent\n\nOrder from the usual place.' }, k());
    expect(await asked('ASK-1')).toEqual(['dan', 'eve']);
    // The team names another manager: only the new one is asked, and never the asker.
    await put(ctx, ada.principal, { item: 'ASK-1', labels: { manager: 'eve@example.com' } }, k());
    expect(await asked('ASK-1')).toEqual(['eve', 'eve']);
    expect((await refusal(put(ctx, ada.principal, { item: 'ASK-1', labels: { manager: 'bob@example.com' } }, k()))).message).toContain('nobody approves their own');
    // One yes serves both approvers eve is.
    await says(eve, 'ASK-1', 'Approve');
    expect([await asked('ASK-1'), await accept('ASK-1')]).toEqual([[], 'accepted']);
    // A type sent with the accept is judged by its own approvers.
    await put(ctx, bob.principal, { kind: 'ASK', title: 'The till will not open', labels: { type: 'broken-till' } }, k());
    await works('ASK-3');
    expect((await refusal(move(ctx, ada.principal, 'ASK-3', { to: 'accepted', labels: { type: 'access' } }, k()))).message).toContain('cy@example.com');
  });

  test("an approver's no leaves the request open, or its asker without the reason", async () => {
    const { t, bob, cy, asked, spend, says, item } = await seeded();
    await spend();
    expect((await refusal(says(cy, 'ASK-1', 'Decline'))).message).toContain('says why');
    await says(cy, 'ASK-1', 'Decline', 'We buy no more readers this year.');
    const after = await item('ASK-1');
    expect([after.state, after.questions]).toEqual(['declined', []]);
    expect(await asked('ASK-1')).toEqual([]);
    expect(JSON.stringify((await t.json('/api/v1/items/ASK-1/notes', { headers: bob.headers })).body)).toContain('We buy no more readers this year.');
    expect(JSON.stringify(await t.ctx.db.query('select title, body from notifications where user_id = $1', [bob.principal.userId]))).toContain('We buy no more readers this year.');
    // The asker answers back: whoever said no is asked again, as is everyone who never answered.
    await move(t.ctx, bob.principal, 'ASK-1', { to: 'new', note: 'This one is a gift.' }, 'back');
    expect(await asked('ASK-1')).toEqual(['cy', 'dan', 'eve']);
  });

  test('an approver reads a word of the team, or anything else in the space', async () => {
    const { t, ada, bob, cy, spend, says, k } = await seeded();
    const { ctx } = t;
    await put(ctx, bob.principal, { kind: 'ASK', title: 'The till will not open', labels: { type: 'broken-till' } }, k());
    await put(ctx, bob.principal, { kind: 'ASK', title: 'A key', body: 'For the north store.', labels: { type: 'access' } }, k());
    await note(ctx, ada.principal, 'ASK-2', 'The zebra budget is short.', k());
    const reads = async () => {
      const his = await agent(t, cy.headers);
      const all = [await his.call('vantage_read', { addresses: ['ASK-2'] }), await his.call('vantage_read', { addresses: ['ASK-2#notes'] }), await his.call('vantage_read', { addresses: ['ASK-2#history'] }), JSON.stringify((await t.json('/api/v1/items/ASK-2', { headers: cy.headers })).body)].join('\n');
      return { publicly: (await findReadable(ctx, cy.principal, 'ASK-2')).publicly, words: all.includes('For the north store.'), team: all.includes('zebra'), others: (await find(ctx, cy.principal, { kinds: ['ASK'], publicly: true })).rows.map((r) => r.key) };
    };
    const shown = { publicly: true as const, words: true, team: false, others: ['ASK-2'] };
    expect(await reads()).toEqual(shown);
    expect((await refusal(findReadable(ctx, cy.principal, 'ASK-1'))).status).toBe(404);
    // Their card says what they decide on, and asks for the reason with a no.
    const page = await publicItem(ctx, cy.principal, await findReadable(ctx, cy.principal, 'ASK-2'));
    expect(page.card).toMatchObject({ kind: 'approval', choices: [{ label: 'Approve' }, { label: 'Decline', note: 'needed' }] });
    await says(cy, 'ASK-2', 'Approve');
    expect(await reads()).toEqual(shown);
    // The asker's view names who is left.
    await spend();
    const his = await agent(t, bob.headers);
    expect(await his.call('vantage_read', { addresses: ['ASK-3'] })).toContain('It waits for cy@example.com, team:legal and dan@example.com to approve it.');
    // The team is not asked for them, on its page or in a chat opened from it.
    const own = await findItem(ctx, ada.principal, 'ASK-3');
    expect((await itemAgents(ctx, ada.principal, own, true)).runs.question).toBeUndefined();
    const chat = await openingOf(ctx, ada.principal, { item: 'ASK-3' });
    expect([chat.about.text.includes('It waits for cy@example.com'), chat.about.text.includes('The question it asks')]).toEqual([true, false]);
    expect((await publicItem(ctx, bob.principal, await findReadable(ctx, bob.principal, 'ASK-3'))).approval?.waits).toEqual(['cy@example.com', 'team:legal', 'dan@example.com']);
  });

  test("an asker approves their own request, or a type's list names nobody who can", async () => {
    const { t, ada, bob, cy, slug, asked, spend, accept, works, k } = await seeded();
    const { ctx } = t;
    for (const manager of ['bob@example.com', 'gone@example.com', '']) expect((await refusal(spend({ manager }))).status).toBe(400);
    // cy asks for what only cy approves: it is filed, and waits for the team to name someone else.
    await put(ctx, cy.principal, { kind: 'ASK', title: 'A key', labels: { type: 'access' } }, k());
    await works('ASK-1');
    expect(await asked('ASK-1')).toEqual([]);
    expect(await accept('ASK-1')).toContain('nobody approves their own request');
    // With another approver, the refusal still says the asker's own yes does not count.
    await put(ctx, cy.principal, { kind: 'ASK', title: 'A card reader', labels: { type: 'spend', manager: 'dan@example.com', cost: 4 } }, k());
    expect(await asked('ASK-3')).toEqual(['dan', 't-legal']);
    expect(await accept('ASK-3')).toContain('their own yes does not count');

    const doc = (await ctx.db.query<{ slug: string }>("select d.slug from documents d join item_kinds x on x.document_id = d.id where x.name = 'Shop requests'"))[0]!.slug;
    const save = async (types: string) => {
      const r = await t.json(`/api/v1/workspaces/${slug}/documents/${doc}`, { method: 'PUT', headers: ada.headers, body: JSON.stringify({ yaml: kindYaml(types), expectedVersion: await headVersionOf(t, slug, doc) }) });
      return `${r.status} ${JSON.stringify(r.body)}`;
    };
    expect(await save('{ name: access, nature: problem, approvers: [gone@example.com] }')).toContain('no such person');
    expect(await save('{ name: access, nature: problem, approvers: ["label:manager"] }')).toContain('add manager to its asks');
    expect(await save('{ name: access, nature: problem, asks: [cost], approvers: ["label:cost"] }')).toContain('make cost a text label');
    // A new list of approvers reaches the requests already open.
    expect(await save(TYPES.join(', ').replace('access, nature: problem, approvers: [cy@example.com]', 'access, nature: problem, approvers: [bob@example.com]'))).toStartWith('200');
    await createWorker(t.ctx).drain();
    expect(await accept('ASK-1')).toContain('bob@example.com');
  });
});
