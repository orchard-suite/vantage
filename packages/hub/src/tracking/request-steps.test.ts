/** What a request tells whoever follows it, and what its asker's words tell its team (VAN-3155 point 9). */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import type { AppContext } from '../context.ts';
import { decide, placeOf } from '../service-desk/playbook/decide.ts';
import type { Principal } from '../auth/principal.ts';
import { PAGE_HEADER } from '../web/app-paths.ts';
import { setChannels } from '../notify/notify.ts';
import { publicItem } from '../web/public-item.ts';
import { findItem, findReadable } from './access.ts';
import { publicLog } from './public-log.ts';
import { align } from './align.ts';
import { join } from './asker-join.ts';
import { watchAsked } from './asker-watch.ts';
import { editNote } from './note-fix.ts';
import { answerQuestion, ask } from './questions.ts';
import { NOT_SOLVED, SOLVED, SOLVED_HEAD } from './hub-questions.ts';
import { kindById, kindNamed } from './kinds.ts';
import { get } from './read.ts';
import { reshape } from './reshape.ts';
import { askSolved, solvedPart, toldSince } from './solved.ts';
import { rateIt } from './rating.ts';
import { rebuild, stateById } from './store.ts';
import { tick } from './tick.ts';
import { rework } from './worked.ts';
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

  test('a request its asker answered back is closed again by the work that closed it, and not by work done since', async () => {
    const { t, ada, bob, k } = await asked();
    const { ctx } = t;
    const state = async (): Promise<string> => (await findItem(ctx, ada.principal, 'ASK-1')).item.state;
    await put(ctx, ada.principal, { item: 'ASK-1', body: 'A page for refunds.\n\n## Done when\n\n- It sends the money back.\n' }, k());
    const first = (await put(ctx, ada.principal, { kind: 'ST', title: 'Draw the refund page' }, k())).key;
    await link(ctx, ada.principal, first, { rel: 'came-from', target: 'ASK-1' }, k());
    await align(ctx, ada.principal, 'ASK-1', { verdict: 'fits', brief: 'It fits.' }, k());
    await move(ctx, ada.principal, 'ASK-1', { to: 'accepted' }, k());
    await move(ctx, ada.principal, first, { to: 'done' }, k());
    expect(await state()).toBe('resolved');
    await tick(ctx, ada.principal, 'ASK-1', { criterion: 1, note: 'Sent one.' }, k());
    await move(ctx, bob.principal, 'ASK-1', { to: 'new', note: 'It still keeps my money.' }, k());
    // Whatever reads the old proof again, before a person took it and after, leaves it open.
    const again = async (): Promise<string> => {
      const { id, orgId } = (await findItem(ctx, ada.principal, 'ASK-1')).item;
      await ctx.db.transaction((tx) => rework(tx, orgId, [id], []));
      return state();
    };
    expect([await state(), await again()]).toEqual(['new', 'new']);
    await move(ctx, ada.principal, 'ASK-1', { to: 'accepted' }, k());
    expect([await state(), await again()]).toEqual(['accepted', 'accepted']);
    const second = (await put(ctx, ada.principal, { kind: 'ST', title: 'Send the money back' }, k())).key;
    await link(ctx, ada.principal, second, { rel: 'came-from', target: 'ASK-1' }, k());
    await move(ctx, ada.principal, second, { to: 'done' }, k());
    expect(await state()).toBe('resolved');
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

  test('requests a team sends on to another space flood their asker with mail, or the line that says so is lost', async () => {
    const { t, ada, bob, k, heard, mailed } = await asked();
    await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Payments' }) });
    await t.json('/api/v1/workspaces/payments/documents', { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: 'title: Payments requests\nkind: { prefix: PAY, name: Payments requests, base: request }\nviews: []\n' }) });
    const sent = await put(t.ctx, ada.principal, { item: 'ASK-1', kind: 'payments' }, k());
    expect(sent.key).toBe('PAY-1');
    const told = await heard(bob);
    expect(told.map((n) => n.kind)).toEqual(['request']);
    expect(told[0]!.body).toContain('Shop sent this on to Payments, where it is PAY-1.');
    expect(await mailed('bob@example.com')).toEqual([]);
    // What the new team says is an answer, and is mailed as any is. Someone with no inbox is mailed of the move too.
    await note(t.ctx, ada.principal, 'PAY-1', 'We start on Monday.', k(), { audience: 'public' });
    expect(await mailed('bob@example.com')).toHaveLength(1);
    await t.ctx.db.query('update users set pending_since = now() where id = $1', [bob.principal.userId]);
    await put(t.ctx, ada.principal, { item: 'PAY-1', kind: 'ASK' }, k());
    expect(await mailed('bob@example.com')).toHaveLength(2);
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

describe('who asks for a request', () => {
  const refusal = (run: Promise<unknown>): Promise<string> => run.then(() => 'not refused', (e: Error) => e.message);

  test('a second person who needs it is no asker: they hear no step, write no note, or are named to the public', async () => {
    const { t, ada, bob, cy, eve, k, heard } = await asked();
    const { ctx } = t;
    const post = (who: { headers: Record<string, string> }, body: unknown) => t.json('/api/v1/items/ASK-1/askers', { method: 'POST', headers: { ...who.headers, 'idempotency-key': k() }, body: JSON.stringify(body) });
    // A reader who has not joined adds nobody.
    expect((await post(cy, { person: 'eve@example.com' })).status).toBe(403);
    expect((await post(cy, {})).status).toBe(200);
    expect(((await post(cy, {})).body as { status: string }).status).toBe('unchanged');
    expect((await post(cy, { person: 'eve@example.com' })).status).toBe(200);
    const { item } = await findItem(ctx, ada.principal, 'ASK-1');
    expect([item.askerId, item.askers]).toEqual([bob.principal.userId, [cy.principal.userId, eve.principal.userId]]);
    expect(item.watchers).toEqual([bob.principal.userId, cy.principal.userId, eve.principal.userId]);
    const { folded, stored } = await rebuild(ctx.db, item.id);
    expect(folded).toEqual(stored);
    expect((await heard(eve)).map((n) => n.title)).toContain('You were added to ASK-1: A refund page');
    await note(ctx, ada.principal, 'ASK-1', 'We start on Monday.', k(), { audience: 'public' });
    expect((await heard(cy)).map((n) => n.title)).toEqual(['ada@example.com replied on ASK-1: A refund page']);
    // What a second asker writes is public, and another reader is not told who they are.
    await note(ctx, cy.principal, 'ASK-1', 'So do we.', k());
    expect((await heard(bob)).at(-1)!.title).toBe('Another asker wrote on ASK-1: A refund page');
    const page = JSON.stringify((await t.json('/w/' + t.made.slug + '/work/ASK-1', { headers: { ...bob.headers, [PAGE_HEADER]: '1' } })).body);
    expect(page).toContain('So do we.');
    expect(page).not.toContain('cy@example.com');
    // The words, who reads it, and the withdraw stay the first asker's.
    expect(await refusal(put(ctx, cy.principal, { item: 'ASK-1', title: 'Mine now' }, k()))).not.toBe('not refused');
    expect(await refusal(put(ctx, cy.principal, { item: 'ASK-1', private: true }, k()))).not.toBe('not refused');
    expect(await refusal(move(ctx, cy.principal, 'ASK-1', { to: 'withdrawn', note: 'No.' }, k()))).not.toBe('not refused');
    // Once it is private nobody new comes by themselves, or by a second asker's hand; the first asker still adds people.
    await put(ctx, bob.principal, { item: 'ASK-1', private: true }, k());
    await t.bearer('dan');
    expect(await refusal(join(ctx, cy.principal, 'ASK-1', 'dan@example.com', k()))).toContain('only the person who asked first');
    expect(await refusal(join(ctx, bob.principal, 'ASK-1', 'nobody@example.com', k()))).toContain('nobody here goes by');
    await join(ctx, bob.principal, 'ASK-1', 'dan@example.com', k());
    expect((await findItem(ctx, ada.principal, 'ASK-1')).item.askers).toHaveLength(3);
  });

  test('a request filed for someone is its filer\'s, or hides that its asker never signed in', async () => {
    const { t, ada, bob, cy, k, heard, mailed } = await asked();
    const { ctx } = t;
    expect(await refusal(put(ctx, bob.principal, { kind: 'ASK', title: 'For cy', for: 'cy@example.com' }, k()))).toContain('only the team');
    await put(ctx, ada.principal, { kind: 'ASK', title: 'Gift cards', labels: { type: 'change' }, for: 'cy@example.com' }, k());
    await put(ctx, ada.principal, { kind: 'ASK', title: 'Loyalty points', labels: { type: 'change' }, for: 'new@example.com' }, k());
    expect((await findItem(ctx, ada.principal, 'ASK-2')).item.askerId).toBe(cy.principal.userId);
    expect((await heard(cy)).map((n) => n.title)).toEqual(['ASK-2 was filed for you: Gift cards']);
    expect((await mailed('new@example.com')).map((m) => m.title)).toEqual(['ASK-3 was filed for you: Loyalty points']);
    const cards = (await get(ctx, ada.principal, ['ASK-2', 'ASK-3'])).flatMap((c) => ('card' in c ? [c.card] : []));
    expect(cards.map((c) => [c.asker, c.filing?.filedBy, c.filing?.unmet])).toEqual([['cy@example.com', 'ada@example.com', undefined], ['new@example.com', 'ada@example.com', true]]);
  });

  test('a merge or a repeat drops who asked, tells them nothing, or signs up one who had stopped', async () => {
    const { t, ada, bob, cy, eve, k, heard } = await asked();
    const { ctx } = t;
    await put(ctx, cy.principal, { kind: 'ASK', title: 'Money back', labels: { type: 'change' } }, k());
    await join(ctx, eve.principal, 'ASK-2', true, k());
    await watch(ctx, eve.principal, 'ASK-2', false, k());
    await reshape(ctx, ada.principal, 'ASK-2', { do: 'merge', into: 'ASK-1' }, k());
    const now = (await findItem(ctx, ada.principal, 'ASK-1')).item;
    expect(now.askers).toEqual([cy.principal.userId, eve.principal.userId]);
    expect(now.watchers).toEqual([bob.principal.userId, cy.principal.userId]);
    expect((await heard(bob)).at(-1)!.body).toContain('ASK-2 (Money back) asked for the same thing and was joined to this one. 3 people asked for it now');
    expect((await heard(cy)).at(-1)!.title).toContain('ASK-1');
    const dan = await t.bearer('dan');
    await put(ctx, dan.principal, { kind: 'ASK', title: 'Refunds', labels: { type: 'change' } }, k());
    await link(ctx, dan.principal, 'ASK-3', { rel: 'duplicates', target: 'ASK-1' }, k());
    await move(ctx, dan.principal, 'ASK-3', { to: 'duplicate' }, k());
    expect((await findItem(ctx, ada.principal, 'ASK-1')).item.askers).toHaveLength(3);
  });
});

describe('whether a resolved request is solved', () => {
  const open = async (t: { ctx: AppContext }, who: { principal: Principal }, key: string) => (await findItem(t.ctx, who.principal, key)).item;
  const mine = (i: Awaited<ReturnType<typeof open>>, who: { principal: Principal }) => i.questions.find((q) => q.to.some((o) => o.id === who.principal.userId))!.id;

  test('nobody who asked is asked, one answer clears the other, a yes moves it, or a no leaves it closed', async () => {
    const { t, ada, bob, cy, k, heard } = await asked();
    const { ctx } = t;
    await join(ctx, cy.principal, 'ASK-1', true, k());
    await move(ctx, ada.principal, 'ASK-1', { to: 'resolved', note: 'It is on the site.' }, k());
    let now = await open(t, ada, 'ASK-1');
    expect(now.questions.map((q) => [q.header, q.by, q.to.map((o) => o.id)])).toEqual([[SOLVED_HEAD, null, [bob.principal.userId]], [SOLVED_HEAD, null, [cy.principal.userId]]]);
    // One notice says it is resolved and asks, and no second one repeats it.
    expect((await heard(bob)).map((n) => [n.title, n.body.includes(SOLVED_HEAD)])).toEqual([['ASK-1 is resolved: A refund page', true]]);
    // Nobody answers for them, and words alone say neither.
    await expect(answerQuestion(ctx, ada.principal, 'ASK-1', { option: SOLVED, question: mine(now, bob) }, k())).rejects.toThrow('only they know');
    await expect(answerQuestion(ctx, bob.principal, 'ASK-1', { text: 'Thanks.', question: mine(now, bob) }, k())).rejects.toThrow('your words go with it');
    const quiet = (await heard(ada)).length;
    await answerQuestion(ctx, bob.principal, 'ASK-1', { option: SOLVED }, k());
    now = await open(t, ada, 'ASK-1');
    expect([now.state, now.questions.length, (await heard(ada)).length]).toEqual(['resolved', 1, quiet]);
    await answerQuestion(ctx, cy.principal, 'ASK-1', { option: NOT_SOLVED, text: 'It keeps my money.' }, k());
    now = await open(t, ada, 'ASK-1');
    expect([now.state, now.questions]).toEqual(['new', []]);
    const { folded, stored } = await rebuild(ctx.db, now.id);
    expect(folded).toEqual(stored);
    const back = (await ctx.db.query<{ data: { note: string; audience: string } }>("select data from item_events where item_id = $1 and type = 'moved' order by position desc limit 1", [now.id]))[0]!.data;
    expect(back).toMatchObject({ note: 'It keeps my money.', audience: 'public' });
    // Resolved once more, both are asked once more.
    await move(ctx, ada.principal, 'ASK-1', { to: 'resolved', note: 'Now it pays.' }, k());
    expect((await open(t, ada, 'ASK-1')).questions).toHaveLength(2);
  });

  test('a desk that asks nothing asks, one that asks once a week asks twice, or a person is asked of what they closed themselves', async () => {
    const { t, ada, bob, slug, k } = await asked();
    const { ctx } = t;
    const resolved = async (who: { principal: Principal }, title: string): Promise<number> => {
      const { key } = await put(ctx, who.principal, { kind: 'ASK', title, labels: { type: 'change' } }, k());
      await move(ctx, ada.principal, key, { to: 'resolved', note: 'Done.' }, k());
      return (await open(t, ada, key)).questions.length;
    };
    await ctx.db.query("insert into desk_people (id, org_id, workspace_id, subject_kind, subject_id, standing) select 'd1', org_id, id, 'user', $2, 'agent' from workspaces where slug = $1", [slug, ada.principal.userId]);
    const says = async (pick: string, often: string) => decide(ctx, ada.principal, 'ada@example.com', await placeOf(ctx, ada.principal, slug), 'asked', { pick: [pick], with: pick === 'nothing' ? {} : { often } });
    await says('nothing', 'each');
    expect(await resolved(bob, 'Refunds by post')).toBe(0);
    await says('solved', 'week');
    expect([await resolved(bob, 'Refunds in cash'), await resolved(bob, 'Refunds by card')]).toEqual([1, 0]);
    await says('solved', 'each');
    expect([await resolved(bob, 'Refunds by check'), await resolved(ada, 'Refunds by wire')]).toEqual([1, 0]);
  });

  test("its mail has no answer to press, a scanner presses it, or a press answers for somebody else", async () => {
    const { t, ada, bob, k, mailed } = await asked();
    const { ctx } = t;
    await ctx.db.query('update users set pending_since = now() where id = $1', [bob.principal.userId]);
    await move(ctx, ada.principal, 'ASK-1', { to: 'resolved', note: 'It is on the site.' }, k());
    const [mail] = await mailed('bob@example.com');
    expect(mail!.links.map((l) => l.title)).toEqual([SOLVED, NOT_SOLVED, 'Open in Vantage', 'Stop hearing about this request']);
    const [yes, no] = mail!.links.map((l) => new URL(l.url).pathname);
    const standing = async () => { const i = await open(t, ada, 'ASK-1'); return [i.state, i.questions.length]; };
    for (const path of [yes!, no!]) expect([(await t.app.request(path)).status, await standing()]).toEqual([200, ['resolved', 1]]);
    expect((await t.app.request(`${no!.slice(0, -2)}xx`, { method: 'POST' })).status).toBe(404);
    const press = async (path: string, words: string) => { const r = await t.app.request(path, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ words }) }); return [r.status, r.headers.get('set-cookie'), (await r.text()).includes('refund')]; };
    expect(await press(no!, 'It keeps my money.')).toEqual([200, null, false]);
    expect(await standing()).toEqual(['new', 0]);
    // The other link does nothing once it was answered.
    expect(await press(yes!, '')).toEqual([200, null, false]);
    expect(await standing()).toEqual(['new', 0]);
    const last = (await ctx.db.query<{ actor_id: string; data: { note: string } }>("select actor_id, data from item_events where type = 'moved' order by position desc limit 1"))[0]!;
    expect([last.actor_id, last.data.note]).toEqual([bob.principal.userId, 'It keeps my money.']);
  });

  test('the count leaves out a request nobody answered for, or reads one its team opened again as solved', async () => {
    const { t, ada, bob, k } = await asked();
    const { ctx } = t;
    const kind = (await kindNamed(ctx.db, ada.principal.orgId, 'ASK'))!;
    for (const [i, title] of ['By post', 'In cash', 'By card', 'By wire'].entries()) {
      const { key } = await put(ctx, bob.principal, { kind: 'ASK', title, labels: { type: 'change' } }, k());
      await move(ctx, ada.principal, key, i === 3 ? { to: 'declined', note: 'No.' } : { to: 'resolved', note: 'Done.' }, k());
      if (i < 2) await answerQuestion(ctx, bob.principal, key, { option: i ? NOT_SOLVED : SOLVED }, k());
    }
    expect(await solvedPart(ctx.db, ada.principal.orgId, 'ASK', kind.definition, kind.id)).toContain('change: 1 solved by the word of who asked, 1 answered back, 1 asked and not answered; 1 declined');
  });

  test('a rating is asked for before a yes, kept twice, given by an agent, or read by the public', async () => {
    const { t, ada, bob, cy, slug, k, mailed } = await asked();
    const { ctx } = t;
    await ctx.db.query("insert into desk_people (id, org_id, workspace_id, subject_kind, subject_id, standing) select 'd1', org_id, id, 'user', $2, 'agent' from workspaces where slug = $1", [slug, ada.principal.userId]);
    await decide(ctx, ada.principal, 'ada@example.com', await placeOf(ctx, ada.principal, slug), 'asked', { pick: ['rating'], with: { often: 'each' } });
    await join(ctx, cy.principal, 'ASK-1', true, k());
    await move(ctx, ada.principal, 'ASK-1', { to: 'resolved', note: 'It is on the site.' }, k());
    const now = await open(t, ada, 'ASK-1');
    const page = async (who: { principal: Principal }) => (await publicItem(ctx, who.principal, await findReadable(ctx, who.principal, 'ASK-1'))).asking!.rate ?? false;
    expect(await page(bob)).toBe(false);
    await expect(rateIt(ctx, bob.principal, 'ASK-1', { stars: 5 }, k())).rejects.toThrow('no rating');
    // The mail's yes leads to it on the same press, with no sign-in.
    const [mail] = await mailed('bob@example.com');
    const yes = new URL(mail!.links[0]!.url).pathname;
    const post = async (path: string, body: Record<string, string>) => { const r = await t.app.request(path, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body) }); return [r.status, await r.text()] as const; };
    const rate = yes.replace('/yes/', '/rate/');
    expect((await post(yes, {}))[1]).toContain(`action="${rate}"`);
    expect([(await post(rate, {}))[0], (await post(`${rate}x`, { stars: '4' }))[0], await page(bob)]).toEqual([400, 404, true]);
    expect((await post(rate, { stars: '4', words: 'Quick.' }))[1]).toContain('Thank you');
    expect((await post(rate, { stars: '1' }))[1]).toContain('already');
    expect(await page(bob)).toBe(false);
    await answerQuestion(ctx, cy.principal, 'ASK-1', { option: SOLVED, question: mine(now, cy) }, k());
    expect(await page(cy)).toBe(true);
    const kind = (await kindNamed(ctx.db, ada.principal.orgId, 'ASK'))!;
    expect(await solvedPart(ctx.db, ada.principal.orgId, 'ASK', kind.definition, kind.id)).toContain('1 of 2 asked for a rating gave one (1 gave 4)');
    expect(await toldSince(ctx.db, ada.principal.orgId, [now.workspaceId], new Date(Date.now() - 60_000))).toEqual({ asked: 2, yes: 2, no: 0, rates: 2, stars: [4] });
    // What one person gave is for the team, not for everyone who reads the request.
    expect(JSON.stringify(await publicLog(ctx.db, now, { userId: cy.principal.userId, teamIds: [] }))).not.toContain('Quick.');
    const { folded, stored } = await rebuild(ctx.db, now.id);
    expect(folded).toEqual(stored);
  });

  test("the hub's own answer, once its asker says it was enough, leaves the request open", async () => {
    const { t, ada, bob, k } = await asked();
    const { ctx } = t;
    const { def } = await ctx.db.transaction(async (tx) => {
      const s = (await stateById(tx, (await open(t, ada, 'ASK-1')).id, true))!;
      const def = (await kindById(tx, s.kindId))!.definition;
      await askSolved(tx, def, s, null, []);
      return { def };
    });
    expect(def.base).toBe('request');
    expect((await open(t, ada, 'ASK-1')).state).toBe('new');
    await answerQuestion(ctx, bob.principal, 'ASK-1', { option: SOLVED }, k());
    expect((await open(t, ada, 'ASK-1')).state).toBe('resolved');
    expect((await open(t, ada, 'ASK-1')).questions).toEqual([]);
  });
});
