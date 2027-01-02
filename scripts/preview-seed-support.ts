/**
 * The preview hub's support desk (VAN-5108): a space whose people work its
 * requests from the Desk. Gus, Fay, and Sam work it and Hal runs it, and
 * none of them owns the space. Sam is off, and nobody covers. Its customers
 * are Bob, Cy, Dee, and Eve, and three phone queues of the catalog are its own. Cy also reads its numbers. Its requests stand at
 * every time a desk sees: late, due soon, due on a later day, and waiting
 * on the one who asked.
 */
import type { Principal } from '../packages/hub/src/auth/principal.ts';
import { dayOf } from '../packages/hub/src/day.ts';
import type { TestApp } from '../packages/hub/src/testing.ts';
import { followUp } from '../packages/hub/src/tracking/follow-job.ts';
import { ask } from '../packages/hub/src/tracking/questions.ts';
import { SUPPORT_MAIL } from './preview-seed-calls.ts';
import { STORE_LANE } from './preview-seed-contacts.ts';
import { seedHistory } from './preview-seed-history.ts';

type Headers = Record<string, string>;
type Call = (headers: Headers, method: string, path: string, body?: unknown) => Promise<Record<string, unknown>>;
type Person = { readonly headers: Headers; readonly email: string; readonly principal: Principal };

const KIND = `title: Support ticket
kind:
  prefix: SUP
  name: Support ticket
  base: request
  labels:
    - { name: priority, type: choice, title: Priority, choices: [Low, Normal, High] }
  types:
    - { name: problem, title: Something is broken, nature: problem, hint: "A screen, a till, or a printer does not work." }
    - { name: question, title: A question, nature: question, hint: You want an answer., follow_up: { days: 1, tries: 2 } }
    - { name: change, title: A change, nature: change, hint: You want something added or moved. }
    - { name: refund, title: Money back, nature: problem, hint: You paid too much or for the wrong thing., reply_approvers: [hal@example.com] }
views: []
`;

interface Filed {
  readonly by: 'bob' | 'cy' | 'dee' | 'eve';
  readonly title: string;
  readonly body: string;
  readonly type: 'problem' | 'question' | 'change' | 'refund';
  readonly high?: true;
  /** How many minutes ago it came in. */
  readonly ago: number;
  /** Who took it on; none when nobody has. */
  readonly has?: 'gus' | 'fay' | 'sam';
  /** What its person wrote back. */
  readonly said?: string;
  /** What that reply said happens next: they write again in so many hours, or they wait for the customer. */
  readonly then?: { readonly what: 'write' | 'wait'; readonly hours: number };
  /** The reply Fay's agent wrote, which waits for a Send. */
  readonly draft?: string;
  /** How many minutes ago they said it; just now when left out. */
  readonly told?: number;
  /** What the customer wrote back. */
  readonly back?: string;
  /** The steps of the first play that are done, each with what the customer said. */
  readonly steps?: readonly string[];
  /** What its person wrote as they solved it, and whether the customer said yes to it already. */
  readonly solved?: { readonly note: string; readonly yes?: true };
  /** What its person asked the customer, who has not answered. */
  readonly asks?: { readonly header: string; readonly why: string; readonly question: string; /** How many minutes ago it was asked, when their time to answer is up. */ readonly told?: number };
}

