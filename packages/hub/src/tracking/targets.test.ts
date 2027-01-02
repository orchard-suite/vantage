/** Targets on a request (VAN-3155 point 16): the clock runs in working time alone, stops for the asker, ends on a person's word, and its team is told in time. */
import { describe, expect, test } from 'bun:test';
import { itemPage, pageModel, world } from '../testing.ts';
import { setOrgSetting } from '../org-settings.ts';
import { replaceManagers } from '../people/managers.ts';
import { TimeSettingSchema } from '../time/settings.ts';
import { HOUR_MS, WorkCalendar } from '../time/working.ts';
import { findItem, reachOf } from './access.ts';
import { SOLVED, SOLVED_HEAD } from './hub-questions.ts';
import { kindById } from './kinds.ts';
import { ask } from './questions.ts';
import { note } from './write.ts';
import { find } from './read.ts';
import { nearestFirst, targetsPart } from './request-queue.ts';
import { targetNotice } from './target-notices.ts';
import { requestTargets, targetsOf, type TargetEvent } from './targets.ts';
import type { EventData } from './state.ts';
import type { ActorKind } from './store.ts';

const ASKS = 'title: Shop requests\nkind: { prefix: ASK, name: Shop requests, base: request }\nviews: []\n';
const LANES = [
  { name: 'Managers', holders: ['managers'], gate: { weigh: false }, targets: { answer: 4, resolve: 16 } },
  { name: 'Everyone', holders: [], gate: { weigh: true }, targets: { answer: 8 } },
];

const shop = world(async (t) => {
  // Ada owns the shop, bob writes it, cy asks as everyone may, and dan manages ada.
  const [ada, bob, cy, dan] = [await t.bearer('ada'), await t.bearer('bob'), await t.bearer('cy'), await t.bearer('dan')];
  const org = ada.principal.orgId;
  await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Shop', slug: 'shop' }) });
  expect((await t.json('/api/v1/workspaces/shop/documents', { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: ASKS }) })).status).toBe(201);
  for (const g of [{ role: 'author', subjectKind: 'user', subjectId: bob.principal.userId }, { role: 'filer', subjectKind: 'org', subjectId: org }]) expect((await t.json('/api/v1/workspaces/shop/grants', { method: 'POST', headers: ada.headers, body: JSON.stringify(g) })).status).toBe(201);
  expect((await t.json('/api/v1/workspaces/shop', { method: 'PATCH', headers: ada.headers, body: JSON.stringify({ settings: { lanes: LANES } }) })).status).toBe(200);
  await replaceManagers(t.ctx.db, org, [{ person: ['ada@example.com'], manager: ['dan@example.com'] }]);
  return { ada, bob, cy, dan, org };
});

