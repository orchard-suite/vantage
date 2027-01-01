/** Who reads what of a request (VAN-3155 points 10 to 12): its team reads it whole, and its asker, a watcher, and while it is open everyone who may file there read its public view, on every way out. */
import { describe, expect, test } from 'bun:test';
import { pageModel, personCheck, world } from '../testing.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError } from '../http.ts';
import { agent } from '../mcp/testing.ts';
import { paletteSearch } from '../palette/search.ts';
import { askedAt, openingAsked } from '../sprout/thing-chat.ts';
import { PAGE_HEADER } from '../web/app-paths.ts';
import { findItem, findReadable } from './access.ts';
import { align } from './align.ts';
import { editNote } from './note-fix.ts';
import { settleNote } from './note-thread.ts';
import { answerQuestion, ask } from './questions.ts';
import { cardOf, find } from './read.ts';
import { featureRows } from '../web/item-crossing.ts';
import { suggest } from './suggest.ts';
import { claim, finish } from './work.ts';
import { attach, link, move, note, put, watch } from './write.ts';
import { askedBy } from './asked.ts';

/** In every word the team keeps to itself. */
const TEAM = 'zebra';

const KINDS = [
  'title: Shop requests\nkind: { prefix: ASK, name: Shop requests, base: request }\nviews: []\n',
  'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n',
];

const shop = world(async (t) => {
  // ada runs the shop. bob, cy, and dan only file there.
  const [ada, bob, cy, dan] = [await t.bearer('ada'), await t.bearer('bob'), await t.bearer('cy'), await t.bearer('dan')];
  const make = async (name: string, kinds: readonly string[]) => {
    const ws = (await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name }) })).body as { slug: string };
    for (const yaml of kinds) expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
    return ws.slug;
  };
  const slug = await make('Shop', KINDS);
  const vault = await make('Vault', ['title: Vault work\nkind: { prefix: VLT, name: Vault work, base: work-item }\nviews: []\n']);
  await t.ctx.db.query("update workspaces set level = 'restricted' where slug = $1", [vault]);
  await personCheck(t.ctx.db, slug);
  return { ada, bob, cy, dan, slug, vault };
});

const refusal = (run: Promise<unknown>): Promise<HttpError> => run.then(() => { throw new Error('not refused'); }, (e: unknown) => e as HttpError);

/** A request of bob's, worked by the shop: every part of it that is the team's says so. */
async function worked(labels: Record<string, string> = { type: 'change' }) {
  const t = await shop();
  const { ada, bob } = t.made;
  let n = 0;
  const k = () => `k${n++}`;
  const file = async (who: { principal: Principal }, name: string) => (await attach(t.ctx, who.principal, 'ASK-1', { name, contentType: 'text/plain', body: new TextEncoder().encode(name) }, k())).file!;
  await put(t.ctx, bob.principal, { kind: 'ASK', title: 'A refund page', labels, body: 'Shoppers ask for one.' }, k());
  await put(t.ctx, ada.principal, { item: 'ASK-1', body: `Shoppers ask for one.\n\n## For the agent\n\nThe ${TEAM} table holds refunds.` }, k());
  await put(t.ctx, ada.principal, { kind: 'SW', title: 'Build the refund page', body: `The ${TEAM} plan.` }, k());
  await put(t.ctx, ada.principal, { kind: 'VLT', title: `The ${TEAM} ledger` }, k());
  await put(t.ctx, ada.principal, { kind: 'SW', title: `A ${TEAM} neighbour` }, k());
  return { t, ...t.made, k, file };
}

