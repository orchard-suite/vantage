/** Alignment (VAN-3151, VAN-3148, VAN-3149): an ask from outside the team is weighed before anyone accepts it, a decline alone quotes its line, and its asker answers back. */
import { itemsAgainst } from '../decisions/items.ts';
import { tell } from '../templates/fixture.ts';
import { describe, expect, test } from 'bun:test';
import { jobsWorld } from '../jobs/fixture.ts';
import { installJob, switchInstall } from '../jobs/install-write.ts';
import { jobPass } from '../jobs/fire.ts';
import { itemOutline, itemPart, kindOutline } from '../text/items.ts';
import { declinesByLine } from './align.ts';

const REQUESTS = 'title: Shop requests\nkind: { prefix: REQ, name: Shop requests, base: request }\nviews: []\n';
const WORK = 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: agentic-work }\nviews: []\n';
const BUILD = 'title: Build work\nkind: { prefix: BLD, name: Build work, base: agentic-work }\nviews: []\n';
const TRIAGE = { name: 'triage', title: 'Triage', version: 1, owner: 'lead@example.com', runs: 'workspace', tools: 'items: machine', model: 'claude-model', tested: 'passed' };
const LINE = 'Every price in the shop is read through the Shop API, never straight from a database.';
const RECORD = { title: 'Prices go through the Shop API', status: 'accepted', category: 3, deciders: ['maintainers@example.com'], decidedOn: '2026-11-01', context: 'Two pages once showed two prices for one product.', decision: `${LINE} A page that needs a price asks the API for it.`, consequences: 'One hop more for each read.', alternatives: [] };
const BRIEF = '**Asked by** a filer. **Problem:** search is slow because price reads are slow. **Ours:** yes.';

