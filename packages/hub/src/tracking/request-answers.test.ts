/** What answers a request before it is filed (VAN-3155): help pages that open one document to those who ask and nothing else, and matches that tell nothing a reader may not know. */
import { describe, expect, test } from 'bun:test';
import { jobsWorld } from '../jobs/fixture.ts';
import { agent } from '../mcp/testing.ts';
import { tell } from '../templates/fixture.ts';
import { world } from '../testing.ts';
import { PAGE_HEADER } from '../web/app-paths.ts';
import type { ViewOf } from '../web/views.ts';
import { move, note, put } from './write.ts';

const HELP = `title: Shop help
views:
  - {id: refunds, kind: doc, title: Get a refund, line: How a shopper gets money back., file: pages/refunds.md}
  - {id: hours, kind: doc, title: Opening hours, line: When the shop answers., file: pages/hours.md}
`;
const PAGES = { 'pages/refunds.md': '# Get a refund\n\nOpen the order and press Refund. The money comes back in three days.\n', 'pages/hours.md': '# Opening hours\n\nNine to five.\n' };
const LEDGER = 'title: Ledger\nviews:\n  - {id: margin, kind: doc, title: Refund margin, file: pages/margin.md}\n';
/** A depot whose requests name their bay, and whose repairs name who approves them; `secret` is the team's. */
const DEPOT = `title: Depot requests
kind:
  prefix: DEP
  name: Depot requests
  base: request
  labels:
    - { name: bay, type: choice, choices: [east, west], required: true, hint: Where it stands. }
    - { name: lead, type: text }
    - { name: by, type: date }
    - { name: secret, type: text }
  types:
    - { name: repair, title: A repair, nature: problem, asks: [bay, lead, by], approvers: ["label:lead"] }
views: []
`;

/** Ada runs the shop. Bob and Cy may ask it for things; Dee may not. */
const shop = world(async (t) => {
  const [ada, bob, cy, dee] = [await t.bearer('ada'), await t.bearer('bob'), await t.bearer('cy'), await t.bearer('dee')];
  const send = async (path: string, method: string, body: unknown): Promise<Record<string, unknown>> => {
    const r = await t.json(path, { method, headers: ada.headers, body: JSON.stringify(body) });
    expect(r.status, JSON.stringify(r.body)).toBeLessThan(300);
    return r.body;
  };
  await send('/api/v1/workspaces', 'POST', { name: 'Shop' });
  await send('/api/v1/workspaces/shop/documents', 'POST', { yaml: 'title: Shop requests\nkind: { prefix: ASK, name: Shop requests, base: request }\nviews: []\n' });
  const help = ((await send('/api/v1/workspaces/shop/documents', 'POST', { yaml: HELP, pages: PAGES }))['document'] as { slug: string }).slug;
  const ledger = ((await send('/api/v1/workspaces/shop/documents', 'POST', { yaml: LEDGER, pages: { 'pages/margin.md': '# Refund margin\n\nForty percent.\n' } }))['document'] as { slug: string }).slug;
  await send('/api/v1/workspaces/shop/members', 'PUT', { members: [{ who: 'bob@example.com', role: 'filer' }, { who: 'cy@example.com', role: 'filer' }] });
  // A space opens to its whole organization; this one names who may ask.
  await t.ctx.db.query("delete from filers where subject_kind = 'org'");
  await send('/api/v1/workspaces/shop', 'PATCH', { settings: { help } });
  return { ada, bob, cy, dee, help, ledger };
});

type Hub = Awaited<ReturnType<typeof shop>>;
const ask = async (t: Hub, who: { headers: Record<string, string> }, title: string, body = '') => t.json('/api/v1/requests/shop/answers', { method: 'POST', headers: who.headers, body: JSON.stringify({ title, body }) });
const keys = (r: { body: Record<string, unknown> }): string[] => (r.body['requests'] as { key: string }[]).map((x) => x.key);