const DAY = 1440;
const TICKETS: readonly Filed[] = [
  { by: 'bob', title: 'Price labels print half', body: 'The bottom half of every label is blank since this morning. We open at ten.', type: 'problem', high: true, ago: 105 },
  { by: 'dee', title: 'The order screen is blank', body: 'It is blank on both tills. Yesterday it worked.', type: 'problem', ago: 35 },
  { by: 'eve', title: 'Till 3 will not open', body: 'The drawer on till 3 is stuck shut. We open at nine and it is our busiest lane.', type: 'problem', high: true, ago: 80, has: 'gus', said: 'Can you turn the till off for a full minute, then on, and tell me if the light by the key goes green?', told: 60, steps: ['', 'Red'], back: 'Did that. The light stays red.' },
  { by: 'cy', title: 'Add our new store to the portal', body: 'It opens next month. It needs its own orders page.', type: 'change', ago: DAY + 120, has: 'gus', said: 'I can do that. I will have it ready this week.', then: { what: 'write', hours: 48 } },
  { by: 'eve', title: 'The night count runs twice', body: 'We get two counts each night since Monday.', type: 'problem', ago: DAY + 30, has: 'fay', said: 'I found the second job. I will turn it off today.', then: { what: 'write', hours: 3 }, draft: 'The second count is off now. Tonight you get one count, at ten as always. Please check it tomorrow, and write to me if you see two again.' },
  { by: 'cy', title: 'The scale at the deli reads high', body: 'It is off by a few grams.', type: 'problem', ago: DAY * 4, has: 'gus', said: 'Press the zero key with nothing on it. Does it hold?', then: { what: 'wait', hours: 0.5 }, told: 3 * DAY },
  { by: 'dee', title: 'The gift card page is slow', body: 'It takes a minute to open.', type: 'problem', ago: DAY, has: 'gus', said: 'Which store are you in when it is slow?', then: { what: 'wait', hours: 30 } },
  { by: 'bob', title: 'Move the returns desk to the front till', body: 'People wait in two lines now.', type: 'change', ago: 2 * DAY, has: 'gus', said: 'Yes, we can move it.', asks: { header: 'Which till takes the returns?', why: 'Two tills stand at the front.', question: 'Which till should take the returns?' } },
  { by: 'dee', title: 'A clerk cannot see the stock page', body: 'It says the page is not for them.', type: 'question', ago: 5 * DAY + 60, has: 'fay', said: 'I can open it for them.', asks: { header: 'Who is the clerk?', why: 'I open the page for one person at a time.', question: 'What is the email address of the clerk?', told: 5 * DAY } },
  { by: 'eve', title: 'The receipt printer is out of ink', body: 'The last receipts are too light to read.', type: 'problem', ago: 2 * DAY, has: 'gus', solved: { note: 'A new ribbon came this morning, and the receipts are dark again.', yes: true } },
  { by: 'dee', title: 'The back door scanner beeps all day', body: 'It beeps each time someone walks by.', type: 'problem', ago: 2 * DAY, has: 'fay', solved: { note: 'I turned it away from the hall, so it only sees the door.' } },
  { by: 'bob', title: 'The stock count is one short', body: 'Every night it says one less than we have.', type: 'problem', ago: DAY + 200, has: 'sam', said: 'I see it too. I will look at what changed.', then: { what: 'write', hours: 5 } },
  { by: 'eve', title: 'Our logo is missing on receipts', body: 'It left after the update.', type: 'problem', ago: 2 * DAY + 90, has: 'sam', said: 'Can you send me the logo you want?', then: { what: 'wait', hours: 28 } },
  { by: 'cy', title: 'We paid for the same labels twice', body: 'The March bill has the order of 40 rolls on it two times.', type: 'refund', ago: 200, has: 'fay', draft: 'You are right, the bill has the same order twice. We send the money for the second one back to your card today. It takes about five working days.' },
];

/** How long ago the desk was set up. What changed since is still news. */
const SET_UP_DAYS = 90;

/** What the one who runs the desk decided already; the rest is theirs to pick. */
const DECIDED: readonly (readonly [string, { readonly pick: readonly string[]; readonly with?: Readonly<Record<string, string>> }])[] = [
  ['hours', { pick: ['own'], with: { opens: '08:00', closes: '18:00', week: 'mon-sat' } }],
  ['high', { pick: ['site', 'money'] }],
  ['order', { pick: ['soonest'] }],
  ['take', { pick: ['each'] }],
  ['start', { pick: ['read', 'beside', 'easy'] }],
  ['asked', { pick: ['rating'] }],
  ['numbers', { pick: ['first', 'word', 'calls', 'solved'] }],
];

