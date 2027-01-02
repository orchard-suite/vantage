/** The numbers of a service desk (VAN-5108, VAN-3094): what each way out tells whom, and that a number counts what happened, never a case that was nobody's fault. */
import { describe, expect, test } from 'bun:test';
import { dayCalls } from '../day/calls/setting.ts';
import { dayOf } from '../day.ts';
import { pageModel, world } from '../testing.ts';
import { TimeSettingSchema } from '../time/settings.ts';
import { WorkCalendar } from '../time/working.ts';
import { NOT_SOLVED } from '../tracking/hub-questions.ts';
import { awaySince } from './away.ts';
import { callCases, customerMail, mailBack, whoIs } from './numbers/catalog.ts';
import { casesOf } from './numbers/cases.ts';
import { numbersDesks } from './numbers/look.ts';
import { sendMonthly } from './numbers/monthly.ts';
import { statsOf } from './numbers/person.ts';
import { recordOf, type Case } from './numbers/record.ts';
import { shareTile, type Cases, type What } from './numbers/shape.ts';
import { pickOf } from './picks.ts';
import { readNeed } from './reads.ts';
import type { MyDesk, Staff } from './roster.ts';
import type { DeskRow } from './rows.ts';
import { usualRules } from './rules.ts';

const at = (iso: string): number => Date.parse(iso);
/** Ticket, its customer, and who works it, with one word that came late and a solve that did not hold, in the first week of March. */
const shop = world(async (t) => {
  const [ada, bob, cy, gus, fay, hal, dee] = [await t.bearer('ada', { admin: true }), await t.bearer('bob'), await t.bearer('cy'), await t.bearer('gus'), await t.bearer('fay'), await t.bearer('hal'), await t.bearer('dee')];
  const send = async (who: string | { headers: Record<string, string> }, path: string, method: string, body: unknown): Promise<void> => {
    // A person's own press, as their browser sends it: a word on a token is their agent's.
    const headers = typeof who === 'string' ? { 'x-forwarded-user': who, 'x-forwarded-email': `${who}@example.com`, origin: t.ctx.config.PUBLIC_URL, 'content-type': 'application/json' } : who.headers;
    const r = await t.json(`/api/v1/${path}`, { method, headers: { ...headers, 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify(body) });
    expect(r.status, `${method} ${path} ${JSON.stringify(r.body)}`).toBeLessThan(300);
  };
  for (const [name, prefix] of [['Shop', 'ASK'], ['Harbor', 'HAR']] as const) {
    await send(ada, 'workspaces', 'POST', { name });
    await send(ada, `workspaces/${name.toLowerCase()}/documents`, 'POST', { yaml: `title: ${name} requests\nkind: { prefix: ${prefix}, name: ${name} requests, base: request }\nviews: []\n` });
  }
  await send(ada, 'workspaces/shop/desk', 'PUT', { agents: ['gus@example.com', 'fay@example.com'], managers: ['hal@example.com'], readers: ['cy@example.com'] });
  // Hal works the second desk and does not run it.
  await send(ada, 'workspaces/harbor/desk', 'PUT', { agents: ['hal@example.com', 'gus@example.com'], readers: ['cy@example.com'] });
  await send(bob, 'items', 'PUT', { kind: 'ASK', title: 'Price labels print half', body: 'Since this morning.' });
  const moments: { to: number; at: string }[] = [];
  const then = async (when: string, act?: () => Promise<void>): Promise<void> => {
    await act?.();
    const [e] = await t.ctx.db.query<{ last: string }>("select max(e.position)::text as last from item_events e join items i on i.id = e.item_id where i.key = 'ASK-1'");
    moments.push({ to: Number(e!.last), at: when });
  };
  const note = (who: string, text: string, next?: string) => send(who, 'items/ASK-1/notes', 'POST', { text, audience: 'public', ...(next ? { then: { what: next, at: new Date(Date.now() + 3_600_000).toISOString() } } : {}) });
  await then('2026-03-02T15:00:00Z');
  await then('2026-03-02T15:10:00Z', () => send(gus, 'items', 'PUT', { item: 'ASK-1', owner: 'gus@example.com' }));
  await then('2026-03-02T15:20:00Z', () => note('gus', 'I will look at it.', 'write'));
  await then('2026-03-02T16:30:00Z', () => note('gus', 'Which printer is it?', 'wait'));
  await then('2026-03-02T16:40:00Z', () => note('bob', 'The one by the door.'));
  await then('2026-03-02T16:50:00Z', () => send('gus', 'items/ASK-1/move', 'POST', { to: 'resolved', note: 'The roll was in the wrong way.' }));
  await then('2026-03-03T15:00:00Z', () => send('bob', 'items/ASK-1/answer', 'POST', { option: NOT_SOLVED }));
  for (const [i, m] of moments.entries()) await t.ctx.db.query(`update item_events set at = $3, data = case when type = 'next' and data ? 'step' then jsonb_set(data, '{step,at}', $4::jsonb) else data end where item_id = (select id from items where key = 'ASK-1') and position > $1 and position <= $2`, [i ? moments[i - 1]!.to : 0, m.to, m.at, JSON.stringify(i === 2 ? '2026-03-02T16:00:00.000Z' : '2026-03-04T15:00:00.000Z')]);
  await t.ctx.db.query("update item_rows set created_at = '2026-03-02T15:00:00Z', updated_at = '2026-03-03T15:00:00Z' where key = 'ASK-1'");
  return { ada, bob, cy, gus, fay, hal, dee };
});
type Hub = Awaited<ReturnType<typeof shop>>;
type Who = { readonly headers: Record<string, string>; readonly principal: { readonly userId: string } };
const NOW = at('2026-03-05T18:00:00Z');

describe('the numbers of a desk', () => {
  test('open for everyone who stands on it, name people only to who runs it, and never show a ticket to who only reads them', async () => {
    const t = await shop();
    const { ada, bob, cy, gus, fay, hal, dee } = t.made;
    // Whole weeks nearer, so each hour is still a working one.
    const nearer = [Math.floor((Date.now() - NOW) / (7 * 86_400_000)) * 7];
    await t.ctx.db.query("update item_events set at = at + $1 * interval '1 day', data = case when type = 'next' and data ? 'step' then jsonb_set(data, '{step,at}', to_jsonb(to_char(((data -> 'step' ->> 'at')::timestamptz + $1 * interval '1 day') at time zone 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"'))) else data end", nearer);
    await t.ctx.db.query("update item_rows set created_at = created_at + $1 * interval '1 day', updated_at = updated_at + $1 * interval '1 day'", nearer);
    const roles: readonly (readonly [string, Who])[] = [['admin', ada], ['manager', hal], ['agent', gus], ['teammate', fay], ['reader', cy], ['customer', bob], ['outsider', dee]];
    const who = (name: string): string => roles.find(([n]) => n === name)![1].principal.userId;
    const opened = async (path: string): Promise<string[]> => {
      const got = await Promise.all(roles.map(async ([name, w]) => [name, (await t.app.request(path, { headers: { ...w.headers, 'x-vantage-page': '1' } })).status] as const));
      return got.filter(([, s]) => s < 300).map(([n]) => n);
    };
    const STANDS = ['admin', 'manager', 'agent', 'teammate', 'reader'];
    for (const path of ['/desk/numbers/shop', '/api/v1/service-desk/numbers/shop', '/api/v1/service-desk/numbers/shop/cases?what=first', '/api/v1/service-desk/numbers/shop/cases?what=word']) expect([path, await opened(path)]).toEqual([path, STANDS]);
    // One person's own numbers: theirs, and whoever runs the desk. A reader of the numbers opens nobody's.
    for (const path of [`/desk/team/shop/${who('agent')}`, `/api/v1/service-desk/numbers/shop/person/${who('agent')}`, `/api/v1/service-desk/numbers/shop/cases?what=word&who=${who('agent')}`, `/api/v1/service-desk/numbers/shop/cases?what=next&who=${who('agent')}`]) expect([path, await opened(path)]).toEqual([path, ['admin', 'manager', 'agent']]);
    // What counts one person alone is never answered for a whole desk, and running one desk opens nobody on another.
    expect(await opened('/api/v1/service-desk/numbers/shop/cases?what=next')).toEqual([]);
    for (const path of [`/desk/team/harbor/${who('agent')}`, `/api/v1/service-desk/numbers/shop/cases?what=word&all=1&who=${who('agent')}`]) expect((await opened(path)).includes('manager')).toBe(false);
    expect(await opened('/desk/team/shop')).not.toContain('reader');

    const first = async (w: Who): Promise<Cases> => (await t.json('/api/v1/service-desk/numbers/shop/cases?what=word', { headers: w.headers })).body as unknown as Cases;
    const [told, theirs, reads] = [await first(hal), await first(fay), await first(cy)];
    expect([told.cases[0]!.who?.toLowerCase(), told.cases[0]!.href, told.cases[0]!.title]).toEqual(['gus', '/w/shop/work/ASK-1', 'Price labels print half']);
    expect([theirs.cases[0]!.who, theirs.cases[0]!.title]).toEqual([undefined, 'Price labels print half']);
    for (const path of ['/desk/numbers/shop', '/desk/numbers/shop?all=1', '/api/v1/service-desk/numbers/shop', ...(['first', 'word', 'back', 'messages', 'time', 'came', 'age', 'solved'] as const).map((w) => `/api/v1/service-desk/numbers/shop/cases?what=${w}`)]) {
      const text = await (await t.app.request(path, { headers: { ...cy.headers, 'x-vantage-page': '1' } })).text();
      expect([path, /Price labels|ASK-1|\bgus\b/i.exec(text)?.[0]]).toEqual([path, undefined]);
    }
    expect([reads.total, reads.good]).toEqual([told.total, told.good]);

    // A note for a talk is each one's own, and only about someone they may read.
    const note = (w: Who, text: string) => t.json('/api/v1/service-desk/note', { method: 'PUT', headers: w.headers, body: JSON.stringify({ desk: 'shop', who: who('agent'), text }) }).then((r) => r.status);
    expect([await note(hal, 'Ask about the late word'), await note(cy, 'x'), await note(fay, 'x'), await note(bob, 'x')]).toEqual([204, 404, 404, 404]);
    const page = async (w: Who) => (await pageModel(t, `/desk/team/shop/${who('agent')}`, w.headers, 'desk-person')).view.note;
    expect([await page(hal), await page(gus)]).toEqual(['Ask about the late word', '']);
  });

  test('count what happened: a word that came late, a first reply in time, and a solve the customer said did not hold', async () => {
    const t = await shop();
    const { gus, hal } = t.made;
    const org = gus.principal.orgId;
    const [space] = await t.ctx.db.query<{ id: string }>("select id from workspaces where slug = 'shop'");
    const { cases, tickets } = await recordOf(t.ctx.db, org, [space!.id], at('2026-02-10T00:00:00Z'), NOW);
    const of = (what: What): Case[] => cases.filter((c) => c.what === what);
    const MIN = 60_000;
    expect(of('first').map((c) => [c.good, c.who])).toEqual([[true, gus.principal.userId]]);
    expect(of('word').map((c) => [c.good, c.late! / MIN, c.who])).toEqual([[false, 30, gus.principal.userId]]);
    expect(of('back').map((c) => c.good)).toEqual([false]);
    expect(of('solved').map((c) => c.good)).toEqual([false]);
    // It is open again, so it is no solved ticket, and nobody's time is counted from it.
    expect([of('time').length, of('age').length, [...tickets.values()][0]!.open]).toEqual([0, 1, true]);
    const { desk } = await numbersDesks(t.ctx, hal.principal, 'shop');
    await t.ctx.db.query("insert into desk_away (workspace_id, user_id, org_id, starts, back, by) values ($1, $2, $3, '2026-03-02', '2026-03-03', 'hal')", [space!.id, gus.principal.userId, org]);
    const late = await casesOf(t.ctx, hal.principal, [desk], { what: 'word', before: 0 }, NOW);
    expect([late.cases[0]!.line.endsWith('Our word came 30 min late.'), late.cases[0]!.why.map((w) => w.toLowerCase())]).toEqual([true, ['gus was off that day.']]);
  });

  test('keep a time away that is over when another one is said', async () => {
    const t = await shop();
    const { gus } = t.made;
    const [space] = await t.ctx.db.query<{ id: string }>("select id from workspaces where slug = 'shop'");
    const day = (n: number): string => dayOf(Date.now() + n * 86_400_000);
    await t.ctx.db.query('insert into desk_away (workspace_id, user_id, org_id, starts, back, by) values ($1, $2, $3, $4::date, $5::date, $6)', [space!.id, gus.principal.userId, gus.principal.orgId, day(-9), day(-5), 'gus']);
    const away = (back: string | null) => t.json('/api/v1/service-desk/away', { method: 'PUT', headers: gus.headers, body: JSON.stringify({ desk: 'shop', back }) });
    for (const back of [day(3), day(4), null]) expect((await away(back)).status).toBe(204);
    expect((await awaySince(t.ctx.db, [space!.id], day(-30))).map((a) => [a.starts, a.back])).toEqual([[day(-9), day(-5)]]);
  });

  test('are sent once on the day to who asked and still stands on a desk, and the one who runs it is asked to read a solved ticket until they did', async () => {
    const t = await shop();
    const { ada, cy, fay, bob, hal, gus } = t.made;
    const org = cy.principal.orgId;
    const ask = (w: Who, on: boolean) => t.json('/api/v1/service-desk/monthly', { method: 'PUT', headers: w.headers, body: JSON.stringify({ on }) }).then((r) => r.status);
    expect([await ask(cy, true), await ask(fay, true), await ask(bob, true)]).toEqual([204, 204, 404]);
    await t.json('/api/v1/workspaces/shop/desk', { method: 'PUT', headers: ada.headers, body: JSON.stringify({ remove: ['fay@example.com'] }) });
    expect([await sendMonthly(t.ctx, org, '2026-04-01', NOW), await sendMonthly(t.ctx, org, '2026-04-01', NOW), await sendMonthly(t.ctx, org, '2026-05-01', NOW)]).toEqual([1, 0, 1]);

    const [space] = await t.ctx.db.query<{ id: string; slug: string; name: string }>("select id, slug, name from workspaces where slug = 'shop'");
    const desk: MyDesk = { ...space!, standing: 'manager' };
    await t.json('/api/v1/items/ASK-1/move', { method: 'POST', headers: { ...gus.headers, 'idempotency-key': 'done' }, body: JSON.stringify({ to: 'resolved', note: 'It holds now.' }) });
    const left = async () => (await readNeed(t.ctx.db, hal.principal, desk, Date.now())).map((n) => [n.title, n.act && 'href' in n.act ? n.act.href : undefined]);
    await t.json('/api/v1/playbook/shop/read', { method: 'PUT', headers: hal.headers, body: JSON.stringify({ pick: ['3'], new: 'I read three a week' }) });
    expect(await left()).toEqual([['One solved ticket left to read this week', '/w/shop/work/ASK-1']]);
    await pageModel(t, '/w/shop/work/ASK-1', hal.headers, 'item');
    expect(await left()).toEqual([]);
  });
});

describe('a case', () => {
  const calendar = new WorkCalendar(TimeSettingSchema.parse({}));
  const ways = new Map([['shop', { rules: usualRules(calendar.dayHours), calendar, decided: new Set<string>() }]]);
  const staff: readonly Staff[] = ['gus', 'fay'].map((id) => ({ id, addresses: [`${id}@example.com`], desks: ['shop'] }));
  const person = (id: string) => ({ blueprint: 'person', key: `${id}@example.com`, title: id });
  const call = (key: string, at: string, fields: Record<string, unknown>, rang: readonly string[], by?: string) => ({ blueprint: 'call', key, title: key, fields: { started_at: at, ...fields }, relations: { queue: [{ blueprint: 'call_queue', key: 'support', title: 'Support' }], rang: rang.map(person), agents: by ? [person(by)] : [] } });
  const missed = (key: string, at: string, rang: readonly string[], number: string, back: string) => call(key, at, { outcome: 'unanswered', caller_number: number, callback: 'called_back', returned_at: back }, rang);
  const setting = dayCalls({ DAY_CALLS: JSON.stringify({ call: 'call', queue: 'call_queue', customer: { kind: 'store', relation: 'store', noun: 'store' } }) })!;

  test('is never a call that came while the desk was closed, nor one that rang someone who was on another call', () => {
    const { cases } = callCases(
      [
        call('a', '2026-12-16T16:00:00Z', { outcome: 'answered', answered_at: '2026-12-16T16:00:10Z', ended_at: '2026-12-16T16:20:00Z' }, ['gus'], 'gus'),
        // Gus is on the first call when the second rings them and Fay.
        missed('b', '2026-12-16T16:05:00Z', ['gus', 'fay'], '+13125550101', '2026-12-17T12:00:00Z'),
        missed('c', '2026-12-16T05:00:00Z', ['fay'], '+13125550102', '2026-12-16T10:30:00Z'),
      ],
      { s: setting, desks: new Map([['support', 'shop']]), ways, who: whoIs(staff), given: new Map() },
      at('2026-12-17T20:00:00Z'),
    );
    const of = (what: What) => cases.filter((c) => c.what === what).map((c) => [c.of, c.good, c.who]);
    expect(of('calls')).toEqual([['call:a', true, 'gus'], ['call:b', false, undefined]]);
    expect(of('rang')).toEqual([['call:b', false, 'fay']]);
    // Who called in the night is owed a call from the morning on.
    expect(of('callback').map(([id, good]) => [id, good])).toEqual([['call:c', true], ['call:b', false]]);
  });

  test('of mail is one customer\'s wait, however often they wrote, and who wrote back to them ends it', () => {
    const mail = (key: string, when: string, to: string, sender = 'dee@umbrella.example') => ({ blueprint: 'customer_mail', key, title: key, fields: { received_at: when, sender, mailboxes: [to], subject: 'The order screen', outside: ['dee@umbrella.example'] }, relations: { store: [{ blueprint: 'store', key: 'umbrella', title: 'Umbrella' }] } });
    const desk = { id: 'shop', slug: 'shop', name: 'Shop', standing: 'reader' } as const;
    const came = customerMail([mail('m1', '2026-12-15T16:00:00Z', 'gus@example.com'), mail('m2', '2026-12-15T16:10:00Z', 'gus@example.com'), mail('m3', '2026-12-15T17:00:00Z', 'shop@example.com'), mail('m4', '2026-12-15T17:30:00Z', 'gus@example.com', 'fay@example.com'), { ...mail('m5', '2026-12-15T18:00:00Z', 'shop@example.com', 'hal@globex.example'), relations: {} }], { relation: 'store', staff, boxes: new Map([['shop@example.com', desk]]), desks: [desk] });
    // One from an address nobody can name counts, and is no customer's.
    expect(came.map((m) => [m.key, m.shared, m.customer?.name])).toEqual([['m1', false, 'Umbrella'], ['m2', false, 'Umbrella'], ['m3', true, 'Umbrella'], ['m5', true, undefined]]);
    const back = mailBack(came, [mail('o1', '2026-12-15T16:30:00Z', 'fay@example.com', 'fay@example.com')], new Set(), ways, new Map(), whoIs(staff), at('2026-12-16T20:00:00Z'));
    expect(back.map((c) => [c.of, c.good, c.who, c.size! / 60_000])).toEqual([['mail:m1', true, 'fay', 30]]);
  });

  test('is counted, and never made a share while there are fewer than twenty, and no middle is told of too few people', () => {
    expect([shareTile('first', { good: 9, of: 12 }, { good: 0, of: 0 }).big, shareTile('first', { good: 204, of: 224 }, { good: 9, of: 10 })]).toEqual(['9 of 12', { what: 'first', big: '91%', line: '204 of 224. Was 9 of 10' }]);
    const word = (who: string, good: boolean, i: number): Case => ({ what: 'word', id: `${who}${i}`, of: 'x', desk: 'shop', at: 0, who, good });
    const cases = ['gus', 'fay', 'sam'].flatMap((who) => Array.from({ length: 8 }, (_, i) => word(who, who !== 'sam' || i > 3, i)));
    const row = (people: readonly string[], own: boolean) => statsOf(cases, 'sam', people, own, false).find((s) => s.row.what === 'word')!;
    expect([row(['gus', 'fay', 'sam'], false).desk, row(['gus', 'fay', 'sam'], false).tone]).toEqual([100, 'warn']);
    // Someone who reads their own could tell one colleague from the other two.
    expect([row(['gus', 'fay', 'sam'], true).desk, row(['gus', 'sam'], false).desk]).toEqual([undefined, undefined]);
  });

  test('of a pick says what stood above it, and a High one that waited', () => {
    const row = (id: string, more: Partial<DeskRow> = {}) => ({ id, kind: 'ticket', title: id, ...more }) as DeskRow;
    const rows = [row('mine', { owner: { id: 'gus', name: 'Gus' } as unknown as NonNullable<DeskRow['owner']> }), row('first'), row('high', { priority: 'High' }), row('easy')];
    expect(pickOf(rows, 'easy', 'shop', 'gus')).toEqual({ item: 'easy', workspaceId: 'shop', userId: 'gus', place: 3, free: 3, first: 'first', high: 'high' });
    expect(pickOf(rows, 'first', 'shop', 'gus')).toEqual({ item: 'first', workspaceId: 'shop', userId: 'gus', place: 1, free: 3, high: 'high' });
    expect(pickOf(rows, 'mine', 'shop', 'gus')).toBeUndefined();
  });
});
