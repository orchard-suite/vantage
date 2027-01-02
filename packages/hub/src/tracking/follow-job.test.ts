/** Follow-ups (VAN-3163 point 5): a question waits its type's working days, then a draft waits for a person; an answer stops it all, and the last one leaves it to the owner. */
import { describe, expect, test } from 'bun:test';
import { outsidePerson } from '../auth/people.ts';
import { agent } from '../mcp/testing.ts';
import { personPrincipal } from '../models/desk.ts';
import { draftPass } from '../service-desk/draft.ts';
import { world } from '../testing.ts';
import { publicItem } from '../web/public-item.ts';
import { findReadable } from './access.ts';
import { followUp } from './follow-job.ts';
import { ASK_AGAIN, RESOLVE_IT, WITHDRAW_IT } from './hub-questions.ts';
import { ask } from './questions.ts';
import { put } from './write.ts';

const REQUESTS = (days: number) => `title: Requests
kind:
  prefix: ASK
  name: Requests
  base: request
  types: [{ name: how-to, nature: question, follow_up: { days: ${days}, tries: 2 } }, { name: fault, nature: problem }]
views: []
`;
const DEE = 'dee@umbrella.example';
const Q = 'Which card did you pay with for the refund?';

/** Gus works the requests of Ada's shop. Dee, a customer, asked how long a refund takes, and a help page says where the card is named. */
const shop = world(async (t) => {
  const [ada, gus] = [await t.bearer('ada'), await t.bearer('gus')];
  const send = async (path: string, method: string, body: unknown) => {
    const r = await t.json(`/api/v1/workspaces${path}`, { method, headers: ada.headers, body: JSON.stringify(body) });
    expect(r.status, JSON.stringify(r.body)).toBeLessThan(300);
    return r.body;
  };
  await send('', 'POST', { name: 'Shop', slug: 'shop' });
  const doc = ((await send('/shop/documents', 'POST', { yaml: REQUESTS(2) }))['document'] as { slug: string }).slug;
  const help = ((await send('/shop/documents', 'POST', { yaml: 'title: Shop help\nviews:\n  - { id: refunds, kind: doc, title: Refunds, file: pages/refunds.md }\n  - { id: hours, kind: doc, title: Opening hours, file: pages/hours.md }\n', pages: { 'pages/refunds.md': '# Refunds\n\nThe receipt of your refund names the card you did pay with.\n', 'pages/hours.md': '# Opening hours\n\nThe doors open at nine.\n' } }))['document'] as { slug: string }).slug;
  await send('/shop', 'PATCH', { settings: { help } });
  await send('/shop/grants', 'POST', { role: 'author', subjectKind: 'user', subjectId: gus.principal.userId });
  const dee = (await outsidePerson(t.ctx.db, ada.principal.orgId, DEE, 'Dee Sample'))!.userId;
  await put(t.ctx, gus.principal, { kind: 'ASK', title: 'How long does a refund take?', body: 'I sent the shoes back.', labels: { type: 'how-to' }, copied: true, mailed: true, customer: { name: 'Dee Sample' }, for: DEE, owner: 'me' }, 'dee-asks');
  return { ada, gus, dee, doc, org: ada.principal.orgId };
});

const at = (s: string): number => Date.parse(`${s}Z`);

