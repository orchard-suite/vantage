/** Draft replies (VAN-3163 point 4): nothing an agent wrote reaches someone outside before a person's Send, no agent has that press, and a reply that needs a yes waits for every one. */
import { describe, expect, test } from 'bun:test';
import { installJob, switchInstall } from '../jobs/install-write.ts';
import { jobsWorld } from '../jobs/fixture.ts';
import { tell } from '../templates/fixture.ts';
import { agent } from '../mcp/testing.ts';
import { pageModel } from '../testing.ts';
import { outsidePerson } from '../auth/people.ts';
import { personPrincipal } from '../models/desk.ts';
import { sendDraft } from './reply-send.ts';
import { publicItem } from '../web/public-item.ts';
import { findReadable } from './access.ts';
import { put } from './write.ts';

const REQUESTS = `title: Requests
kind:
  prefix: ASK
  name: Requests
  base: request
  types: [{ name: how-to, nature: question, answers: true }, { name: money, nature: problem, reply_approvers: [cy@example.com] }]
views: []
`;
const DEE = 'dee@umbrella.example';
type Who = { headers: Record<string, string> };

/** Ada owns the space and Gus works its desk. Dee, a customer, asked how long a refund takes; Eve, a colleague, asked about money. Cy approves what is said of money, and is in no space. */
const floor = jobsWorld(async (t, { ada }) => {
  const [gus, eve, cy] = [await t.bearer('gus'), await t.bearer('eve'), await t.bearer('cy')];
  const send = async (path: string, method: string, body: unknown) => {
    const r = await t.json(`/api/v1/workspaces/shop-floor${path}`, { method, headers: ada.headers, body: JSON.stringify(body) });
    expect(r.status, JSON.stringify(r.body)).toBeLessThan(300);
    return r.body;
  };
  await send('/documents', 'POST', { yaml: REQUESTS });
  const help = ((await send('/documents', 'POST', { yaml: 'title: Shop help\nviews:\n  - { id: refunds, kind: doc, title: Refunds, file: pages/refunds.md }\n', pages: { 'pages/refunds.md': '# Refunds\n\nA refund takes **five working days** to reach a card.\n' } }))['document'] as { slug: string }).slug;
  await send('', 'PATCH', { settings: { help } });
  await send('/desk', 'PUT', { agents: ['gus@example.com'] });
  const from = (await outsidePerson(t.ctx.db, ada.principal.orgId, DEE, 'Dee Sample'))!;
  await put(t.ctx, gus.principal, { kind: 'ASK', title: 'How long does a refund take?', body: 'I sent the shoes back.', labels: { type: 'how-to' }, copied: true, mailed: true, customer: { name: 'Dee Sample' }, for: DEE, owner: 'me' }, 'dee-asks');
  await put(t.ctx, eve.principal, { kind: 'ASK', title: 'I was charged twice', body: 'Two lines on my card.', labels: { type: 'money' } }, 'eve-asks');
  return { gus, eve, cy, help, dee: from.userId, ws: (await t.ctx.db.query<{ id: string }>("select id from workspaces where slug = 'shop-floor'"))[0]!.id };
});