/** What the desk does when the same thing comes in again. The first one is the one Gus works by on till 3. */
const PLAYS: readonly { readonly title: string; readonly types: readonly string[]; readonly steps: readonly Readonly<Record<string, string>>[] }[] = [
  { title: 'A till will not open', types: ['problem'], steps: [{ text: 'Ask for a full restart' }, { kind: 'ask', text: 'Ask what color the light is' }, { text: 'Red: send a new drawer', link: 'https://orders.example.com/new?ticket={ticket}', opens: 'the order form' }, { kind: 'reply', text: 'Tell them which till to use' }, { kind: 'later', text: 'Call the next morning', when: 'morning' }] },
  { title: 'Labels print wrong', types: ['problem'], steps: [{ kind: 'ask', text: 'Ask which printer it is' }, { text: 'Ask them to change the roll' }, { kind: 'ask', text: 'Ask for a photo of one label' }, { kind: 'reply', text: 'Say when they can print again' }] },
  { title: 'A store is down', types: ['problem'], steps: [{ kind: 'call', text: 'Call Ada, at any hour', who: 'Ada', phone: '555 010 0100' }, { text: 'Make the ticket High' }, { kind: 'reply', text: 'Say we are on it, and when they hear more' }] },
  { title: 'A customer is upset', types: [], steps: [{ kind: 'call', text: 'Call them before you write', who: 'them' }, { text: 'Let them finish' }, { kind: 'later', text: 'Write the next morning', when: 'morning' }] },
  { title: 'Someone needs a page opened', types: ['question'], steps: [{ kind: 'ask', text: 'Ask for their email address' }, { text: 'Open the page for them' }] },
];