describe('the public view of a request', () => {
  test('its asker finds no word of the team on any way out, and finds every public one', async () => {
    const { t, ada, bob, slug, k, file } = await worked();
    const { ctx } = t;
    await align(ctx, ada.principal, 'ASK-1', { verdict: 'fits', brief: `It fits the ${TEAM} goal.` }, k());
    await suggest(ctx, ada.principal, 'ASK-1', { move: 'accept', values: { work: 'ASK-2' }, why: { work: `The ${TEAM} desk plans it.` }, unsure: `The ${TEAM} budget.` }, k());
    await note(ctx, ada.principal, 'ASK-1', `Check the ${TEAM} contract first.`, k(), { files: [await file(ada, `${TEAM}-contract.txt`)] });
    await file(ada, `${TEAM}-loose.txt`);
    await note(ctx, ada.principal, 'ASK-1', 'Card payments, or cash too?', k(), { audience: 'public', files: [await file(ada, 'choices.txt')] });
    await note(ctx, bob.principal, 'ASK-1', 'Both, please.', k(), { files: [await file(bob, 'receipt.txt')] });
    // What came of a talk is read by whoever read the talk when it was settled, even once the talk is let out.
    const noted = async (text: string, more: Parameters<typeof note>[5]) => {
      await note(ctx, ada.principal, 'ASK-1', text, k(), more);
      return Number((await ctx.db.query<{ position: string }>("select max(position) as position from item_events where type = 'noted'"))[0]!.position);
    };
    const inside = await noted('When can the page open?', { audience: 'team' });
    await settleNote(ctx, ada.principal, 'ASK-1', { id: inside, outcome: `After the ${TEAM} audit.` }, k());
    await editNote(ctx, ada.principal, 'ASK-1', { id: inside, audience: 'public' }, k());
    await settleNote(ctx, ada.principal, 'ASK-1', { id: await noted('Is one page enough?', { audience: 'public' }), outcome: 'One page is enough.' }, k());
    await link(ctx, ada.principal, 'ASK-1', { rel: 'waits-on', target: 'ASK-3', why: `Same ${TEAM} code.` }, k());
    for (const target of ['ASK-2', 'VLT-1']) await link(ctx, ada.principal, 'ASK-1', { rel: 'proof', target }, k());
    await put(ctx, ada.principal, { item: 'ASK-1', owner: 'me' }, k());
    const hub = await agent(t, ada.headers);
    // A ruling is asked of the owner, never of who asked for the work.
    await hub.call('vantage_item', { actions: [{ item: 'ASK-1', ask: `Does ASK-3 replace the ${TEAM} vendor?`, asks: 'ruling', header: `The ${TEAM} vendor`, why: `The ${TEAM} work waits on it.`, choices: [{ label: 'Keep it', line: `Keeps the ${TEAM} vendor as it is.`, pick: true, because: `The ${TEAM} deal holds.` }, { label: 'Replace it', line: `Ends the ${TEAM} deal.` }] }] });
    await hub.call('vantage_item', { actions: [{ item: 'ASK-1', claim: true }] });
    await hub.call('vantage_item', { actions: [{ item: 'ASK-1', finish: { summary: `Read the ${TEAM} logs.`, proof: [`https://example.com/${TEAM}`], handoff: `Mind the ${TEAM} cache.` } }] });
    await move(ctx, ada.principal, 'ASK-1', { to: 'accepted', note: `The ${TEAM} team took it.` }, k());

    const files = (await ctx.db.query<{ id: string; name: string }>('select f.id, f.name from item_files f join items i on i.id = f.item_id where i.key = $1', ['ASK-1']));
    const idOf = (name: string) => files.find((f) => f.name === name)!.id;
    const said: Record<string, string> = {};
    const read = async (name: string, path: string, headers: Record<string, string> = {}) => {
      const r = await t.app.request(path, { headers: { ...bob.headers, ...headers } });
      said[name] = await r.text();
      return r.status;
    };
    const item = '/api/v1/items/ASK-1';
    expect(await read('page', `/w/${slug}/work/ASK-1`)).toBe(200);
    expect(await read('page model', `/w/${slug}/work/ASK-1`, { [PAGE_HEADER]: '1' })).toBe(200);
    for (const [name, path] of [['item', ''], ['history', '/history'], ['notes', '/notes'], ['moves', '/moves'], ['one move', '/moves?to=duplicate']] as const) expect(await read(name, `${item}${path}`)).toBe(200);
    expect(await read('list', '/api/v1/items?asker=me')).toBe(200);
    expect(await read('feed', '/api/v1/changes?after=0&limit=500')).toBe(200);
    expect(await read('its file', `${item}/files/${idOf('choices.txt')}`)).toBe(200);
    for (const name of [`${TEAM}-contract.txt`, `${TEAM}-loose.txt`]) expect(await read(name, `${item}/files/${idOf(name)}`)).toBe(404);
    for (const path of ['/measure', '/ended']) expect(await read(path, `${item}${path}`)).toBeGreaterThanOrEqual(400);

    const his = await agent(t, bob.headers);
    for (const part of ['', '#notes', '#history', '#links', '#files']) said[`text ${part}`] = await his.call('vantage_read', { addresses: [`ASK-1${part}`] });
    for (const part of ['runs', 'alignment', 'footing', 'criteria', 'steps', 'path', 'parts', 'line', 'forecast', 'diff', 'frontier', 'templates', 'toward']) said[`part ${part}`] = (await his.attempt('vantage_read', { addresses: [`ASK-1#${part}`] })).text;
    said['outline'] = (await his.attempt('vantage_outline', { addresses: ['ASK-1'] })).text;
    said['found by its title'] = (await his.attempt('vantage_find', { query: 'refund page' })).text;
    said['palette'] = JSON.stringify(await paletteSearch(ctx, bob.principal, 'refund'));
    said['Sprout'] = JSON.stringify(await openingAsked(ctx, bob.principal, (await askedAt(ctx, bob.principal, 'ASK-1'))!));
    said['notices'] = JSON.stringify(await ctx.db.query('select kind, title, body from notifications where user_id = $1', [bob.principal.userId]));

    // Searching for the team's own word is how it would be guessed at.
    expect((await find(ctx, bob.principal, { q: TEAM, publicly: true })).rows).toEqual([]);
    expect(Object.keys(said).filter((way) => said[way]!.toLowerCase().includes(TEAM))).toEqual([]);

    for (const way of ['page', 'page model', 'item', 'list', 'text ', 'found by its title', 'palette', 'Sprout']) expect([way, said[way]!.includes('A refund page')]).toEqual([way, true]);
    for (const way of ['page model', 'notes', 'history', 'text #notes', 'feed']) expect([way, said[way]!.includes('Card payments, or cash too?'), said[way]!.includes('Both, please.')]).toEqual([way, true, true]);
    expect(said['notices']).toContain('Card payments, or cash too?');
    for (const way of ['page model', 'text #notes']) expect([way, said[way]!.includes('One page is enough.'), said[way]!.includes('When can the page open?')]).toEqual([way, true, true]);
    // The work it became: by its title, and in a restricted space by its state alone.
    const view = JSON.parse(said['item']!) as { body: string; card: { became: { title?: string; key?: string }[]; owner: string } };
    expect(view.card.became.map((w) => w.title)).toEqual(['Build the refund page', undefined]);
    expect(view.card.became.some((w) => w.key)).toBe(false);
    expect(view).toMatchObject({ body: 'Shoppers ask for one.', card: { owner: 'ada@example.com' } });

    // The team reads it whole, each note marked with who it is for.
    const whole = await hub.call('vantage_read', { addresses: ['ASK-1#notes'] });
    expect(whole).toContain(`Check the ${TEAM} contract first.`);
    expect(whole).toMatch(/public/);
    const team = await (await t.app.request(`/w/${slug}/work/ASK-1`, { headers: { ...ada.headers, [PAGE_HEADER]: '1' } })).text();
    expect(team).toContain('"as":"asks"');
    expect(team).toContain('"audience":"public"');
    expect(team).toContain('"audience":"team"');
  });

  test("a picture a public note embeds is its asker's to see while the note embeds it, without what the team said of it", async () => {
    const { t, ada, bob, slug, k } = await worked();
    const { ctx } = t;
    const picture = async (name: string) => (await attach(ctx, ada.principal, 'ASK-1', { name, contentType: 'image/png', body: new TextEncoder().encode(name), caption: `The ${TEAM} plan` }, k())).file!;
    const plan = await picture('plan.png');
    const other = await picture('other.png');
    const opens = async (id: string) => (await t.app.request(`/api/v1/items/ASK-1/files/${id}/view`, { headers: bob.headers })).status;
    await note(ctx, ada.principal, 'ASK-1', 'Here it is: ![the page](plan.png)', k(), { audience: 'public' });
    // A name its asker guesses opens nothing.
    await note(ctx, bob.principal, 'ASK-1', 'And ![this](other.png)?', k());
    expect([await opens(plan), await opens(other)]).toEqual([200, 404]);
    const page = await (await t.app.request(`/w/${slug}/work/ASK-1`, { headers: { ...bob.headers, [PAGE_HEADER]: '1' } })).text();
    expect(page).toContain(`/files/${plan}/view`);
    expect(page).not.toContain(other);
    expect(page).not.toContain(TEAM);
    const [said] = await ctx.db.query<{ position: string }>("select position from item_events where type = 'noted' and data ->> 'text' like 'Here it is%'");
    await editNote(ctx, ada.principal, 'ASK-1', { id: Number(said!.position), text: 'Here it is: ![the page](other.png)' }, k());
    expect([await opens(plan), await opens(other)]).toEqual([404, 200]);
  });

  test('an open request is read by everyone who may file there, a private one by nobody else, and its asker alone moves it between the two', async () => {
    const { t, ada, bob, cy, k } = await worked();
    const { ctx } = t;
    const reads = async (who: { principal: Principal }) => ({
      page: (await findReadable(ctx, who.principal, 'ASK-1').catch(() => undefined))?.publicly,
      list: (await find(ctx, who.principal, { kinds: ['ASK'], publicly: true })).rows.some((r) => r.key === 'ASK-1'),
      search: JSON.stringify(await paletteSearch(ctx, who.principal, 'refund')).includes('ASK-1'),
    });
    const shown = { page: true as const, list: true, search: true };
    const hidden = { page: undefined, list: false, search: false };
    expect(await reads(cy)).toEqual(shown);
    expect((await refusal(findItem(ctx, cy.principal, 'ASK-1'))).status).toBe(403);
    expect((await refusal(put(ctx, cy.principal, { item: 'ASK-1', private: true }, k()))).status).toBe(403);
    await put(ctx, bob.principal, { item: 'ASK-1', private: true }, k());
    expect(await reads(cy)).toEqual(hidden);
    expect(await reads(bob)).toEqual(shown);
    // The team works it and still may not open what its asker keeps private.
    expect((await refusal(put(ctx, ada.principal, { item: 'ASK-1', private: false }, k()))).status).toBeGreaterThanOrEqual(400);
    expect(await reads(cy)).toEqual(hidden);
    await put(ctx, bob.principal, { item: 'ASK-1', private: false }, k());
    expect(await reads(cy)).toEqual(shown);
    // A type that does not say it is open is private, and so is one filed private.
    await put(ctx, bob.principal, { kind: 'ASK', title: 'Where is my refund', labels: { type: 'question' } }, k());
    await put(ctx, bob.principal, { kind: 'ASK', title: 'A quiet refund', labels: { type: 'change' }, private: true }, k());
    expect(JSON.stringify(await paletteSearch(ctx, cy.principal, 'refund'))).not.toMatch(/ASK-[45]/);
    expect((await find(ctx, cy.principal, { kinds: ['ASK'], publicly: true })).rows.map((r) => r.key)).toEqual(['ASK-1']);
    // It is found where a person looks for it, and never fills a list that did not ask for it.
    expect((await find(ctx, cy.principal, { publicly: true })).rows).toEqual([]);
    expect((await refusal(put(ctx, bob.principal, { item: 'ASK-4', private: false }, k()))).message).toContain('question');
  });

  test("a note is the team's unless its writer says public, and only an event its history shows changes that", async () => {
    const { t, ada, bob, k, file } = await worked({ type: 'question' });
    const { ctx } = t;
    const his = async () => (await t.json('/api/v1/items/ASK-1/notes', { headers: bob.headers })).body as { lines: string[] };
    const texts = async () => (await his()).lines.map((l) => l.split('\n\n')[1]!);
    const noted = async (text: string) => Number((await ctx.db.query<{ position: string }>("select e.position from item_events e join items i on i.id = e.item_id where i.key = 'ASK-1' and e.data ->> 'text' = $1", [text]))[0]!.position);
    const at = await file(ada, 'plan.txt');
    const sees = async () => (await t.app.request(`/api/v1/items/ASK-1/files/${at}`, { headers: bob.headers })).status;
    await note(ctx, ada.principal, 'ASK-1', 'We are on it.', k(), { files: [at] });
    expect(await texts()).toEqual([]);
    const id = await noted('We are on it.');
    await editNote(ctx, ada.principal, 'ASK-1', { id, audience: 'public' }, k());
    // A file follows its note.
    expect([await texts(), await sees()]).toEqual([['We are on it.'], 200]);
    await editNote(ctx, ada.principal, 'ASK-1', { id, audience: 'team' }, k());
    expect([await texts(), await sees()]).toEqual([[], 404]);
    expect((await ctx.db.query<{ data: { audience: string } }>("select e.data from item_events e join items i on i.id = e.item_id where i.key = 'ASK-1' and e.type = 'note-audience' order by e.position")).map((e) => e.data.audience)).toEqual(['public', 'team']);
    // The asker's words, a question to them, and the answer they are given are public whoever says otherwise.
    await note(ctx, bob.principal, 'ASK-1', 'Any news?', k());
    const own = await noted('Any news?');
    expect((await refusal(editNote(ctx, ada.principal, 'ASK-1', { id: own, audience: 'team' }, k()))).message).toContain('stays public');
    await ask(ctx, ada.principal, 'ASK-1', 'Which order was it?', k(), { header: 'Which order', words: true, why: 'We look it up.' });
    expect(JSON.stringify((await t.json('/api/v1/items/ASK-1', { headers: bob.headers })).body)).toContain('Which order was it?');
    await answerQuestion(ctx, bob.principal, 'ASK-1', { text: 'Order 12.' }, k());
    await move(ctx, ada.principal, 'ASK-1', { to: 'resolved', note: 'It was paid on Monday.' }, k());
    expect(await texts()).toContain('Moved from new to resolved: It was paid on Monday.');
    const told = async (who: { principal: Principal }) => JSON.stringify(await ctx.db.query('select title, body from notifications where user_id = $1', [who.principal.userId]));
    expect(await told(ada)).toContain('Any news?');
    expect(await told(bob)).toContain('It was paid on Monday.');
  });

  test('its asker changes its words and says it repeats one they can read; a watcher does neither', async () => {
    const { t, ada, bob, cy, k } = await worked();
    const { ctx } = t;
    await put(ctx, bob.principal, { item: 'ASK-1', title: 'A page for refunds', body: 'Shoppers ask each week.' }, k());
    const { item } = await findItem(ctx, ada.principal, 'ASK-1');
    expect(item.title).toBe('A page for refunds');
    // The part for the agent is the team's, so the asker's new words leave it standing.
    const body = (await (await agent(t, ada.headers)).call('vantage_read', { addresses: ['ASK-1'] }));
    expect(body).toContain('Shoppers ask each week.');
    expect(body).toContain(`The ${TEAM} table holds refunds.`);
    expect(JSON.stringify((await t.json('/api/v1/items/ASK-1/history', { headers: bob.headers })).body)).toContain('bob@example.com: changed its title, description');
    await watch(ctx, cy.principal, 'ASK-1', true, k());
    expect((await refusal(put(ctx, cy.principal, { item: 'ASK-1', title: 'Mine now' }, k()))).status).toBe(403);
    expect((await refusal(note(ctx, cy.principal, 'ASK-1', 'Me too', k()))).status).toBe(403);
    expect((await refusal(put(ctx, bob.principal, { item: 'ASK-1', owner: 'bob@example.com' }, k()))).status).toBeGreaterThanOrEqual(400);

    await put(ctx, cy.principal, { kind: 'ASK', title: 'Refunds for shoppers', labels: { type: 'change' } }, k());
    await put(ctx, cy.principal, { kind: 'ASK', title: 'A secret refund', labels: { type: 'change' }, private: true }, k());
    // One they cannot read is not found, as if it were not there.
    expect((await refusal(link(ctx, bob.principal, 'ASK-1', { rel: 'duplicates', target: 'ASK-5' }, k()))).status).toBe(404);
    await link(ctx, bob.principal, 'ASK-1', { rel: 'duplicates', target: 'ASK-4' }, k());
    await move(ctx, bob.principal, 'ASK-1', { to: 'duplicate' }, k());
    const after = (await findItem(ctx, ada.principal, 'ASK-1')).item;
    expect(after.state).toBe('duplicate');
    expect((await t.json('/api/v1/items/ASK-1', { headers: bob.headers })).body).toMatchObject({ card: { repeats: { key: 'ASK-4', title: 'Refunds for shoppers' } } });
  });
});