async function desk() {
  const s = await floor();
  const { t, ada } = s;
  const { db } = t.ctx;
  const call = (headers: Record<string, string>, method: string, path: string, body: unknown) => t.json(`/api/v1/items${path && `/${path}`}`, { method, headers: { ...headers, 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify(body) });
  /** A person's own press, as their browser sends it: a word on a token is their agent's. */
  const press = (who: string): Record<string, string> => ({ 'x-forwarded-user': who, 'x-forwarded-email': `${who}@example.com`, origin: t.ctx.config.PUBLIC_URL, 'content-type': 'application/json' });
  const heard = async (userId: string) => (await db.query<{ said: string }>("select title || ' ' || coalesce(body, '') as said from notifications where user_id = $1 order by created_at", [userId])).map((r) => r.said).join('\n');
  const dee = (await personPrincipal(db, s.made.dee))!;
  /** All a customer gets: what their page shows and every notice, which is what is mailed to them. */
  const reached = async () => `${JSON.stringify(await publicItem(t.ctx, dee, await findReadable(t.ctx, dee, 'ASK-1')))}\n${await heard(s.made.dee)}`;
  const drafts = async (key: string) => (await db.query<{ id: string }>("select e.position::text as id from item_events e join items i on i.id = e.item_id where i.key = $1 and e.data ? 'draft' order by e.position", [key])).map((r) => r.id);
  const view = async (key: string, who: Who) => JSON.stringify((await pageModel(t, `/w/shop-floor/work/${key}`, who.headers, 'ticket')).view);
  return { ...s, ...s.made, ada, call, press, heard, reached, drafts, view };
}

describe('a draft reply', () => {
  test("an agent's words reach a customer before a person's Send, by a note, a move, a question, or a title", async () => {
    const { t, gus, call, press, reached, drafts } = await desk();
    const before = await reached();
    const a = await agent(t, gus.headers);
    expect(await a.call('vantage_item', { item: 'ASK-1', note: 'Agentwords one.', audience: 'public' })).toContain('a draft for the team');
    expect((await call(gus.headers, 'POST', 'ASK-1/notes', { text: 'Agentwords two.', audience: 'public' })).status).toBe(200);
    expect((await call(gus.headers, 'POST', 'ASK-1/move', { to: 'resolved', note: 'Agentwords three.' })).status).toBe(200);
    for (const body of [{ item: 'ASK-1', title: 'Agentwords four' }, { item: 'ASK-1', body: 'Agentwords five.' }]) expect((await call(gus.headers, 'PUT', '', body)).status).toBe(403);
    expect((await call(gus.headers, 'POST', 'ASK-1/ask', { to: DEE, text: 'Agentwords six?' })).status).toBeGreaterThanOrEqual(400);
    const [first] = await drafts('ASK-1');
    expect(await drafts('ASK-1')).toHaveLength(3);
    // Nor by turning the draft into a public note, whoever's token asks.
    expect((await call(gus.headers, 'PATCH', `ASK-1/notes/${first}`, { audience: 'public' })).status).toBe(403);
    expect(await reached()).not.toContain('gentwords');
    expect(before).not.toContain('gentwords');
    // The press alone sends it, once, and the words stand as its sender read them.
    expect((await call(press('gus'), 'POST', `ASK-1/notes/${first}/send`, { text: 'Five working days, Dee.' })).status).toBe(200);
    expect(await reached()).toContain('Five working days, Dee.');
    expect(await reached()).not.toContain('gentwords');
    expect((await call(press('gus'), 'POST', `ASK-1/notes/${first}/send`, { text: 'Five working days, Dee.' })).status).toBe(409);
  });

  test('something that is no person at their own browser presses Send', async () => {
    const { t, ada, gus, call, press, drafts, reached, ws } = await desk();
    await call(gus.headers, 'POST', 'ASK-1/notes', { text: 'Five days.', draft: true });
    const [id] = await drafts('ASK-1');
    const { token: _, ...person } = gus.principal;
    const own = { ...person, via: 'session' as const, surface: 'browser' as const };
    const key = await t.json('/api/v1/tokens', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'app', kind: 'automation', workspace: 'shop-floor', role: 'author' }) });
    for (const headers of [gus.headers, ada.headers, { authorization: `Bearer ${key.body['token'] as string}`, 'content-type': 'application/json' }]) expect((await call(headers, 'POST', `ASK-1/notes/${id}/send`, { text: 'Five days.' })).status).toBe(403);
    for (const as of [{ agent: { id: 'a1', label: 'x' } }, { run: 'r1' }, { rule: { kindId: 'k', workspaceId: ws, id: 'u1', run: 'r1' } }, { background: { kind: 'routine', ref: 'r1' } }]) expect(await sendDraft(t.ctx, { ...own, ...as } as never, 'ASK-1', { id: Number(id), text: 'Five days.' }, crypto.randomUUID()).then(() => 'sent', (e: { status?: number }) => e.status)).toBe(403);
    expect(await reached()).not.toContain('Five days.');
    expect((await call(press('gus'), 'POST', `ASK-1/notes/${id}/send`, { text: 'Five days.' })).status).toBe(200);
  });

  test("the hub's answer from the help pages goes to a customer with no Send, or asks them if it helped before they have it", async () => {
    const { t, ada, call, press, drafts, reached, help } = await desk();
    await tell(t.ctx, ada.principal.orgId, { name: 'triage', title: 'Triage', version: 1, owner: 'lead@example.com', runs: 'workspace', tools: 'items: machine', model: 'claude-model', tested: 'passed' });
    const triage = await installJob(t.ctx, ada.principal, { workspace: 'shop-floor', template: 'triage', trigger: { on: 'triage', itself: true } });
    await switchInstall(t.ctx, ada.principal, triage.id, true);
    const minted = await t.json('/api/v1/tokens', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'triage', kind: 'automation', workspace: 'installs', role: 'author', agent: 'triage' }) });
    const job = { authorization: `Bearer ${minted.body['token'] as string}`, 'x-vantage-install': triage.id, 'content-type': 'application/json' };
    const answer = () => call(job, 'POST', 'ASK-1/notes', { text: 'It takes five working days.', answerFrom: [{ page: `shop-floor/${help}/pages/refunds.md`, quote: 'A refund takes five working days to reach a card.' }] });
    await call(press('gus'), 'POST', 'ASK-1/move', { to: 'triaging' });
    const wrote = await answer();
    expect(wrote.status, JSON.stringify(wrote.body)).toBe(200);
    expect((await answer()).status).toBeGreaterThanOrEqual(400);
    expect(await reached()).not.toContain('five working days');
    const asked = async () => (await t.ctx.db.query("select 1 from item_events e join items i on i.id = e.item_id where i.key = 'ASK-1' and e.type = 'asked'")).length;
    expect(await asked()).toBe(0);
    const [id] = await drafts('ASK-1');
    const [words] = await t.ctx.db.query<{ text: string }>("select e.data ->> 'text' as text from item_events e where e.position = $1", [id]);
    expect((await call(press('gus'), 'POST', `ASK-1/notes/${id}/send`, { text: words!.text })).status).toBe(200);
    expect(await reached()).toContain('five working days');
    expect(await asked()).toBe(1);
  });

  test('a reply goes out before its approvers said yes to the words that go, and the page does not say who it waits for', async () => {
    const { t, gus, cy, eve, call, press, drafts, heard, view } = await desk();
    // A person's own reply waits too, and the asker learns of none of it.
    expect((await call(press('gus'), 'POST', 'ASK-2/notes', { text: 'The second charge is gone.', audience: 'public' }))).toMatchObject({ status: 200 });
    const [id] = await drafts('ASK-2');
    const send = (text: string) => call(press('gus'), 'POST', `ASK-2/notes/${id}/send`, { text });
    const asks = async () => (await t.ctx.db.query<{ q: string }>("select e.position::text as q from item_events e join items i on i.id = e.item_id where i.key = 'ASK-2' and e.type = 'asked' order by e.position")).map((r) => r.q);
    const says = async (option: string, text?: string) => (await call(press('cy'), 'POST', 'ASK-2/answer', { option, ...(text ? { text } : {}) })).status;
    expect((await send('The second charge is gone.')).status).toBe(409);
    expect(await view('ASK-2', gus)).toContain('cy@example.com');
    expect(await heard(cy.principal.userId)).toContain('ASK-2');
    expect(await heard(eve.principal.userId)).not.toContain('charge is gone');
    // A no holds it, and never declines the request.
    expect(await says('Decline', 'Say which card.')).toBe(200);
    expect((await send('The second charge is gone.')).status).toBe(409);
    expect((await t.ctx.db.query<{ state: string }>("select state from items where key = 'ASK-2'"))[0]!.state).toBe('new');
    // Changed words are kept and asked about again; a yes to these is no yes to others.
    expect((await send('The second charge on your blue card is gone.')).status).toBe(200);
    expect(await asks()).toHaveLength(2);
    expect(await says('Approve')).toBe(200);
    expect((await send('All charges are gone.')).status).toBe(200);
    expect(await heard(eve.principal.userId)).not.toContain('charges are gone');
    expect(await says('Approve')).toBe(200);
    expect((await send('All charges are gone.')).status).toBe(200);
    expect(await heard(eve.principal.userId)).toContain('ASK-2');
  });

  test('a draft thrown away leaves no trace, or the count of what became of each is wrong', async () => {
    const { t, ada, gus, call, press, drafts, reached } = await desk();
    for (const text of ['Kept as it is.', 'Changed by Gus.', 'Thrown words.', 'Waits still.']) expect((await call(gus.headers, 'POST', 'ASK-1/notes', { text, draft: true })).status).toBe(200);
    const [kept, changed, thrown] = await drafts('ASK-1');
    expect((await call(press('gus'), 'POST', `ASK-1/notes/${kept}/send`, { text: 'Kept as it is.' })).status).toBe(200);
    expect((await call(press('gus'), 'PATCH', `ASK-1/notes/${changed}`, { text: 'Better words.' })).status).toBe(200);
    expect((await call(press('gus'), 'POST', `ASK-1/notes/${changed}/send`, { text: 'Better words.' })).status).toBe(200);
    expect((await call(press('gus'), 'POST', `ASK-1/notes/${thrown}/retract`, { reason: 'Not true.' })).status).toBe(200);
    expect((await call(press('gus'), 'POST', `ASK-1/notes/${thrown}/send`, { text: 'Thrown words.' })).status).toBe(409);
    const a = await agent(t, gus.headers);
    const history = await a.call('vantage_read', { addresses: ['ASK-1#history'] });
    for (const held of ['Not true.', 'Thrown words.']) expect(history).toContain(held);
    expect(await reached()).not.toContain('Thrown words.');
    expect(await (await agent(t, ada.headers)).call('vantage_read', { addresses: ['ASK#drafts'] })).toContain('how-to: 1 sent as written, 1 sent changed, 1 thrown away, 1 waiting for a Send');
  });
});