export async function seedSupport(t: TestApp, call: Call, ada: Person, desk: { readonly gus: Person; readonly fay: Person; readonly sam: Person; readonly hal: Person }, customers: Readonly<Record<Filed['by'], Person>>, /** Fay's agent, which writes the drafts. */ agent: (run: string) => Headers): Promise<void> {
  const db = t.ctx.db;
  // What a person says themselves goes as their browser sends it: a word on a token is their agent's, and answers nobody.
  const press = (who: Person): Headers => ({ 'x-forwarded-user': who.email.slice(0, who.email.indexOf('@')), 'x-forwarded-email': who.email, origin: t.ctx.config.PUBLIC_URL });
  const { slug } = (await call(ada.headers, 'POST', '/workspaces', { name: 'Shop Support' })) as { slug: string };
  await call(ada.headers, 'POST', `/workspaces/${slug}/documents`, { name: 'Support ticket', yaml: KIND });
  await call(ada.headers, 'PATCH', `/workspaces/${slug}`, { settings: { mail: SUPPORT_MAIL, lanes: [STORE_LANE, { name: 'Everyone', holders: [], gate: { weigh: false }, targets: { answer: 1.5, resolve: 24 } }] } });
  await call(ada.headers, 'PUT', `/workspaces/${slug}/desk`, { agents: [desk.gus.email, desk.fay.email, desk.sam.email], managers: [desk.hal.email], readers: [customers.cy.email], phones: ['orders', 'web', 'support'] });
  for (const [question, answer] of DECIDED) await call(desk.hal.headers, 'PUT', `/playbook/${slug}/${question}`, { ...answer, new: 'How we start' });
  const plays: { id: string; steps: { id: string }[] }[] = [];
  for (const body of PLAYS) plays.push((await call(desk.hal.headers, 'POST', `/playbook/${slug}/plays`, { ...body, new: 'How we start' })) as { id: string; steps: { id: string }[] });
  await db.query("update playbook_news set at = at - $1 * interval '1 day'", [SET_UP_DAYS + 30]);
  await db.query("update desk_people set created_at = created_at - $1 * interval '1 day'", [SET_UP_DAYS]);
  // Two things changed since. Everyone read the first, and Gus has not read the second.
  const [till] = PLAYS;
  await call(desk.hal.headers, 'PUT', `/playbook/${slug}/plays/${plays[0]!.id}`, { ...till, steps: till!.steps.map((s, i) => ({ ...s, id: plays[0]!.steps[i]!.id, ...(i === 3 ? { text: 'Tell them which till to use today' } : {}) })), new: 'What we do when a till will not open' });
  await call(desk.hal.headers, 'PUT', `/playbook/${slug}/call-back`, { pick: ['1h'], new: 'Call backs are due in an hour', why: 'one caller in three called again' });
  const fresh = await db.query<{ id: string }>('select id from playbook_news where at > now() - interval \'1 day\' order by at');
  const read = (who: Person, ids: readonly string[]) => call(who.headers, 'POST', `/playbook/${slug}/read`, { ids });
  await read(desk.fay, fresh.map((n) => n.id));
  await read(desk.gus, [fresh[0]!.id]);
  await db.query("update playbook_news set at = at - interval '2 days' where at > now() - interval '1 day'");
  for (const f of TICKETS) {
    const { key } = (await call(customers[f.by].headers, 'PUT', '/items', { kind: 'SUP', title: f.title, body: f.body, labels: { type: f.type } })) as { key: string };
    const [row] = await db.query<{ id: string }>('select id from items where key = $1', [key]);
    if (f.high) await call(desk.gus.headers, 'PUT', '/items', { item: key, labels: { priority: 'High' } });
    if (f.has) {
      const who = desk[f.has];
      await call(who.headers, 'PUT', '/items', { item: key, owner: who.email });
      if (f.said) await call(press(who), 'POST', `/items/${key}/notes`, { text: f.said, audience: 'public', ...(f.then ? { then: { what: f.then.what, at: new Date(Date.now() + f.then.hours * 3_600_000).toISOString() } } : {}) });
      if (f.draft) await call(agent('run-reply'), 'POST', `/items/${key}/notes`, { text: f.draft, draft: true });
      if (f.told) {
        await db.query("update item_events set at = at - $2 * interval '1 minute' where item_id = $1 and type in ('noted', 'next')", [row!.id, f.told]);
        // A step said that long ago has run out by now.
        if (f.then) await db.query("update item_rows set next = jsonb_set(next, '{at}', to_jsonb((now() - interval '20 minutes')::text)) where id = $1", [row!.id]);
      }
      if (f.steps) for (const [i, said] of f.steps.entries()) await call(press(who), 'POST', '/service-desk/step', { ticket: key, play: plays[0]!.id, step: plays[0]!.steps[i]!.id, ...(said ? { said } : {}) });
      if (f.back) await call(press(customers[f.by]), 'POST', `/items/${key}/notes`, { text: f.back, audience: 'public' });
      if (f.solved) {
        await call(press(who), 'POST', `/items/${key}/move`, { to: 'resolved', note: f.solved.note });
        if (f.solved.yes) await call(press(customers[f.by]), 'POST', `/items/${key}/answer`, { option: 'Yes, it did' });
      }
      if (f.asks) await ask(t.ctx, { ...who.principal, via: 'session' }, key, f.asks.question, crypto.randomUUID(), { header: f.asks.header, why: f.asks.why, words: true });
      if (f.asks?.told) {
        await db.query("update item_events set at = at - $2 * interval '1 minute' where item_id = $1 and type in ('asked', 'noted')", [row!.id, f.asks.told]);
        await db.query("update item_rows set questions = (select jsonb_agg(jsonb_set(q, '{at}', to_jsonb(((q ->> 'at')::timestamptz - $2 * interval '1 minute')::text))) from jsonb_array_elements(questions) q) where id = $1", [row!.id, f.asks.told]);
        await followUp(t.ctx, ada.principal.orgId, { item: row!.id });
      }
    }
    await db.query("update item_events set at = at - $2 * interval '1 minute' where item_id = $1 and type = 'created'", [row!.id, f.ago]);
    if (f.has) {
      // Its person took it soon after it came, and wrote then, unless the seed says when.
      const took = Math.max(1, f.ago - 15);
      await db.query("update item_events set at = now() - $2 * interval '1 minute' where item_id = $1 and type = 'assigned'", [row!.id, took]);
      await db.query("update desk_takes set at = now() - $2 * interval '1 minute' where item_id = $1", [row!.id, took]);
      if (f.said && !f.told) await db.query("update item_events set at = now() - $2 * interval '1 minute' where item_id = $1 and type in ('noted', 'next', 'asked')", [row!.id, Math.max(1, f.ago - 40)]);
      // A solved one was solved earlier this morning.
      if (f.solved) await db.query("update item_events set at = at - interval '50 minutes' where item_id = $1 and type not in ('created', 'assigned')", [row!.id]);
    }
    await db.query("update item_rows set created_at = created_at - $2 * interval '1 minute' where id = $1", [row!.id, f.ago]);
  }
  await seedHistory(t, call, slug, desk, customers, plays.map((x, i) => ({ id: x.id, title: PLAYS[i]!.title })));
  // Sam is off, and nobody covers yet.
  await call(desk.hal.headers, 'PUT', '/service-desk/away', { desk: slug, who: desk.sam.email, back: dayOf(Date.now() + 5 * DAY * 60_000) });
}