describe('the help pages of a space', () => {
  test('open to everyone who may ask there, and nothing else of the space does, and close with the setting or the right to ask', async () => {
    const t = await shop();
    const { ada, bob, dee, help, ledger } = t.made;
    const b = await agent(t, bob.headers);
    const patch = (who: typeof ada, body: unknown) => t.json('/api/v1/workspaces/shop', { method: 'PATCH', headers: who.headers, body: JSON.stringify({ settings: body }) });
    const reads = async (): Promise<boolean> => !(await b.attempt('vantage_read', { address: `shop/${help}/pages/refunds.md` })).isError;
    expect(await b.call('vantage_read', { address: `shop/${help}/pages/refunds.md` })).toContain('three days');
    expect((await t.app.request(`/w/shop/${help}?view=refunds`, { headers: bob.headers })).status).toBe(200);
    for (const address of [`shop/${ledger}`, `shop/${ledger}/pages/margin.md`, 'shop']) expect((await b.attempt('vantage_outline', { address })).isError, address).toBe(true);
    expect(await b.call('vantage_find', { query: 'Forty percent' })).not.toContain('percent.');
    expect((await b.attempt('vantage_patch', { address: `shop/${help}/pages/refunds.md`, old: 'three days', new: 'a week' })).isError).toBe(true);
    expect((await (await agent(t, dee.headers)).attempt('vantage_read', { address: `shop/${help}` })).isError).toBe(true);
    // Only a document of its own, that holds pages, may be named, and only its owner names it.
    expect((await patch(ada, { help: 'no-such' })).status).toBe(400);
    expect((await patch(bob, { help: ledger })).status).toBeGreaterThanOrEqual(403);
    expect((await patch(ada, { help: null })).status).toBe(200);
    expect(await reads()).toBe(false);
    expect((await patch(ada, { help })).status).toBe(200);
    expect(await reads()).toBe(true);
    await t.json('/api/v1/workspaces/shop/members', { method: 'PUT', headers: ada.headers, body: JSON.stringify({ members: [{ who: 'cy@example.com', role: 'filer' }] }) });
    await t.ctx.db.query("delete from filers where subject_id = $1", [bob.principal.userId]);
    expect(await reads()).toBe(false);
  });
});

