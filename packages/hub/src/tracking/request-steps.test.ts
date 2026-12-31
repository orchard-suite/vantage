/** What a request tells whoever follows it, and what its asker's words tell its team (VAN-3155 point 9). */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import type { Principal } from '../auth/principal.ts';
import { setChannels } from '../notify/notify.ts';
import { findItem } from './access.ts';
import { align } from './align.ts';
import { watchAsked } from './asker-watch.ts';
import { editNote } from './note-fix.ts';
import { answerQuestion, ask } from './questions.ts';
import { rebuild } from './store.ts';
import { link, move, note, put, watch } from './write.ts';

const KINDS = [
  'title: Shop requests\nkind: { prefix: ASK, name: Shop requests, base: request }\nviews: []\n',
  'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n',
  `title: Shop tasks
kind: { prefix: ST, name: Shop tasks, lifecycle: flow }
views:
  - id: flow
    kind: lifecycle
    title: How a task moves
    states:
      - { id: open, text: Open, class: not-started }
      - { id: done, text: Done, class: done }
    moves:
      - { from: open, to: done, label: finish, who: [author] }
`,
];

interface Mail {
  readonly title: string;
  readonly text: string;
  readonly to: readonly { readonly person: string }[];
  readonly links: readonly { readonly title: string; readonly url: string }[];
}