async function seeded(env: Readonly<Record<string, string>> = {}) {
  const t = await shop({ env });
  const { db } = t.ctx;
  const { dee, org, ada, gus } = t.made;
  const press = async (who: string, method: string, path: string, body: unknown) => {
    const r = await t.json(`/api/v1/items/${path}`, { method, headers: { 'x-forwarded-user': who, 'x-forwarded-email': `${who}@example.com`, origin: t.ctx.config.PUBLIC_URL, 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify(body) });
    expect(r.status, JSON.stringify(r.body)).toBeLessThan(300);
  };
  /** Gus asks Dee by his own hand, at his browser. */
  const question = async () => {
    const { token: _, ...person } = gus.principal;
    await ask(t.ctx, { ...person, via: 'session', surface: 'browser' }, 'ASK-1', Q, crypto.randomUUID(), undefined);
  };
  const { id } = (await db.query<{ id: string }>("select id from items where key = 'ASK-1'"))[0]!;
  const events = <T>(sql: string) => db.query<T & { at: Date; position: string }>(`select e.*, e.data ->> 'text' as text from item_events e where e.item_id = $1 and ${sql} order by e.position`, [id]);
  /** Moves the request's whole history, so that its newest event of a kind was at this moment. */
  const moveTo = async (sql: string, when: number) => {
    const by = (+(await events(sql)).at(-1)!.at - when) / 1000;
    await db.query("update item_events set at = at - $2 * interval '1 second' where item_id = $1", [id, by]);
    await db.query("update item_rows set questions = (select jsonb_agg(jsonb_set(q, '{at}', to_jsonb(to_char(((q ->> 'at')::timestamptz - $2 * interval '1 second') at time zone 'utc', 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')))) from jsonb_array_elements(questions) q) where id = $1 and jsonb_array_length(questions) > 0", [id, by]);
  };
  const drafts = () => events<{ text: string; data: { follow: number } }>("e.data ? 'follow' and not exists (select 1 from item_events r where r.item_id = e.item_id and r.type in ('note-retracted', 'note-audience') and (r.data ->> 'note')::bigint = e.position)");
  const job = async () => (await db.query<{ run_at: Date }>("select run_at from jobs where dedupe_key = $1 and state = 'queued'", [`follow:${id}`]))[0]?.run_at;
  const look = (now?: number) => followUp(t.ctx, org, { item: id }, now);
  const reached = async () => {
    const d = (await personPrincipal(db, dee))!;
    return `${JSON.stringify(await publicItem(t.ctx, d, await findReadable(t.ctx, d, 'ASK-1')))}\n${JSON.stringify(await db.query('select title, body from notifications where user_id = $1', [dee]))}`;
  };
  /** A question to the owner that waits, and the words of its answers. */
  const asks = async () => (await db.query<{ q: { id: string; header: string; to: unknown; choices: { label: string }[] } }>("select q from items i, jsonb_array_elements(i.questions) q where i.id = $1 and q ->> 'header' = 'They did not answer'", [id])).map((r) => r.q);
  const state = async () => (await db.query<{ state: string }>('select state from items where id = $1', [id]))[0]!.state;
  /** One question to Dee, asked so long ago that her two days are up, and every follow-up sent and left the same way. */
  const silent = async (tries: number) => {
    await question();
    await moveTo("e.type = 'asked'", at('2026-10-07T10:00'));
    for (let n = 1; n <= tries; n++) {
      await look();
      const [d] = await drafts();
      expect(d!.data.follow).toBe(n);
      await press('gus', 'POST', `ASK-1/notes/${d!.position}/send`, { text: d!.text });
      await moveTo("e.data ? 'sent'", at('2026-10-07T10:00'));
    }
    await look();
  };
  return { t, db, question, id, ada, gus, dee, press, events, moveTo, drafts, job, look, reached, asks, state, silent };
}

describe('a follow-up', () => {
  test('counts a weekend or a day off as time to answer, or asks before its job looked again', async () => {
    const s = await seeded();
    await s.db.query("insert into sources (id, org_id, name, connector, slug, client_id, workspace_id) select 'hours', $1, 'Hours', 'git', 'hours', 'c1', id from workspaces where slug = 'shop'", [s.t.made.org]);
    await s.db.query("insert into time_calendars (source_id, org_id, id, hours_per_day, workdays, non_working) values ('hours', $1, 'c', 8, '{1,2,3,4,5}', '{2026-10-12}')", [s.t.made.org]);
    await s.question();
    expect(+(await s.job())!).toBeGreaterThan(Date.now());
    // Asked on Friday at 15:00 with the Monday off: two working days end on Wednesday at 15:00.
    await s.moveTo("e.type = 'asked'", at('2026-10-09T15:00'));
    await s.db.query("delete from jobs where kind = 'follow-up'");
    await s.look(at('2026-10-14T14:59'));
    expect(await s.drafts()).toEqual([]);
    expect(+(await s.job())!).toBe(at('2026-10-14T15:00'));
    await s.look(at('2026-10-14T15:00'));
    expect((await s.drafts()).map((d) => d.data.follow)).toEqual([1]);
    // A second look writes no second one.
    await s.look(at('2026-10-15T15:00'));
    expect(await s.drafts()).toHaveLength(1);
  });

  test('reaches whoever asked with no Send, or says nothing of what was asked and of the help page that answers', async () => {
    const s = await seeded();
    await s.silent(0);
    const [d] = await s.drafts();
    expect(d!.text).toContain(Q);
    expect(d!.text).toContain('From the help pages: [Refunds](');
    expect(d!.text).not.toContain('Opening hours');
    expect(await s.reached()).not.toContain('still waiting');
    expect(JSON.stringify(await s.db.query('select title from notifications where user_id = $1', [s.gus.principal.userId]))).toContain('ASK-1 has a draft reply to send');
    await s.db.query("delete from jobs where kind = 'follow-up'");
    await s.press('gus', 'POST', `ASK-1/notes/${d!.position}/send`, { text: d!.text });
    expect(await s.reached()).toContain('still waiting');
    // It starts the wait again, for the same two days.
    expect(+(await s.job())!).toBeGreaterThan(Date.now());
    expect(await s.drafts()).toEqual([]);
  });

  test('stands after they answered, by the question or by a note', async () => {
    const s = await seeded();
    await s.silent(0);
    const word = (text: string) => s.t.json('/api/v1/items/ASK-1/notes', { method: 'POST', headers: { 'x-forwarded-user': 'dee', 'x-forwarded-email': DEE, origin: s.t.ctx.config.PUBLIC_URL, 'content-type': 'application/json', 'idempotency-key': text }, body: JSON.stringify({ text, audience: 'public' }) });
    expect((await word('The blue one')).status).toBeLessThan(300);
    expect(await s.drafts()).toEqual([]);
    await s.look(at('2030-01-07T12:00'));
    expect(await s.drafts()).toEqual([]);
  });

  test('goes on past its last try, or the owner is not asked, and an ask nobody answers yet is asked twice', async () => {
    const s = await seeded();
    await s.silent(2);
    await s.look();
    expect(await s.drafts()).toEqual([]);
    expect((await s.asks()).map((q) => [q.to, q.choices.map((c) => c.label)])).toEqual([[[{ kind: 'user', id: s.gus.principal.userId }], [ASK_AGAIN, RESOLVE_IT, WITHDRAW_IT]]]);
    expect(await s.reached()).not.toContain('They did not answer');
    // One more, at once, and then the owner again.
    await s.press('gus', 'POST', 'ASK-1/answer', { question: (await s.asks())[0]!.id, option: ASK_AGAIN });
    expect(await s.asks()).toEqual([]);
    await s.look();
    const [d] = await s.drafts();
    expect(d!.data.follow).toBe(3);
    await s.press('gus', 'POST', `ASK-1/notes/${d!.position}/send`, { text: d!.text });
    await s.moveTo("e.data ? 'sent'", at('2026-10-07T10:00'));
    await s.look();
    expect(await s.asks()).toHaveLength(1);
  });

  test.each([[RESOLVE_IT, 'resolved'], [WITHDRAW_IT, 'withdrawn']])('"%s" leaves it open, or sends whoever asked the words of the owner', async (option, state) => {
    const s = await seeded();
    await s.silent(2);
    await s.press('gus', 'POST', 'ASK-1/answer', { question: (await s.asks())[0]!.id, option, text: 'Kept among us' });
    expect(await s.state()).toBe(state);
    expect(await s.reached()).toContain('We have not heard from you');
    expect(await s.reached()).not.toContain('Kept among us');
  });

  test('is written past what whoever asked may read, or a model that fails leaves none', async () => {
    const s = await seeded({ AI_KEY_KIND: 'claude-subscription', AI_API_KEY: 'test-token', AI_MODEL: 'claude-test' });
    let read = '';
    const say = (reply: string) => draftPass(s.t.ctx, { model: 'claude-test', ask: async (r) => ((read = JSON.stringify(r)), { text: JSON.stringify({ reply }), model: r.model, usage: { input: 9, output: 9, cacheRead: 0, cacheWrite: 0 } }) });
    await s.press('gus', 'POST', 'ASK-1/notes', { text: 'The warranty ran out, so stall them' });
    await s.silent(0);
    expect(await s.drafts()).toEqual([]);
    await say('We still need to know which card you used. Your receipt names it. Could you look?');
    expect(read).toContain('names the card');
    expect(read).not.toContain('warranty');
    const [d] = await s.drafts();
    expect(d!.text).toStartWith('We still need to know which card you used. Your receipt names it. Could you look?\n\nFrom the help pages: [Refunds](');
    // Thrown away, it starts the wait again and is no try; the next one falls back to plain words when the model makes up a price.
    await s.press('gus', 'POST', `ASK-1/notes/${d!.position}/retract`, {});
    await s.moveTo("e.type = 'note-retracted'", at('2026-10-08T10:00'));
    await s.look();
    await say('Tell us by 1 March or pay $450.');
    expect((await s.drafts()).map((x) => [x.data.follow, x.text.includes('450'), x.text.includes(Q)])).toEqual([[1, false, true]]);
  });

  test('is not counted by type and by tries, or a type that takes no number is taken', async () => {
    const s = await seeded();
    await s.silent(1);
    const a = await agent(s.t, s.ada.headers);
    expect(await a.call('vantage_read', { addresses: ['ASK#waiting-on-asker'] })).toContain('how-to: 1 waiting: 1 followed up once; 1 had their time to answer');
    expect(await a.call('vantage_read', { addresses: ['ASK'] })).toContain('2 working days');
    const bad = await s.t.json(`/api/v1/workspaces/shop/documents`, { method: 'POST', headers: s.ada.headers, body: JSON.stringify({ yaml: REQUESTS(0).replace('ASK', 'BAD') }) });
    expect(bad.status).toBe(422);
  });
});