describe('what answers a request', () => {
  test('a match never shows a private request or a word only the team reads, and shows an open one with its state, closed or not', async () => {
    const t = await shop();
    const { ada, bob, cy, dee } = t.made;
    let n = 0;
    const k = () => `k${n++}`;
    const file = async (title: string, body: string, more: object = {}) => (await put(t.ctx, bob.principal, { kind: 'ASK', title, body, labels: { type: 'change' }, ...more }, k())).key;
    const open = await file('Export the refund list to a spreadsheet', 'Finance reads it each month.');
    const secret = await file('Export the salary list to a spreadsheet', 'Payroll reads it.', { private: true });
    const closed = await file('Print gift receipts for a parcel', 'Shoppers ask for them.');
    await put(t.ctx, ada.principal, { item: open, body: 'Finance reads it each month.\n\n## For the agent\n\nThe zebra table holds the giraffe rows.' }, k());
    await note(t.ctx, ada.principal, open, 'Ask the zebra vendor about giraffe pricing.', k());
    await move(t.ctx, ada.principal, closed, { to: 'declined', note: 'We do not print.' }, k());

    const found = await ask(t, cy, 'Export a spreadsheet list');
    expect(keys(found)).toEqual([open]);
    expect((found.body['requests'] as object[])[0]).toMatchObject({ join: true, mine: false, asked: 1 });
    // Its own asker sees a private one; the space's team, who may tell nobody, does not.
    expect(keys(await ask(t, bob, 'Export the salary spreadsheet'))).toContain(secret);
    expect(keys(await ask(t, ada, 'Export the salary spreadsheet'))).not.toContain(secret);
    expect(keys(await ask(t, cy, 'zebra giraffe'))).toEqual([]);
    const over = await ask(t, cy, 'Print gift receipts');
    expect(keys(over)).toEqual([closed]);
    expect((over.body['requests'] as object[])[0]).toMatchObject({ join: false, cls: 'parked' });
    expect((over.body['requests'] as { state: string }[])[0]!.state).toMatch(/declined/i);
    expect((await ask(t, dee, 'Export a spreadsheet list')).status).toBe(403);
  });

  test('an agent gets the pages, the requests, and the notes a filing would get from one read that files nothing, and is told of a close one when it files', async () => {
    const t = await shop();
    const { ada, bob, cy, dee } = t.made;
    await put(t.ctx, bob.principal, { kind: 'ASK', title: 'Send a refund back to a gift card', labels: { type: 'change' } }, 'k1');
    const c = await agent(t, cy.headers);
    const long = `${'The refund that a shopper who paid with a gift card gets has to go back, in the end, to the very card that the shopper, or whoever gave it, paid with at the counter, '.repeat(3)}and no other.`;
    const said = await c.call('vantage_find', { query: `Refund a gift card\n\n${long}`, in: 'request/shop' });
    expect(said).toContain('[Get a refund](');
    expect(said).toContain('ASK-1 (Send a refund back to a gift card)');
    expect(said).toContain('reads hard');
    expect(await t.ctx.db.query('select 1 from item_rows')).toHaveLength(1);
    const filed = await c.call('vantage_write', { writes: [{ address: 'shop/shop-requests', text: `---\ntitle: Refund a gift card\nlabels: { type: change }\n---\n\n${long}` }] });
    expect(filed).toContain('close to it already: [ASK-1 (');
    for (const line of said.split('\n').filter((l) => l.includes('reads hard'))) expect(filed).toContain(line.trim());
    expect(await c.call('vantage_read', { address: 'request/shop' })).toContain('Opening hours');
    expect(await c.call('vantage_outline', { address: 'shop/work/shop-requests' })).toContain('"in": "request/shop"');

    // An agent whose person names no space finds the door by itself, and one who may ask nowhere is shown none.
    const a = await agent(t, ada.headers);
    await a.call('vantage_workspaces', { action: 'create', name: 'Depot', slug: 'depot' });
    await a.call('vantage_workspaces', { action: 'members', slug: 'depot', members: [{ who: 'cy@example.com', role: 'filer' }] });
    await a.call('vantage_write', { writes: [{ address: 'depot/requests', text: DEPOT }] });
    await t.ctx.db.query("delete from filers where subject_kind = 'org'");
    const doors = await c.call('vantage_read', { address: 'request' });
    expect(doors).toMatch(/request\/depot .*A repair[^]*request\/shop .*Question, Problem, Change/);
    expect(await (await agent(t, bob.headers)).call('vantage_read', { address: 'request' })).not.toContain('depot');
    expect(await (await agent(t, dee.headers)).call('vantage_outline', { address: 'request' })).toContain('no space takes a request');
    // What a filing needs comes with what answers it: a needed field, an approver, and one that may be left out.
    const needs = await c.call('vantage_find', { query: 'Mend the lift', in: 'request/depot' });
    expect(needs).toMatch(/bay \(required, one of: east, west\): Where it stands/);
    expect(needs).toMatch(/lead \(text\); repair needs it: the email of who approves/);
    expect(needs).toContain('  by (date)');
    expect(needs).not.toContain('secret');
    // The second request of one conversation is told nothing of order, which is the team's to set.
    expect(await c.call('vantage_write', { writes: [{ address: 'depot/requests', text: '---\ntitle: Mend the lift\nlabels: { type: repair, bay: east, lead: bob@example.com }\n---\n' }] })).not.toContain('stands apart');

    // Its team answers from the pages that fit, in one note its asker reads.
    const page = await t.app.request('/w/shop/work/ASK-1', { headers: { ...ada.headers, [PAGE_HEADER]: '1' } });
    const { view } = (await page.json()) as { view: ViewOf<'item'> };
    expect(view.ask?.help?.fits.map((x) => x.title)).toEqual(['Get a refund']);
  });
});