const shop = world(async (t) => {
  // ada and eve run the shop. bob files there, and cy follows what bob filed.
  const [ada, bob, cy, eve] = [await t.bearer('ada'), await t.bearer('bob'), await t.bearer('cy'), await t.bearer('eve')];
  const { slug } = (await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Shop' }) })).body as { slug: string };
  for (const yaml of KINDS) expect((await t.json(`/api/v1/workspaces/${slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  await t.ctx.db.query("insert into grants (id, org_id, workspace_id, subject_kind, subject_id, role) select 'g-eve', org_id, id, 'user', $2, 'author' from workspaces where slug = $1", [slug, eve.principal.userId]);
  await put(t.ctx, bob.principal, { kind: 'ASK', title: 'A refund page', labels: { type: 'change' } }, 'f1');
  await put(t.ctx, ada.principal, { item: 'ASK-1', owner: 'eve@example.com' }, 'f2');
  return { ada, bob, cy, eve, slug };
});

async function asked(o: { readonly refuses?: boolean } = {}) {
  const mails: Mail[] = [];
  const fetch = Object.assign(async (_: string | URL | Request, init?: RequestInit) => {
    mails.push(JSON.parse(String(init?.body)) as Mail);
    return new Response(JSON.stringify(o.refuses ? { error: 'no' } : { messages: 1 }), { status: o.refuses ? 500 : 200 });
  }, { preconnect: () => undefined });
  const t = await shop({ fetch, env: { DISPATCH_URL: 'https://dispatch.example.com', DISPATCH_TOKEN: 'tok' } });
  let n = 0;
  const heard = async (who: { principal: Principal }) => (await t.ctx.db.query<{ kind: string; title: string; body: string }>('select kind, title, body from notifications where user_id = $1 order by created_at, id', [who.principal.userId]));
  /** The mails to a person, once Dispatch has answered for each. */
  const mailed = async (email: string) => {
    for (let i = 0; i < 200 && (await t.ctx.db.query("select 1 from notifications where user_id is not null and kind = 'request' and delivered = '[]'::jsonb limit 1")).length; i++) await new Promise((r) => setImmediate(r));
    return mails.filter((m) => m.to.some((p) => p.person === email));
  };
  return { t, ...t.made, k: () => `k${n++}`, heard, mailed };
}

describe('the steps of a request', () => {
  test('an asker who never watched is told nothing, or a watcher who stopped is told more', async () => {
    const { t, ada, bob, cy, k, heard } = await asked();
    const { ctx } = t;
    const id = (await findItem(ctx, ada.principal, 'ASK-1')).item.id;
    expect((await findItem(ctx, ada.principal, 'ASK-1')).item.watchers).toEqual([bob.principal.userId]);
    const { folded, stored } = await rebuild(ctx.db, id);
    expect(folded).toEqual(stored);
    await watch(ctx, cy.principal, 'ASK-1', true, k());
    await ask(ctx, ada.principal, 'ASK-1', 'Card or cash?', k(), { header: 'Card or cash', words: true, why: 'We build one first.' });
    await answerQuestion(ctx, bob.principal, 'ASK-1', { text: 'Card.' }, k());
    await note(ctx, ada.principal, 'ASK-1', 'We start on Monday.', k(), { audience: 'public' });
    const pieces = [];
    for (const title of ['Draw the refund page', 'Send the money back']) pieces.push((await put(ctx, ada.principal, { kind: 'ST', title }, k())).key);
    for (const work of pieces) await link(ctx, ada.principal, work, { rel: 'came-from', target: 'ASK-1' }, k());
    await align(ctx, ada.principal, 'ASK-1', { verdict: 'fits', brief: 'It fits.' }, k());
    await move(ctx, ada.principal, 'ASK-1', { to: 'accepted' }, k());
    await move(ctx, ada.principal, pieces[0]!, { to: 'done' }, k());
    expect((await heard(bob)).map((n) => [n.kind, n.title])).toEqual([
      ['request', 'ada@example.com asks you on ASK-1: A refund page'],
      ['request', 'ada@example.com replied on ASK-1: A refund page'],
      ['request', 'ASK-1 is under way: A refund page'],
      ['request', 'Work for ASK-1 is done: A refund page'],
    ]);
    // A watcher hears the same steps, its asker's answer among them, by no name.
    expect((await heard(cy)).map((n) => n.title)).toEqual(['ada@example.com asked a question on ASK-1: A refund page', 'The asker answered on ASK-1: A refund page', 'ada@example.com replied on ASK-1: A refund page', 'ASK-1 is under way: A refund page', 'Work for ASK-1 is done: A refund page']);
    expect(JSON.stringify(await heard(cy))).not.toContain('bob@example.com');
    await watch(ctx, bob.principal, 'ASK-1', false, k());
    await move(ctx, ada.principal, pieces[1]!, { to: 'done' }, k());
    expect(await heard(bob)).toHaveLength(4);
    // The last piece resolves it, which is told once.
    expect((await heard(cy)).slice(5).map((n) => n.title)).toEqual(['ASK-1 is resolved: A refund page']);
    expect((await heard(cy))[5]!.body).toContain('What it became is done: Draw the refund page; Send the money back.');
  });

  test('a request that ends as declined, or as a repeat of another, says nothing to who asked', async () => {
    const { t, ada, bob, k, heard } = await asked();
    await put(t.ctx, bob.principal, { kind: 'ASK', title: 'Refunds by post', labels: { type: 'change' } }, k());
    await put(t.ctx, bob.principal, { kind: 'ASK', title: 'Refunds in cash', labels: { type: 'change' } }, k());
    await move(t.ctx, ada.principal, 'ASK-3', { to: 'declined', note: 'Cash is going away.' }, k());
    await link(t.ctx, ada.principal, 'ASK-2', { rel: 'duplicates', target: 'ASK-1' }, k());
    await move(t.ctx, ada.principal, 'ASK-2', { to: 'duplicate' }, k());
    const told = await heard(bob);
    expect(told.map((n) => [n.kind, n.title])).toEqual([['request', 'ASK-3 is declined: Refunds in cash'], ['request', 'ASK-2 is duplicate: Refunds by post']]);
    expect(told[0]!.body).toContain('Cash is going away.');
  });

  test("a team note reaches who follows a request, by its words or by its people, until it is made public", async () => {
    const { t, ada, bob, k, heard, mailed } = await asked();
    await note(t.ctx, ada.principal, 'ASK-1', 'The vendor is late, says @bob@example.com.', k());
    expect(await heard(bob)).toEqual([]);
    expect(await mailed('bob@example.com')).toEqual([]);
    const { position } = (await t.ctx.db.query<{ position: string }>("select position from item_events where type = 'noted'"))[0]!;
    await editNote(t.ctx, ada.principal, 'ASK-1', { id: Number(position), audience: 'public' }, k());
    expect((await heard(bob)).map((n) => n.title)).toEqual(['ada@example.com replied on ASK-1: A refund page']);
  });

  test("the asker's word reaches neither the request's owner nor who holds it", async () => {
    const { t, ada, bob, eve, k, heard } = await asked();
    await t.json('/api/v1/items/ASK-1/hold', { method: 'POST', headers: { ...ada.headers, 'idempotency-key': k() }, body: '{}' });
    const had = { ada: (await heard(ada)).length, eve: (await heard(eve)).length };
    await note(t.ctx, bob.principal, 'ASK-1', 'Shoppers ask each week.', k());
    for (const [who, from] of [[ada, had.ada], [eve, had.eve]] as const) expect((await heard(who)).slice(from).map((n) => [n.kind, n.title, n.body.split('\n')[0]])).toEqual([['request', 'The asker wrote on ASK-1: A refund page', 'Shoppers ask each week.']]);
    expect(await heard(bob)).toEqual([]);
  });

  test("a step stays out of the mail: its space's list leaves it out, or its person never signed in, or its stop link does not stop it", async () => {
    const { t, ada, bob, slug, k, mailed } = await asked();
    const { ctx } = t;
    await ctx.db.query(`update workspaces set settings = settings || '{"notifications":{"kinds":["drift"]}}' where slug = $1`, [slug]);
    await ctx.db.query("update users set pending_since = now() where id = $1", [bob.principal.userId]);
    await note(ctx, ada.principal, 'ASK-1', 'We are on it.', k(), { audience: 'public' });
    const [mail] = await mailed('bob@example.com');
    expect(mail).toMatchObject({ title: 'ada replied on ASK-1: A refund page', text: 'We are on it.' });
    expect(mail!.links.map((l) => l.title)).toEqual(['Open in Vantage', 'Stop hearing about this request']);
    const path = new URL(mail!.links[1]!.url).pathname;
    // A mail scanner opens the link and stops nothing; a changed one is refused; neither says what it is about.
    const watchers = async () => (await findItem(ctx, ada.principal, 'ASK-1')).item.watchers;
    const opened = await t.app.request(path);
    expect([opened.status, (await opened.text()).includes('refund')]).toEqual([200, false]);
    expect((await t.app.request(`${path.slice(0, -2)}xx`, { method: 'POST' })).status).toBe(404);
    expect(await watchers()).toEqual([bob.principal.userId]);
    for (const _ of [1, 2]) {
      const pressed = await t.app.request(path, { method: 'POST' });
      expect([pressed.status, pressed.headers.get('set-cookie'), (await pressed.text()).includes('refund')]).toEqual([200, null, false]);
    }
    expect(await watchers()).toEqual([]);
    await note(ctx, ada.principal, 'ASK-1', 'It is built.', k(), { audience: 'public' });
    expect(await mailed('bob@example.com')).toHaveLength(1);
  });

  test('a person who turned request email down is mailed, or a mail that failed is not counted', async () => {
    const { t, ada, bob, cy, k, heard, mailed } = await asked({ refuses: true });
    const counted: unknown[] = [];
    t.ctx.metrics.requestNotices.add = (n, a) => void counted.push([n, a]);
    await setChannels(t.ctx, bob.principal.userId, { request: 'inbox' });
    await watch(t.ctx, cy.principal, 'ASK-1', true, k());
    await note(t.ctx, ada.principal, 'ASK-1', 'We are on it.', k(), { audience: 'public' });
    expect([await heard(bob), await heard(cy)].map((n) => n.length)).toEqual([1, 1]);
    for (let i = 0; i < 200 && !counted.length; i++) await new Promise((r) => setImmediate(r));
    expect((await mailed('cy@example.com')).length).toBe(1);
    expect(await mailed('bob@example.com')).toEqual([]);
    expect(counted).toEqual([[1, { outcome: 'failed' }]]);
  });

  test('a request from before this is told to nobody, or its asker who stopped is signed up again', async () => {
    const { t, ada, bob, k } = await asked();
    await put(t.ctx, bob.principal, { kind: 'ASK', title: 'Refunds by post', labels: { type: 'change' } }, k());
    await watch(t.ctx, bob.principal, 'ASK-2', false, k());
    // As ASK-1 stood before: its asker's watch was never written.
    await t.ctx.db.query("delete from item_events e using items i where i.id = e.item_id and i.key = 'ASK-1' and e.type = 'watched'");
    await t.ctx.db.query("update item_rows set watchers = '[]' where key = 'ASK-1'");
    expect([await watchAsked(t.ctx.db), await watchAsked(t.ctx.db)]).toEqual([1, 0]);
    const watchers = async (key: string) => (await findItem(t.ctx, ada.principal, key)).item.watchers;
    expect([await watchers('ASK-1'), await watchers('ASK-2')]).toEqual([[bob.principal.userId], []]);
  });
});