const floor = jobsWorld(async (t, { ada, bob }) => {
  for (const yaml of [REQUESTS, WORK]) expect((await t.json('/api/v1/workspaces/shop-floor/documents', { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  // The work a request becomes is filed in a space of its own, so its keys never take the requests' numbers.
  expect((await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Shop build', slug: 'shop-build' }) })).status).toBe(201);
  const build = (await t.ctx.db.query<{ id: string }>("select id from workspaces where slug = 'shop-build'"))[0]!.id;
  await t.ctx.db.query("insert into grants (id, org_id, workspace_id, role, subject_kind, subject_id) values ('g-bob-build', $1, $2, 'author', 'user', $3)", [ada.principal.orgId, build, bob.principal.userId]);
  expect((await t.json('/api/v1/workspaces/shop-build/documents', { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: BUILD }) })).status).toBe(201);
  const post = (path: string, body: unknown) => t.json(`/api/v1${path}`, { method: 'POST', headers: { 'idempotency-key': crypto.randomUUID(), ...ada.headers }, body: JSON.stringify(body) });
  expect((await post('/workspaces/shop-floor/registries', { prefix: 'SHOP', name: 'Shop decisions' })).status).toBe(201);
  const rec = await post('/registries/SHOP/decisions', RECORD);
  expect(rec.status).toBe(201);
  return (rec.body['decision'] as { ref?: string } | undefined)?.ref ?? (JSON.stringify(rec.body).match(/SHOP-\d+/)?.[0] as string);
});

async function shop() {
  const { made: record, ...s } = await floor();
  await tell(s.t.ctx, s.ada.principal.orgId, TRIAGE);
  const as = (headers: Record<string, string>) => (method: string, path: string, body?: unknown) => s.t.json(`/api/v1${path}`, { method, headers: { 'idempotency-key': crypto.randomUUID(), ...headers }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
  const bobDoes = as(s.bob.headers);
  const cyDoes = as(s.cy.headers);
  const state = async (key: string) => ((await bobDoes('GET', `/items/${key}`)).body['card'] as { state: string }).state;
  const said = (r: { body: Record<string, unknown> }) => JSON.stringify(r.body);
  // Accepting a request names the work it became (VAN-3155): work filed from it links came-from it.
  const fileWork = async (key: string) => {
    const made = await bobDoes('PUT', '/items', { kind: 'BLD', title: `The work for ${key}` });
    expect((await bobDoes('POST', `/items/${made.body['key'] as string}/links`, { rel: 'came-from', target: key })).status).toBe(200);
  };
  return { ...s, as, bobDoes, cyDoes, record, state, said, fileWork, org: s.ada.principal.orgId };
}

/** The triage template's agent, signed in for one install. */
async function agentOf(s: Awaited<ReturnType<typeof shop>>, install: string) {
  const minted = await s.t.json('/api/v1/tokens', { method: 'POST', headers: s.ada.headers, body: JSON.stringify({ name: 'triage', kind: 'automation', workspace: 'installs', role: 'author', agent: 'triage' }) });
  expect(minted.status).toBe(201);
  return s.as({ authorization: `Bearer ${minted.body['token'] as string}`, 'x-vantage-install': install });
}

describe('an ask from outside the team', () => {
  test('is accepted only once an alignment that fits stands on it; a member asks and is accepted as before', async () => {
    const s = await shop();
    // A member's own request goes straight to work.
    await s.bobDoes('PUT', '/items', { kind: 'REQ', title: 'A price feed for the shop' });
    await s.fileWork('REQ-1');
    expect((await s.bobDoes('POST', '/items/REQ-1/move', { to: 'accepted', note: 'It fits the roadmap.' })).status).toBe(200);
    // Someone outside files through the open door.
    expect((await s.cyDoes('PUT', '/items', { kind: 'REQ', title: 'Faster search', body: 'Search takes four seconds.' })).status).toBeLessThan(300);
    await s.fileWork('REQ-2');
    const refused = await s.bobDoes('POST', '/items/REQ-2/move', { to: 'accepted', note: 'Looks fine.' });
    expect(refused.status).toBe(409);
    expect(s.said(refused)).toContain('Align it first');
    // Declining needs no alignment: only an accept is weighed.
    // Only a writer of the space weighs it.
    expect((await s.cyDoes('POST', '/items/REQ-2/align', { verdict: 'fits', brief: BRIEF })).status).toBe(403);
    expect(s.said(await s.bobDoes('POST', '/items/REQ-2/align', { verdict: 'maybe', brief: BRIEF }))).toContain('verdict is one of fits, against');
    expect(s.said(await s.bobDoes('POST', '/items/REQ-2/align', { verdict: 'fits', brief: ' ' }))).toContain('says what the weighing found');
    const made = await s.bobDoes('POST', '/items/REQ-2/align', { verdict: 'fits', brief: BRIEF });
    expect(made.status).toBe(200);
    expect(made.body['line']).toContain("REQ-2 weighed against its program's lines: it fits");
    // It changes nothing on the item, and the item's text says it.
    expect(await s.state('REQ-2')).toBe('new');
    expect(await itemOutline(s.t.ctx, s.bob.principal, 'REQ-2')).toContain('alignment: fits, by ');
    expect(await itemPart(s.t.ctx, s.bob.principal, 'REQ-2', 'alignment')).toContain('search is slow because price reads are slow');
    expect(await itemPart(s.t.ctx, s.bob.principal, 'REQ-2', 'history')).toContain("weighed it against the program's lines: it fits");
    await s.fileWork('REQ-2');
    expect((await s.bobDoes('POST', '/items/REQ-2/move', { to: 'accepted', note: 'The problem is ours.' })).status).toBe(200);
  });

  test('an alignment stands only until the title or the body changes', async () => {
    const s = await shop();
    await s.cyDoes('PUT', '/items', { kind: 'REQ', title: 'Faster search', body: 'Search takes four seconds.' });
    await s.bobDoes('POST', '/items/REQ-1/align', { verdict: 'fits', brief: BRIEF });
    // A label is no new ask.
    expect((await s.bobDoes('PUT', '/items', { item: 'REQ-1', labels: { size: 'small' } })).status).toBeLessThan(300);
    expect(await itemOutline(s.t.ctx, s.bob.principal, 'REQ-1')).not.toContain('no longer stands');
    expect((await s.bobDoes('PUT', '/items', { item: 'REQ-1', body: 'Search takes four seconds. Also rebuild the catalog.' })).status).toBeLessThan(300);
    expect(await itemOutline(s.t.ctx, s.bob.principal, 'REQ-1')).toContain('it changed since, so this no longer stands');
    await s.fileWork('REQ-1');
    expect(s.said(await s.bobDoes('POST', '/items/REQ-1/move', { to: 'accepted', note: 'Fine.' }))).toContain('Align it first');
  });

  test('one against a line holds the accept for anyone, and its quote is the record\'s own words', async () => {
    const s = await shop();
    await s.cyDoes('PUT', '/items', { kind: 'REQ', title: 'Read prices from the database', body: 'Let search query the orders database.' });
    const wrong = await s.bobDoes('POST', '/items/REQ-1/align', { verdict: 'against', brief: BRIEF, line: { record: s.record, quote: 'Search never reads a database at all.' } });
    expect(wrong.status).toBe(400);
    expect(s.said(wrong)).toContain(`line.quote is not in ${s.record}`);
    expect(s.said(await s.bobDoes('POST', '/items/REQ-1/align', { verdict: 'fits', brief: BRIEF, line: { record: s.record, quote: LINE } }))).toContain('a verdict of fits names none');
    expect(s.said(await s.bobDoes('POST', '/items/REQ-1/align', { verdict: 'against', brief: BRIEF, line: { record: s.record, quote: 'the Shop' } }))).toContain('at least 12 characters');
    // Case and spacing do not matter; the words do.
    const made = await s.bobDoes('POST', '/items/REQ-1/align', { verdict: 'against', brief: BRIEF, line: { record: s.record, quote: `  ${LINE.toUpperCase()} ` } });
    expect(made.status).toBe(200);
    expect(await itemOutline(s.t.ctx, s.bob.principal, 'REQ-1')).toContain(`alignment: against ${s.record}, by `);
    // The record's own page names the work against it, until its owner weighs it again.
    const [record] = await s.t.ctx.db.query<{ id: string }>('select id from decisions');
    const named = async () => (await itemsAgainst(s.t.ctx, s.bob.principal, record!.id)).map((i) => i.key);
    expect(await named()).toEqual(['REQ-1']);
    await s.fileWork('REQ-1');
    const held = await s.bobDoes('POST', '/items/REQ-1/move', { to: 'accepted', note: 'I want it anyway.' });
    expect(held.status).toBe(409);
    expect(s.said(held)).toContain('goes against a line');
    // The owner rules by weighing it themselves.
    await s.bobDoes('POST', '/items/REQ-1/align', { verdict: 'fits', brief: 'The owner rules: the cache answers it, and no page reads the database.' });
    expect(await named()).toEqual([]);
    await s.fileWork('REQ-1');
    expect((await s.bobDoes('POST', '/items/REQ-1/move', { to: 'accepted', note: 'Ruled.' })).status).toBe(200);
  });

  test('work that came from an outside request has its plan weighed before it is approved', async () => {
    const s = await shop();
    await s.cyDoes('PUT', '/items', { kind: 'REQ', title: 'Faster search', body: 'Search takes four seconds.' });
    const BODY = 'Cache the price list.\n\n## Done when\n\n- A price read takes under 50 ms.\n';
    // Inside work is never held: it starts at Shaping, and its approval asks for no weighing (VAN-3214).
    const inside = (await s.bobDoes('PUT', '/items', { kind: 'SW', title: 'Tidy the price cache', owner: 'me', body: BODY, labels: { size: 'small' } })).body['key'] as string;
    expect((await s.bobDoes('POST', `/items/${inside}/move`, { to: 'ready' })).status).toBe(200);
    // Work filed from the outside request is: its approval waits on the weighing.
    const k = (await s.bobDoes('PUT', '/items', { kind: 'SW', title: 'Cache prices for search', owner: 'me', body: BODY, labels: { size: 'small' } })).body['key'] as string;
    expect((await s.bobDoes('POST', `/items/${k}/links`, { rel: 'came-from', target: 'REQ-1' })).status).toBeLessThan(300);
    const plan = async () => ((await s.bobDoes('GET', `/items/${k}`)).body['card'] as { plan?: { ready: boolean; missing: string[] } }).plan;
    expect(await plan()).toMatchObject({ ready: false, missing: ["its fix weighed against the program's lines"] });
    expect(s.said(await s.bobDoes('POST', `/items/${k}/move`, { to: 'ready' }))).toContain('Align it first');
    await s.bobDoes('POST', `/items/${k}/align`, { verdict: 'fits', brief: BRIEF });
    expect(await plan()).toMatchObject({ ready: true });
    // The plan changes after it was weighed, so that weighing does not pass for the fix.
    await s.bobDoes('PUT', '/items', { item: k, body: `${BODY}- Search shows the cached price.\n` });
    expect(await plan()).toMatchObject({ ready: false, missing: ["its fix weighed against the program's lines"] });
    expect((await s.bobDoes('POST', `/items/${k}/move`, { to: 'ready' })).status).toBe(409);
    await s.bobDoes('POST', `/items/${k}/align`, { verdict: 'fits', brief: '**One way:** a cache behind the API. **Check:** it goes against no line.' });
    expect((await s.bobDoes('POST', `/items/${k}/move`, { to: 'ready' })).status).toBe(200);
  });
});

describe('the triage agent and an outside request', () => {
  test('takes one by itself where a person would press Triage, declines alone only on a quoted line, and the asker answers back to the owner', async () => {
    const s = await shop();
    const triage = await installJob(s.t.ctx, s.ada.principal, { workspace: 'shop-floor', template: 'triage', trigger: { on: 'triage' } });
    await switchInstall(s.t.ctx, s.ada.principal, triage.id, true);
    await jobPass(s.t.ctx, s.org);
    // A member's request waits for the press; an outside one is sent by itself.
    await s.bobDoes('PUT', '/items', { kind: 'REQ', title: 'A price feed for the shop' });
    await s.cyDoes('PUT', '/items', { kind: 'REQ', title: 'Read prices from the database', body: 'Let search query the orders database.' });
    await jobPass(s.t.ctx, s.org);
    expect(await s.state('REQ-1')).toBe('new');
    expect(await s.state('REQ-2')).toBe('triaging');
    const agent = await agentOf(s, triage.id);
    // With no quoted line it may not decline alone.
    const bare = await agent('POST', '/items/REQ-2/move', { to: 'declined', note: 'Not ours.' });
    expect(bare.status).toBe(409);
    expect(s.said(bare)).toContain('Quote the line it goes against first');
    await agent('POST', '/items/REQ-2/align', { verdict: 'against', brief: BRIEF });
    expect((await agent('POST', '/items/REQ-2/move', { to: 'declined', note: 'Not ours.' })).status).toBe(409);
    expect((await agent('POST', '/items/REQ-2/align', { verdict: 'against', brief: BRIEF, line: { record: s.record, quote: LINE } })).status).toBe(200);
    expect((await agent('POST', '/items/REQ-2/move', { to: 'declined', note: `It goes against ${s.record}. The price cache answers the slow search.` })).status).toBe(200);
    // The asker is told, with the line, and that they may answer back.
    const told = await s.t.ctx.db.query<{ kind: string; title: string; text: string }>("select kind, title, body as text from notifications where user_id = $1 and kind = 'request'", [s.cy.principal.userId]);
    expect(told).toHaveLength(1);
    expect(told[0]!.title).toContain('REQ-2 is declined');
    expect(told[0]!.text).toContain(`It goes against a line of ${s.record}: "${LINE}" It goes against`);
    expect(told[0]!.text).toContain('answer back');
    // The owner's count of declines by line.
    const pressure = await declinesByLine(s.t.ctx.db, [s.wsId]);
    expect(pressure).toMatchObject([{ ref: s.record, declines: 1, keys: ['REQ-2'] }]);
    expect(await kindOutline(s.t.ctx, s.bob.principal, 'REQ', 'declines')).toContain(`1  ${s.record} "${LINE}"  REQ-2`);
    // The asker answers back with a note, and the request waits on the owner, not the agent.
    expect((await s.cyDoes('POST', '/items/REQ-2/move', { to: 'new' })).status).toBe(409);
    expect((await s.cyDoes('POST', '/items/REQ-2/move', { to: 'new', note: 'The cache is two quarters out; search loses sales now.' })).status).toBe(200);
    await jobPass(s.t.ctx, s.org);
    expect(await s.state('REQ-2')).toBe('new');
    // Whoever declined it hears the answer once, with the asker's words: here the person the triage agent acts for, who owns it too, and heard of it when it was filed.
    const back = await s.t.ctx.db.query<{ title: string; body: string }>("select title, body from notifications where user_id = $1 and kind = 'waiting' and title like 'REQ-2 %' order by created_at, id", [s.ada.principal.userId]);
    expect(back.map((n) => n.title)).toEqual(Array(2).fill('REQ-2 needs you: Read prices from the database'));
    expect(back.map((n) => n.body).join('\n')).toContain('The cache is two quarters out');
  });
});

describe("a member's request", () => {
  test('is accepted with one press and no note, and declined only with one', async () => {
    const s = await shop();
    await s.bobDoes('PUT', '/items', { kind: 'REQ', title: 'A price feed for the shop' });
    await s.bobDoes('PUT', '/items', { kind: 'REQ', title: 'A second price feed' });
    await s.fileWork('REQ-1');
    expect((await s.bobDoes('POST', '/items/REQ-1/move', { to: 'accepted' })).status).toBe(200);
    expect(await s.state('REQ-1')).toBe('accepted');
    const bare = await s.bobDoes('POST', '/items/REQ-2/move', { to: 'declined' });
    expect(bare.status).toBe(409);
    expect(s.said(bare)).toContain('a note');
    expect((await s.bobDoes('POST', '/items/REQ-2/move', { to: 'declined', note: 'Out of scope.' })).status).toBe(200);
  });
});