/** The shop floor takes requests, and its runtime runs a job for a person, one for a space, and one that says nothing of what it does. */
const floor = jobsWorld(async (t, { ada }) => {
  await tell(t.ctx, ada.principal.orgId, { name: 'goals', title: 'Goal keeper', runs: 'personal' }, { name: 'labels', title: 'Label sweep', runs: 'workspace', does: 'Clears stale shelf labels' }, { name: 'parcels', title: 'Nightly run', runs: 'workspace' });
  const r = await t.json('/api/v1/workspaces/shop-floor/documents', { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: 'title: Shop requests\nkind: { prefix: ASK, name: Shop requests, base: request }\nviews: []\n' }) });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
});
type Floor = Awaited<ReturnType<typeof floor>>;
type Who = Floor['bob'];
interface Match {
  readonly name: string;
  readonly stands: string;
  readonly install?: string;
  readonly turnOn?: { readonly api: string; readonly body: Record<string, unknown> };
}
const GOALS = 'Update my goals from what I did';
const LABELS = 'Clear the stale shelf labels';

const calls = ({ t, ada }: Floor) => {
  const post = (who: Who, path: string, body: unknown) => t.json(path, { method: 'POST', headers: who.headers, body: JSON.stringify(body) });
  return {
    post,
    door: async (who: Who, title: string) => (await post(who, '/api/v1/requests/shop-floor/answers', { title })).body['jobs'] as Match[],
    install: async (template: string, more: object = {}) => {
      const r = await post(ada, '/api/v1/installs', { workspace: 'shop-floor', template, ...more });
      expect(r.status, JSON.stringify(r.body)).toBe(201);
      return r.body['id'] as string;
    },
    file: async (who: Who, title: string) => (await put(t.ctx, who.principal, { kind: 'ASK', title, body: '', labels: { type: 'change' }, owner: 'ada@example.com' }, title)).key,
    page: async (who: Who, key: string) => ((await (await t.app.request(`/w/shop-floor/work/${key}`, { headers: { ...who.headers, [PAGE_HEADER]: '1' } })).json()) as { view: ViewOf<'item'> }).view,
  };
};
const isOnFor = async ({ t, bob }: Floor, id: string): Promise<boolean> => ((await t.json(`/api/v1/installs/${id}?person=bob@example.com`, { headers: bob.headers })).body['on'] as boolean) === true;