async function seeded() {
  const t = await shop();
  type Who = 'ada' | 'bob' | 'cy' | 'dan';
  const as = (who: Who) => (method: string, path: string, body?: unknown) => t.json(`/api/v1${path}`, { method, headers: { 'idempotency-key': crypto.randomUUID(), ...t.made[who].headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const file = async (who: Who, title: string, type = 'question') => {
    const key = (await as(who)('PUT', '/items', { kind: 'ASK', title, labels: { type } })).body['key'] as string;
    return { key, id: (await findItem(t.ctx, t.made.ada.principal, key)).item.id };
  };
  const at = async (id: string, now = Date.now()) => (await requestTargets(t.ctx.db, t.made.org, [id], now)).get(id)!;
  /** Moves a request's whole history back, as if it had been filed that much sooner. */
  const age = (id: string, hours: number) => t.ctx.db.query("update item_events set at = at - $2 * interval '1 hour' where item_id = $1", [id, hours]);
  return { ...t, as, file, at, age };
}

/** Works every hour of every day, so a test never turns on the hour it runs. */
const ALWAYS = { workday: { from: '00:00', to: '24:00' }, expected: { mon: 24, tue: 24, wed: 24, thu: 24, fri: 24, sat: 24, sun: 24 } };

describe('working time', () => {
  const cal = new WorkCalendar(TimeSettingSchema.parse({}), ['2026-10-12']);
  const t = (s: string): number => Date.parse(`${s}Z`);

  test('hours on a weekend, on a day off, and outside the working day count for nothing', () => {
    // Friday 15:00 to Tuesday 11:00, with the Monday off: two hours on Friday, two on Tuesday.
    expect(cal.between(t('2026-10-09T15:00'), t('2026-10-13T11:00')) / HOUR_MS).toBe(4);
    expect(cal.after(t('2026-10-09T15:00'), 4 * HOUR_MS)).toBe(t('2026-10-13T11:00'));
    // Filed at night, the clock starts in the morning.
    expect(cal.after(t('2026-10-07T22:00'), HOUR_MS)).toBe(t('2026-10-08T10:00'));
    expect(new WorkCalendar(TimeSettingSchema.parse({ expected: { mon: 0, tue: 0, wed: 0, thu: 0, fri: 0 } })).after(t('2026-10-07T22:00'), HOUR_MS)).toBeUndefined();
  });

  test('a request filed on a Friday is late on Tuesday, and time spent waiting on its asker is not counted', async () => {
    const s = await seeded();
    const { key, id } = await s.file('cy', 'Where is my order');
    const item = (await findItem(s.ctx, s.made.ada.principal, key)).item;
    const def = (await kindById(s.ctx.db, item.kindId))!.definition;
    const [asker, bob] = [s.made.cy.principal.userId, s.made.bob.principal.userId];
    const log = (rows: readonly (readonly [string, Partial<EventData> & { type: string }, string | null, ActorKind?])[]): TargetEvent[] =>
      rows.map(([at, data, who, kind], i) => ({ position: i + 1, at: t(at), data: data as EventData, actorId: who, actorKind: kind ?? 'person', team: who === bob }));
    const on = (events: TargetEvent[], now: string, type = 'question', clock: 'with-them' | 'question' | 'never' = 'with-them') => targetsOf({ def, askerId: asker, type, lane: 'Everyone', promised: { answer: 4, resolve: 8 }, events, calendar: cal, clock, now: t(now) });
    const filed = ['2026-10-09T15:00', { type: 'created', class: 'not-started' }, asker] as const;
    const ask = ['2026-10-09T16:00', { type: 'asked', id: 'q1', text: 'Which order?', to: [{ kind: 'user', id: asker }] }, null, 'agent'] as const;
    const told = ['2026-10-14T09:00', { type: 'answered', asked: 'q1', text: 'The blue one' }, asker] as const;

    const plain = on(log([filed]), '2026-10-13T10:00');
    expect(plain.targets.map((x) => [x.what, x.state, x.left / HOUR_MS, x.due])).toEqual([['answer', 'running', 1, t('2026-10-13T11:00')], ['resolve', 'running', 5, t('2026-10-13T15:00')]]);
    expect(on(log([filed]), '2026-10-13T11:00').targets[0]!.state).toBe('missed');
    // Asked an hour in and answered on Wednesday: three hours are left from then, and an agent's question is no first answer.
    const waits = on(log([filed, ask]), '2026-10-13T16:00');
    expect([waits.onAsker, waits.targets[0]!.state, waits.targets[0]!.left / HOUR_MS, waits.targets[0]!.due]).toEqual([true, 'waiting', 3, undefined]);
    expect(on(log([filed, ask, told]), '2026-10-14T10:00').targets[0]).toMatchObject({ state: 'running', left: 2 * HOUR_MS, due: t('2026-10-14T12:00') });

    // The team said it waits for the asker: the clock stands still until the time it set, then runs again with nobody's press, and the asker's word starts it sooner.
    const hold = ['2026-10-09T16:00', { type: 'next', step: { what: 'wait', at: '2026-10-13T10:00:00Z' } }, bob] as const;
    expect(on(log([filed, hold]), '2026-10-13T09:30')).toMatchObject({ onAsker: true, targets: [{ state: 'waiting', left: 3 * HOUR_MS }, {}] });
    expect(on(log([filed, hold]), '2026-10-13T12:00')).toMatchObject({ onAsker: false, targets: [{ state: 'running', left: HOUR_MS }, {}] });
    expect(on(log([filed, hold, ['2026-10-13T09:00', { type: 'noted', text: 'The blue one' }, asker]]), '2026-10-13T10:00')).toMatchObject({ onAsker: false, targets: [{ state: 'running', left: 2 * HOUR_MS }, {}] });

    // A person's private note, an agent's public one, and a public one taken back answer nobody; a person's public word does.
    const note = (at: string, who: string | null, kind: ActorKind, audience?: string) => [at, { type: 'noted', text: 'It ships today', ...(audience ? { audience } : {}) }, who, kind] as const;
    const quiet = [filed, note('2026-10-09T15:10', bob, 'person'), note('2026-10-09T15:20', bob, 'agent', 'public'), note('2026-10-09T15:30', bob, 'person', 'public'), ['2026-10-09T15:31', { type: 'note-retracted', note: 4 }, bob]] as const;
    expect(on(log([...quiet] as never), '2026-10-09T16:00').targets[0]!.state).toBe('running');
    expect(on(log([...quiet, note('2026-10-09T15:40', bob, 'person', 'public')] as never), '2026-10-20T16:00').targets[0]).toMatchObject({ state: 'met', ended: t('2026-10-09T15:40') });
    // What the hub answered counts once its asker says it solved it, and never before.
    const hubAsks = ['2026-10-09T15:05', { type: 'asked', id: 'q2', text: 'It ships today.', header: SOLVED_HEAD, to: [{ kind: 'user', id: asker }] }, null, 'system'] as const;
    expect(on(log([filed, hubAsks]), '2026-10-13T10:00').targets[0]).toMatchObject({ state: 'running', left: HOUR_MS });
    expect(on(log([filed, hubAsks, ['2026-10-13T10:00', { type: 'answered', asked: 'q2', answer: 'No' }, asker]]), '2026-10-13T10:30').targets[0]!.state).toBe('running');
    expect(on(log([filed, hubAsks, ['2026-10-13T10:00', { type: 'answered', asked: 'q2', answer: SOLVED }, asker]]), '2026-10-13T12:00').targets[0]!.state).toBe('met');

    // A decline is told to the asker: it answers and closes. An answer back starts the clock where it stopped, and a withdraw owes nothing.
    const declined = ['2026-10-09T16:00', { type: 'moved', from: 'new', to: 'declined', class: 'parked', note: 'No' }, bob, 'agent'] as const;
    expect(on(log([filed, declined]), '2026-10-20T10:00').targets.map((x) => x.state)).toEqual(['met', 'met']);
    const back = ['2026-10-13T09:00', { type: 'moved', from: 'declined', to: 'new', class: 'not-started', note: 'Look again' }, asker] as const;
    expect(on(log([filed, declined, back]), '2026-10-13T10:00').targets[1]).toMatchObject({ state: 'running', left: 6 * HOUR_MS });
    expect(on(log([filed, ['2026-10-09T16:00', { type: 'moved', from: 'new', to: 'withdrawn', class: 'parked', note: 'Found it' }, asker]]), '2026-10-20T10:00').targets).toEqual([]);
    expect(on(log([filed]), '2026-10-09T16:00', 'change').targets.map((x) => x.what)).toEqual(['answer']);

    // Sent on from another space after a week, with its old team's answer, it owes its new team's whole time from then.
    const sent = ['2026-10-13T10:00', { type: 'rekinded', kindId: 'k2', from: 'k1', state: 'new', class: 'not-started', workspaceId: 'w2' }, null, 'person'] as const;
    expect(on(log([filed, note('2026-10-09T15:40', bob, 'person', 'public'), sent] as never), '2026-10-13T11:00').targets[0]).toMatchObject({ state: 'running', left: 3 * HOUR_MS });
    expect(id).toBe(item.id);
  });
});

describe('the team of a request', () => {
  test("a lane's targets reach its askers' requests, and an address that names a wrong hour is refused", async () => {
    const s = await seeded();
    expect((await s.at((await s.file('dan', 'Sales by week')).id)).targets.map((x) => [x.what, x.hours])).toEqual([['answer', 4], ['resolve', 16]]);
    expect((await s.at((await s.file('cy', 'A gift card', 'change')).id)).lane).toBe('Everyone');
    expect((await s.as('ada')('PATCH', '/workspaces/shop', { settings: { lanes: [{ ...LANES[1], targets: { answer: 0 } }] } })).status).toBe(400);
    expect((await s.as('cy')('GET', '/workspaces/shop/lanes?person=cy@example.com')).body['targets']).toEqual({ answer: 8 });
  });

  test('whoever works a request is told once when a quarter is left and once when it is late, and nobody hears of time that passed before the target was set', async () => {
    const s = await seeded();
    const { ctx, made } = s;
    await setOrgSetting(ctx.db, made.org, 'time', ALWAYS);
    const { key, id } = await s.file('cy', 'Where is my order');
    const job = async () => (await ctx.db.query<{ run_at: Date; payload: Record<string, unknown> }>("select run_at, payload from jobs where dedupe_key = $1 and state = 'queued'", [`target:${id}`]))[0];
    const said = async (who: 'ada' | 'bob' | 'cy') => (await ctx.db.query<{ title: string }>("select title from notifications where user_id = $1 and kind = 'target' order by created_at", [made[who].principal.userId])).map((r) => r.title);
    const first = (await job())!;
    expect(+first.run_at).toBe((await s.at(id)).targets[0]!.soon!);

    // Six and a half of its eight hours go by.
    const fire = async (hours: number) => {
      await s.age(id, hours);
      await ctx.db.query('delete from jobs where dedupe_key = $1', [`target:${id}`]);
      return targetNotice(ctx, made.org, { item: id, since: new Date(Date.now() - hours * HOUR_MS).toISOString() });
    };
    expect(await fire(6.5)).toBe(1);
    // Nobody owns it yet, so its space's owner hears; its asker never does.
    expect(await said('ada')).toEqual([`Time runs out to answer ${key}: Where is my order`]);
    expect(await said('cy')).toEqual([]);
    expect(+(await job())!.run_at).toBe((await s.at(id)).targets[0]!.due!);
    expect((await s.as('ada')('PUT', '/items', { item: key, owner: 'bob@example.com' })).status).toBe(201);
    expect(await fire(2)).toBe(1);
    expect(await said('bob')).toEqual([`${key} is late for its first answer: Where is my order`]);
    expect(await job()).toBeUndefined();
    // The daily net and a new target set nothing for time already gone.
    await targetNotice(ctx, made.org, {});
    expect(await job()).toBeUndefined();
    expect([await said('ada'), await said('bob')].map((x) => x.length)).toEqual([1, 1]);
  });

  test('a person asks the asker in plain words: the clock stands still, its page says it waits on them, they are told, and their answer starts it again', async () => {
    const s = await seeded();
    const { ctx, made } = s;
    await setOrgSetting(ctx.db, made.org, 'time', ALWAYS);
    const { key, id } = await s.file('cy', 'Where is my order');
    const as = (who: string) => ({ 'x-forwarded-user': who, 'x-forwarded-email': `${who}@example.com` });
    const page = (who: 'ada' | 'bob') => itemPage(s, `/w/shop/work/${key}`, as(who));
    const theirs = async () => (await pageModel(s, `/w/shop/work/${key}`, as('cy'), 'asked')).view.ask;
    const before = await page('bob');
    expect([before.card.at, before.card.bar.map((b) => b.kind).slice(-2), before.notes.write?.ask]).toEqual(['request', ['write', 'take'], true]);
    expect(before.question).toBeUndefined();

    expect((await s.as('bob')('POST', `/items/${key}/move`, { ask: 'Which order is it?' })).status).toBe(200);
    expect((await s.at(id)).targets[0]!.state).toBe('waiting');
    // Bob and the rest of the team wait on Cy, and owe nobody an answer.
    const [bobs, adas, cys] = [await page('bob'), await page('ada'), await theirs()];
    expect([bobs.card.at, bobs.card.rows[0]?.html, bobs.card.bar.map((b) => b.kind)]).toEqual(['asker', 'Which order is it?', ['take', 'write', 'unask']]);
    expect([adas.card.at, adas.agents?.runs.question, adas.card.say2]).toEqual(['asker', undefined, 'The time you promised stands still until then.']);
    expect(JSON.stringify(cys)).toContain('Which order is it?');
    const told = await ctx.db.query<{ title: string; body: string }>("select title, body from notifications where user_id = $1", [made.cy.principal.userId]);
    expect(JSON.stringify(told)).toContain('Which order is it?');

    expect((await s.as('cy')('POST', `/items/${key}/answer`, { text: 'The blue one', question: bobs.desk!.asked![0]!.id })).status).toBe(200);
    expect((await s.at(id)).targets[0]!.state).toBe('running');
    expect((await page('bob')).card.at).toBe('request');
    // An agent's question still takes its whole shape.
    expect((await s.as('bob')('POST', `/items/${key}/move`, { ask: 'And which size?', words: true })).status).toBe(400);
  });
});

describe('the queue of requests', () => {
  /** A world where everyone's questions are owed an answer in 8 hours, and a manager's in 4. */
  async function queued() {
    const s = await seeded();
    await setOrgSetting(s.ctx.db, s.made.org, 'time', ALWAYS);
    // A person's word is one from their own sign-in, never a key's.
    const bySignIn = { ...s.made.ada.principal, via: 'session' as const };
    const late = await s.file('cy', 'Late one');
    const soon = await s.file('cy', 'Soon one');
    const manager = await s.file('dan', 'Sales by week');
    const asked = await s.file('dan', 'Which order');
    await s.age(late.id, 9);
    await s.age(soon.id, 7);
    await s.age(asked.id, 2);
    await ask(s.ctx, bySignIn, asked.key, 'Which order is it?', 'q1', { header: 'Which order', words: true, why: 'We look it up.' });
    return { ...s, late, soon, manager, asked, bySignIn };
  }

  test('the nearest target comes first, what waits on its asker comes after, and a person outside the space learns neither', async () => {
    const s = await queued();
    const team = await reachOf(s.ctx, s.made.ada.principal);
    expect(await nearestFirst(s.ctx.db, s.made.org, [...team.roles.keys()])).toEqual([s.late.id, s.soon.id, s.manager.id, s.asked.id]);
    const page = await find(s.ctx, s.made.ada.principal, { kinds: ['ASK'] });
    expect(page.rows.map((r) => r.title)).toEqual(['Late one', 'Soon one', 'Sales by week', 'Which order']);
    expect(page.rows.map((r) => [r.queue?.lane, r.queue?.turn, r.queue?.target?.left])).toEqual([['Everyone', 'team', expect.stringMatching(/^1h.* late$/)], ['Everyone', 'team', expect.stringMatching(/ left$/)], ['Managers', 'team', expect.stringMatching(/ left$/)], ['Managers', 'asker', expect.stringMatching(/ left$/)]]);
    const outside = await find(s.ctx, s.made.cy.principal, { kinds: ['ASK'], publicly: true });
    expect(outside.rows.length).toBeGreaterThan(0);
    expect(JSON.stringify(outside.rows)).not.toContain('late');
    expect(outside.rows.every((r) => r.queue === undefined)).toBe(true);
  });

  test('one read counts the targets met and missed by lane and type', async () => {
    const s = await queued();
    await note(s.ctx, s.bySignIn, s.soon.key, 'It ships today', 'n1', { audience: 'public' });
    const kind = (await findItem(s.ctx, s.made.ada.principal, s.late.key)).item.kindId;
    const part = await targetsPart(s.ctx.db, s.made.org, 'ASK', kind);
    expect(part).toContain('Everyone  question: first answer 1 met, 1 missed, 0 still open');
    expect(part).toContain('Managers  question: first answer 1 met, 0 missed, 1 still open; resolve 0 met, 0 missed, 2 still open');
  });
});