describe('everything a person asked for, in one list (VAN-3155 point 14)', () => {
  test('holds what they filed and joined in every space, open first, each as its public view says it, even where they open the space whole', async () => {
    const { t, ada, bob, cy, slug, k } = await worked();
    const { ctx } = t;
    const depot = (await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Depot' }) })).body as { slug: string };
    expect((await t.json(`/api/v1/workspaces/${depot.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: 'title: Depot requests\nkind: { prefix: DEP, name: Depot requests, base: request }\nviews: []\n' }) })).status).toBe(201);
    await put(ctx, bob.principal, { kind: 'DEP', title: 'A wider door', labels: { type: 'change' } }, k());
    await put(ctx, cy.principal, { kind: 'DEP', title: 'A ramp', labels: { type: 'change' } }, k());
    await put(ctx, cy.principal, { kind: 'DEP', title: 'Not his', labels: { type: 'change' } }, k());
    const joined = await t.json('/api/v1/items/DEP-2/askers', { method: 'POST', headers: { ...bob.headers, 'content-type': 'application/json', 'idempotency-key': k() }, body: JSON.stringify({}) });
    expect([joined.status, joined.body]).toMatchObject([200, { key: 'DEP-2' }]);
    await put(ctx, bob.principal, { kind: 'ASK', title: 'Never mind this', labels: { type: 'change' } }, k());
    await move(ctx, ada.principal, 'ASK-4', { to: 'declined', note: 'Not now.' }, k());
    // bob joins the shop's team, so he may read all of ASK-1; the list still says its public view alone.
    await t.json(`/api/v1/workspaces/${slug}/members`, { method: 'PUT', headers: ada.headers, body: JSON.stringify({ members: [{ who: 'ada@example.com', role: 'admin' }, { who: 'bob@example.com', role: 'viewer' }] }) });
    await note(ctx, ada.principal, 'ASK-1', 'We start on Monday.', k(), { audience: 'public' });
    await note(ctx, ada.principal, 'ASK-1', `The ${TEAM} budget is short.`, k());
    await put(ctx, ada.principal, { item: 'ASK-1', owner: 'me' }, k());
    await (await agent(t, ada.headers)).call('vantage_item', { actions: [{ item: 'ASK-1', ask: `Does ASK-3 replace the ${TEAM} vendor?`, asks: 'ruling', header: 'The vendor', why: `The ${TEAM} work waits on it.`, choices: [{ label: 'Keep it', line: 'It stays.', pick: true, because: 'It works.' }, { label: 'Replace it', line: 'It goes.' }] }] });
    const his = await agent(t, bob.headers);

    const a = await askedBy(ctx, bob.principal);
    expect(a.rows.map((r) => [r.key, r.space, r.joined ?? false])).toEqual([['DEP-2', 'Depot', true], ['DEP-1', 'Depot', false], ['ASK-1', 'Shop', false], ['ASK-4', 'Shop', false]]);
    expect([a.open, a.closed]).toEqual([3, 1]);
    expect(a.rows.find((r) => r.key === 'ASK-1')!.note).toMatchObject({ text: 'We start on Monday.' });
    const said = { list: JSON.stringify(a), inbox: JSON.stringify((await pageModel(t, '/inbox?tab=requests', bob.headers, 'desk')).view.requests), api: await (await t.app.request('/api/v1/items?list=asked', { headers: bob.headers })).text(), whole: (await his.call('vantage_read', { addresses: ['@me'] })), part: (await his.call('vantage_read', { addresses: ['@me#requests'] })) };
    for (const [way, words] of Object.entries(said)) expect([way, words.includes('A wider door'), words.includes('A ramp'), words.includes('We start on Monday.'), words.toLowerCase().includes(TEAM), words.includes('Not his')]).toEqual([way, true, true, true, false, false]);
  });

  test('a question on one waits in its row, is answered from there, and leaves', async () => {
    const { t, ada, bob, k } = await worked();
    await ask(t.ctx, ada.principal, 'ASK-1', 'Card or cash?', k(), { header: 'Payment', why: 'The page needs one.', choices: [{ label: 'Card', line: 'Card alone.', pick: true, because: 'Most pay so.' }, { label: 'Cash', line: 'Cash alone.' }] });
    const card = async () => (await askedBy(t.ctx, bob.principal)).rows[0]!.card;
    const open = await card();
    expect(open?.text).toBe('Card or cash?');
    await answerQuestion(t.ctx, bob.principal, 'ASK-1', { option: 'Card', question: open!.id! }, k());
    expect(await card()).toBeUndefined();
  });

  test('a draft is its writer\'s alone, a send files it once however often it is pressed, and the list says which request it became', async () => {
    const { t, bob, cy } = await worked();
    const at = '/api/v1/me/request-drafts/draft-0001';
    const call = (who: { headers: Record<string, string> }, method: string, path: string, body?: unknown) => t.json(path, { method, headers: { ...who.headers, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const words = { kind: 'ASK', title: 'A gift card', body: 'For birthdays.', private: true, labels: { type: 'no-such-type' } };
    expect((await call(bob, 'PUT', at, words)).status).toBe(200);
    // Nobody else reads it, changes it, sends it, or takes it away, and it is no request yet.
    expect((await askedBy(t.ctx, cy.principal)).drafts).toEqual([]);
    for (const [method, path, body] of [['PUT', at, words], ['POST', `${at}/send`], ['DELETE', at]] as const) expect([method, (await call(cy, method, path, body)).status]).toEqual([method, 404]);
    expect((await find(t.ctx, bob.principal, { q: 'gift', publicly: true })).rows).toEqual([]);
    // Refused for a type the shop does not take, it stays as he wrote it.
    expect((await call(bob, 'POST', `${at}/send`)).status).toBe(400);
    expect((await askedBy(t.ctx, bob.principal)).drafts.map((d) => [d.title, d.body])).toEqual([['A gift card', 'For birthdays.']]);
    await call(bob, 'PUT', at, { ...words, labels: { type: 'change' } });
    const sent = await Promise.all([call(bob, 'POST', `${at}/send`), call(bob, 'POST', `${at}/send`)]);
    expect(sent.some((s) => s.status === 200)).toBe(true);
    const again = await call(bob, 'POST', `${at}/send`);
    expect(again.body).toMatchObject({ key: 'ASK-4' });
    const list = await askedBy(t.ctx, bob.principal);
    expect([list.drafts, list.sent.map((s) => [s.key, s.title])]).toEqual([[], [['ASK-4', 'A gift card']]]);
    expect(list.rows.filter((r) => r.title === 'A gift card').map((r) => r.key)).toEqual(['ASK-4']);
    // The words are the request's now, so an erase of it leaves none behind.
    expect(JSON.stringify(await t.ctx.db.query('select * from request_drafts'))).not.toContain('gift');
  });

  test('is the home of a person who writes in no space, and of no one who does', async () => {
    const { t, ada, bob } = await worked();
    expect((await pageModel(t, '/', bob.headers, 'your-requests')).view.rows.map((r) => r.key)).toEqual(['ASK-1']);
    await pageModel(t, '/?show=today', bob.headers, 'today');
    await pageModel(t, '/', ada.headers, 'today');
  });
});

test('the work on a feature is every item that names it, among others or alone, and never one its reader may not open', async () => {
  const t = await shop();
  const { ada, cy, slug } = t.made;
  expect((await t.json(`/api/v1/workspaces/${slug}/grants`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ role: 'viewer', subjectKind: 'user', subjectId: cy.principal.userId }) })).status).toBe(201);
  const on = (kind: string, title: string, feature: string) => put(t.ctx, ada.principal, { kind, title, labels: { feature } }, title);
  const { key } = await on('SW', 'Reprint a label', 'shop/labels, shop/till');
  await on('SW', 'A label in two sizes', 'shop/labels');
  await on('SW', 'The till reads a label', 'shop/till,shop/labels');
  await on('SW', 'The till opens faster', 'shop/till-drawer');
  await on('VLT', `The ${TEAM} ledger`, 'shop/labels');
  const rows = async (p: Principal) => (await featureRows(t.ctx, p, await cardOf(t.ctx, p, await findItem(t.ctx, p, key)))).map((r) => [r.key, r.rest.map((x) => x.title).sort()]);
  const two = ['A label in two sizes', 'The till reads a label'];
  expect(await rows(ada.principal)).toEqual([['shop/labels', [...two, `The ${TEAM} ledger`]], ['shop/till', [two[1]!]]]);
  expect(await rows(cy.principal)).toEqual([['shop/labels', two], ['shop/till', [two[1]!]]]);
});