describe('the jobs that already do what a request asks', () => {
  test('a match says where the job stands for the one who asks and nothing of anyone else, and their own switch turns it on with nothing filed', async () => {
    const s = await floor();
    const { t, ada, bob, cy } = s;
    const { post, door, install } = calls(s);
    const stand = async (who: Who, title: string) => (await door(who, title)).map((m) => [m.name, m.stands]);
    expect(await stand(bob, GOALS)).toEqual([['goals', 'offered']]);
    expect(await stand(bob, LABELS)).toEqual([['labels', 'offered']]);
    // A template that says nothing of what it does is never found.
    expect(await stand(bob, 'Parcels nightly run')).toEqual([]);
    expect(await stand(bob, 'Print gift receipts')).toEqual([]);

    const goals = await install('goals', { people: ['ada@example.com', 'bob@example.com'], guidance: 'Mind the zebra budget.', budget: { amount: 77, per: '7d' } });
    await install('labels', { guidance: 'Mind the zebra budget.' });
    await post(ada, `/api/v1/installs/${goals}/switch`, { on: true });
    // Ada's is on, and Bob's match says his own: off, and his to turn on.
    expect(await stand(ada, GOALS)).toEqual([['goals', 'on']]);
    expect(await stand(bob, GOALS)).toEqual([['goals', 'yours']]);
    expect(await stand(ada, LABELS)).toEqual([['labels', 'yours']]);
    expect(await stand(bob, LABELS)).toEqual([['labels', 'others']]);
    const told = JSON.stringify([await door(bob, GOALS), await door(bob, LABELS), await door(cy, GOALS), await door(cy, LABELS)]).replaceAll(goals, 'the install');
    // An id is random, so it is out of the words before they are searched.
    for (const secret of ['zebra', '77', 'ada', 'bob@']) expect(told).not.toContain(secret);
    // Cy asks here and does not open the space, so its installs are not said to exist.
    expect(JSON.stringify([await door(cy, GOALS), await door(cy, LABELS)])).not.toMatch(/Shop floor|others|"install"/);

    expect(await (await agent(t, bob.headers)).call('vantage_find', { query: GOALS, in: 'request/shop-floor' })).toContain('Off, and yours to turn on.');
    const mine = (await door(bob, GOALS))[0]!;
    expect((await post(bob, `/api/v1/installs/${mine.install!}/switch`, { on: true })).status).toBe(200);
    expect(await stand(bob, GOALS)).toEqual([['goals', 'on']]);
    expect(await t.ctx.db.query('select 1 from item_rows')).toHaveLength(0);
  });

  test("a filed request carries the job to its team, one act turns it on for the asker and resolves it with a note they read, and nobody else gets the act", async () => {
    const s = await floor();
    const { t, ada, bob, cy } = s;
    const { post, install, file, page } = calls(s);
    const id = await install('goals', { people: ['ada@example.com'] });
    const key = await file(bob, GOALS);
    const act = (await page(ada, key)).ask?.jobs?.[0]?.turnOn;
    expect(act).toEqual({ api: `/api/v1/installs/${id}/switch`, body: { on: true, request: key } });
    expect((await page(bob, key)).ask?.jobs?.[0]?.turnOn).toBeUndefined();
    // Its card in the Inbox of whoever decides it offers the same act.
    const inbox = (await (await t.app.request(`/inbox?open=${encodeURIComponent(`item:${key}`)}`, { headers: { ...ada.headers, [PAGE_HEADER]: '1' } })).json()) as { view: ViewOf<'desk'> };
    expect(JSON.stringify(inbox)).toContain(JSON.stringify(act));
    // An agent that weighs it reads the same match, and one who only follows it learns nothing of the asker's jobs.
    const text = await (await agent(t, ada.headers)).call('vantage_read', { address: key });
    expect(text).toContain('jobs that do it');
    expect(text).toContain('Goal keeper job');
    expect(await (await agent(t, cy.headers)).call('vantage_read', { address: key })).not.toContain('Goal keeper');

    expect((await post(bob, act!.api, act!.body)).status).toBeGreaterThanOrEqual(400);
    expect((await post(ada, act!.api, act!.body)).status).toBe(200);
    expect(await isOnFor(s, id)).toBe(true);
    const done = await page(bob, key);
    expect(done.ask?.jobs ?? []).toEqual([]);
    expect(await (await agent(t, bob.headers)).call('vantage_read', { address: `${key}#notes` })).toContain('A job already does this, and it is on for you now: Goal keeper.');
    expect((await t.ctx.db.query<{ state: string }>('select state from item_rows'))[0]!.state).toBe('resolved');
  });

  test('a job not installed is installed on for the asker in one act, and a request that cannot be resolved leaves no job behind', async () => {
    const s = await floor();
    const { t, ada, bob } = s;
    const { post, file, page } = calls(s);
    const [first, over] = [await file(bob, LABELS), await file(bob, `${LABELS} again`)];
    const act = (await page(ada, over)).ask?.jobs?.[0]?.turnOn;
    expect(act?.body).toEqual({ workspace: 'shop-floor', template: 'labels', request: over, on: true });
    await move(t.ctx, ada.principal, over, { to: 'declined', note: 'Not now.' }, 'over');
    expect((await post(ada, act!.api, act!.body)).status).toBeGreaterThanOrEqual(400);
    expect(await t.ctx.db.query('select 1 from job_installs')).toHaveLength(0);
    const made = await post(ada, act!.api, { ...act!.body, request: first });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    expect(made.body['on']).toBe(true);
    expect((await t.ctx.db.query<{ state: string }>('select state from item_rows where key = $1', [first]))[0]!.state).toBe('resolved');
  });
});
