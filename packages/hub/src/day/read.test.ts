/** Reading a person's day through their tools at the gate (VAN-3157): routed by product, and kept as the hub's copy of their day (VAN-3192). */
import { tell, tellShelf } from '../templates/fixture.ts';
import { afterEach, describe, expect, test } from 'bun:test';
import { RUNNER, seeded } from '../jobs/fixture.ts';
import { dayOf } from '../day.ts';
import { readDay } from './read.ts';
import { refreshCopies } from './refresh.ts';
import { forgetMeetings } from './sources/microsoft.ts';
import { readTranscript } from './transcript.ts';
import type { Db } from '../db/db.ts';
import { personNotifications } from '../notify/notify.ts';
import { switchNet } from '../live/switches.ts';

const GATE = 'https://runtime-gate.example.com';
const LIVE = 'https://runtime-events.example.com/v1/live';
const template = { name: 'mail', title: 'mail', version: 3, owner: 'lead@example.com', runs: 'live', covers: 'personal', tested: 'passed' };
const GRAPH = 'graph.microsoft.com';
const TOOLS = [
  { id: 'mail.read', tier: 'person', product: GRAPH },
  { id: 'mail.calendar', tier: 'person', product: GRAPH },
  { id: 'mail.draft', tier: 'person', product: GRAPH, changes: true },
  { id: 'ledger.balance', tier: 'machine' },
];
const SUBJECT = 'Ember launch notes';
const PHOTO = '11111111-1111-1111-1111-111111111111';
const NO_PHOTO = '22222222-2222-2222-2222-222222222222';

/** A gate where each read reaches its own paths, as a runbook's mail template does, and refuses the rest before any call. */
async function world(grant = true, tools: readonly object[] = TOOLS) {
  const s = await seeded({ JOB_RUNNER: JSON.stringify({ ...RUNNER, gate: `${GATE}/` }) });
  await tell(s.t.ctx, s.ada.principal.orgId, template);
  const called: { tool: string; path: string }[] = [];
  const ended: string[] = [];
  const at = new Date(Date.now() - 3_600_000).toISOString();
  const graph: Record<string, [string, unknown]> = {
    '/v1.0/me/mailFolders/inbox/messages': ['mail.read', { value: [{ id: 'm1', subject: SUBJECT, from: { emailAddress: { name: 'Ada' } }, receivedDateTime: at }] }],
    '/v1.0/me/mailFolders/sentitems/messages': ['mail.read', { value: [] }],
    '/v1.0/me/onlineMeetings/om-a/transcripts/t1/content': ['mail.calendar', 'WEBVTT\n\n00:00:01.000 --> 00:00:04.000\n<v Sam Sample>Let us start with Beacon.</v>\n\n00:00:05.000 --> 00:00:07.000\n<v Ada>The launch is Friday.</v>\n'],
    '/v1.0/me/calendarView': ['mail.calendar', { value: [{ id: 'e1', subject: 'Comet standup', start: { dateTime: at.slice(0, 19) }, end: { dateTime: at.slice(0, 19) }, attendees: [{ emailAddress: { name: 'Sam Sample', address: 'sam@example.com' } }] }] }],
  };
  s.net.also = (c) => {
    if (c.url === LIVE && c.method === 'POST') {
      const { session } = JSON.parse(c.body ?? '{}') as { session: string };
      return Response.json({ session, secret: `secret-of-${session}`, until: '2026-12-31T00:00:00Z', grant, tools, skipped: [], all_risks: false, hub_waits: [] }, { status: 201 });
    }
    const end = /\/v1\/live\/([^/]+)$/.exec(c.url);
    if (end && c.method === 'DELETE') return (ended.push(end[1]!), Response.json({ ended: true }));
    const call = new RegExp(`^${GATE}/tools/([^/]+)/call$`).exec(c.url);
    if (!call) return undefined;
    const tool = decodeURIComponent(call[1]!);
    const { path, save } = (JSON.parse(c.body ?? '{}') as { inputs: { path: string; save?: boolean } }).inputs;
    called.push({ tool, path });
    if (path === `/v1.0/users/${PHOTO}/photos/48x48/$value` && tool === 'mail.read' && save) return Response.json({ state: 'succeeded', text: '200 OK\n4 bytes of image/jpeg', file: { type: 'image/jpeg', data: 'AAEC' } });
    const reach = graph[path];
    if (!reach || reach[0] !== tool) return Response.json({ state: 'refused', text: `${path} is not a path ${tool} reaches` });
    return Response.json({ state: 'succeeded', text: `200 OK\n${JSON.stringify(reach[1])}` });
  };
  const on = await s.t.json('/api/v1/switches/mail', { method: 'PUT', headers: s.ada.headers, body: JSON.stringify({ on: true, version: 3 }) });
  expect(on.status).toBe(200);
  return { ...s, called, ended };
}

afterEach(() => {
  forgetMeetings();
});

/** The tables that hold a word of the subject. */
async function holding(db: Db): Promise<string[]> {
  const tables = await db.query<{ name: string }>("select quote_ident(table_name) as name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'");
  const found: string[] = [];
  for (const { name } of tables) if ((await db.query<{ n: number }>(`select count(*)::int as n from ${name} x where x::text like $1`, [`%${SUBJECT}%`]))[0]!.n) found.push(name);
  return found;
}

describe("a person's day", () => {
  test('reads each path through the read that reaches it, never a tool that changes anything, and ends the session after', async () => {
    const { t, ada, called, ended } = await world();
    const day = await readDay(t.ctx, ada.principal);
    expect(day.day).toBe(dayOf());
    expect(day.activity.map((a) => [a.kind, a.title]).sort()).toEqual([['mail-in', SUBJECT], ['meeting', 'Comet standup']]);
    // Mail reads; tools that read no Teams chat or channel say so for Teams alone.
    expect(day.gaps).toEqual([{ source: 'teams', gap: 'unreached' }, { source: 'channels', gap: 'unreached' }, { source: 'calls', gap: 'off' }]);
    expect(called.some((c) => c.tool === 'mail.draft' || c.tool === 'ledger.balance')).toBe(false);
    // A path is tried on each read once, then goes straight to the one that reached it.
    const sent = called.filter((c) => c.path === '/v1.0/me/mailFolders/sentitems/messages');
    expect(sent.map((c) => c.tool)).toEqual(['mail.read']);
    expect(ended).toHaveLength(1);
  });

  test("a pane beside a person's mail is told their Sprout reads it only when their own tools do", async () => {
    const asked = async (w: Awaited<ReturnType<typeof world>>) => (await w.t.json('/api/office/reads', { headers: w.ada.headers })).body;
    expect(await asked(await world())).toEqual({ mail: true, files: false });
    expect(await asked(await world(true, [{ id: 'ledger.balance', tier: 'machine' }]))).toEqual({ mail: false, files: false });
    expect(await asked(await world(false))).toEqual({ mail: false, files: false });
  });

  test('a second read answers from the copy in Postgres with no call to the gate, so a rollout keeps it; only the copy holds a word of it', async () => {
    const { t, ada, called } = await world();
    const first = await readDay(t.ctx, ada.principal);
    const calls = called.length;
    const again = await readDay(t.ctx, ada.principal);
    expect(again.activity).toEqual(first.activity);
    expect(again.gaps).toEqual(first.gaps);
    expect(called).toHaveLength(calls);
    expect(await holding(t.ctx.db)).toEqual(['day_copies']);
  });

  test('the worker reads again, as the person, a day they look at once its copy is a minute old, and today for whoever opened Today this month', async () => {
    const { t, net, ada, bob, called, ended } = await world();
    await readDay(t.ctx, ada.principal);
    expect(await refreshCopies(t.ctx)).toBe(0);
    const calls = called.length;
    await t.ctx.db.query("update day_copies set read_at = now() - interval '2 minutes'");
    await t.ctx.db.query("update users set day_looked = now() - interval '2 days' where id = $1", [bob.principal.userId]);
    expect(await refreshCopies(t.ctx)).toBe(2);
    expect(called.length).toBeGreaterThan(calls);
    expect(ended).toHaveLength(3);
    const copies = await t.ctx.db.query<{ user_id: string; fresh: boolean }>("select user_id, read_at > now() - interval '1 minute' as fresh from day_copies order by user_id");
    expect(copies.map((c) => [c.user_id, c.fresh]).sort()).toEqual([[ada.principal.userId, true], [bob.principal.userId, true]].sort());
    expect(await refreshCopies(t.ctx)).toBe(0);
    // A gate that stops answering never empties a day the copy holds.
    const answer = net.also;
    net.also = (c) => (/\/tools\/[^/]+\/call$/.test(c.url) ? new Response('down', { status: 502 }) : answer?.(c));
    await t.ctx.db.query("update day_copies set read_at = now() - interval '2 minutes'");
    expect(await refreshCopies(t.ctx)).toBe(1);
    const day = await readDay(t.ctx, ada.principal);
    expect(day.activity.map((a) => a.title)).toContain(SUBJECT);
    expect(day.gaps.filter((g) => g.source === 'microsoft')).toEqual([]);
  });

  test('the day says why it holds nothing from Microsoft 365: no sign-in, the switch off, or no tool there; and the hub calls nothing as them', async () => {
    const unsigned = await world(false);
    expect((await readDay(unsigned.t.ctx, unsigned.ada.principal)).gaps.filter((g) => g.source === 'microsoft')).toMatchObject([{ source: 'microsoft', gap: 'sign-in' }]);
    expect(unsigned.called).toEqual([]);

    // Switched off, the copy forgets every word it held, and the day says why it holds none.
    const off = await world();
    await readDay(off.t.ctx, off.ada.principal);
    await off.t.json('/api/v1/switches/mail', { method: 'PUT', headers: off.ada.headers, body: JSON.stringify({ on: false }) });
    expect(await holding(off.t.ctx.db)).toEqual([]);
    const day = await readDay(off.t.ctx, off.ada.principal);
    expect(day.gaps.filter((g) => g.source === 'microsoft')).toEqual([{ source: 'microsoft', gap: 'off' }]);
    expect(day.activity).toEqual([]);

    const elsewhere = await world(true, [{ id: 'mail.read', tier: 'person' }, { id: 'ledger.balance', tier: 'machine' }]);
    expect((await readDay(elsewhere.t.ctx, elsewhere.ada.principal)).gaps.filter((g) => g.source === 'microsoft')).toEqual([{ source: 'microsoft', gap: 'unreached' }]);
    expect(elsewhere.called).toEqual([]);

    // A switch behind the catalog holds back only the products its tools reach: a late ledger never says mail waits on an admin.
    const { ctx } = elsewhere.t;
    const org = elsewhere.ada.principal.orgId;
    await ctx.db.query('update tool_switches set copy = null');
    await tell(ctx, org, { ...template, version: 4, holds: [{ tool: 'ledger.balance' }] });
    await tellShelf(ctx, org, { id: 'ledger.balance', product: 'ledger.example.com', levels: [{ name: 'read' }] }, { id: 'mail.read', product: GRAPH, levels: [{ name: 'read' }] });
    expect(await switchNet(ctx, org)).toMatchObject({ behind: 1 });
    await ctx.db.query('delete from day_copies');
    expect((await readDay(ctx, elsewhere.ada.principal)).gaps.filter((g) => g.source === 'microsoft')).toEqual([{ source: 'microsoft', gap: 'unreached' }]);
  });

  test("a switched tool's new version reaches the admin's Inbox once, Today says it waits on an admin, and turning it on brings the day back at once", async () => {
    const { t, ada, bob, net } = await world();
    expect((await readDay(t.ctx, bob.principal)).activity.length).toBeGreaterThan(0);
    // The runtime runs version 4 now, and the hub kept no copy of version 3, so nobody has either and no read of the person's reaches Graph.
    await t.ctx.db.query('update tool_switches set copy = null');
    await tell(t.ctx, ada.principal.orgId, { ...template, version: 4 });
    const answer = net.also;
    net.also = (c) => {
      if (c.url !== LIVE || c.method !== 'POST') return answer?.(c);
      const { session } = JSON.parse(c.body ?? '{}') as { session: string };
      return Response.json({ session, secret: `secret-of-${session}`, until: '2026-12-31T00:00:00Z', grant: true, tools: [{ id: 'ledger.balance', tier: 'machine' }], skipped: [{ template: 'mail', why: 'Graft serves version 4, not 3' }], all_risks: false, hub_waits: [] }, { status: 201 });
    };
    expect(await switchNet(t.ctx, ada.principal.orgId)).toEqual({ read: 1, behind: 1, told: 1 });
    expect(await switchNet(t.ctx, ada.principal.orgId)).toEqual({ read: 1, behind: 1, told: 0 });
    const told = (await personNotifications(t.ctx, ada.principal.userId)).filter((n) => n.kind === 'tools');
    expect(told.map((n) => n.title)).toEqual(['Version 4 of mail serves nobody until you turn it on']);
    expect(told[0]!.body).toContain('/admin/sprout/apps');
    expect((await personNotifications(t.ctx, bob.principal.userId)).filter((n) => n.kind === 'tools')).toEqual([]);
    await t.ctx.db.query("update day_copies set read_at = now() - interval '2 minutes'");
    await refreshCopies(t.ctx);
    expect((await readDay(t.ctx, bob.principal)).gaps.filter((g) => g.source === 'microsoft')).toEqual([{ source: 'microsoft', gap: 'waiting' }]);

    // The admin turns version 4 on: the next read of Today has the day again, with no other step.
    net.also = (c) => answer?.(c);
    expect((await t.json('/api/v1/switches/mail', { method: 'PUT', headers: ada.headers, body: JSON.stringify({ on: true, version: 4 }) })).status).toBe(200);
    const back = await readDay(t.ctx, bob.principal);
    expect(back.gaps.filter((g) => g.source === 'microsoft')).toEqual([]);
    expect(back.activity.map((a) => a.title)).toContain(SUBJECT);
    expect(await switchNet(t.ctx, ada.principal.orgId)).toEqual({ read: 1, behind: 0, told: 0 });
  });

  test('a transcript downloads as a text file named for its meeting, read live and kept nowhere', async () => {
    const { t, ada, ended } = await world();
    const r = await t.app.request('/api/v1/day/transcript/download?ref=om-a%2Ft1&name=Beacon%3A%20roadmap%20walk', { headers: ada.headers });
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toContain('text/plain');
    expect(r.headers.get('content-disposition')).toBe(`attachment; filename="Beacon roadmap walk transcript.txt"; filename*=UTF-8''Beacon%20roadmap%20walk%20transcript.txt`);
    expect(await r.text()).toBe('Beacon: roadmap walk\n\n00:00:01  Sam Sample\nLet us start with Beacon.\n\n00:00:05  Ada\nThe launch is Friday.\n');
    expect(ended).toHaveLength(1);
    expect((await t.app.request('/api/v1/day/transcript/download', { headers: ada.headers })).status).toBe(400);
  });

  test("a colleague's photo comes through the person's reads in one session, then from the copy, and a malformed id never reaches the gate", async () => {
    const { t, ada, ended, called } = await world();
    const r = await t.app.request(`/api/v1/day/photos?ids=${PHOTO},${NO_PHOTO}`, { headers: ada.headers });
    expect(r.status).toBe(200);
    expect(r.headers.get('cache-control')).toBe('private, max-age=86400');
    expect(await r.json()).toEqual({ photos: { [PHOTO]: 'data:image/jpeg;base64,AAEC', [NO_PHOTO]: null } });
    expect(ended).toHaveLength(1);
    const calls = called.length;
    expect(await (await t.app.request(`/api/v1/day/photos?ids=${NO_PHOTO},${PHOTO}`, { headers: ada.headers })).json()).toEqual({ photos: { [NO_PHOTO]: null, [PHOTO]: 'data:image/jpeg;base64,AAEC' } });
    expect((await t.app.request('/api/v1/day/photos?ids=../me', { headers: ada.headers })).status).toBe(400);
    expect((await t.app.request('/api/v1/day/photos', { headers: ada.headers })).status).toBe(400);
    expect(called).toHaveLength(calls);
  });

  test("an admin viewing as the person reads the person's copy and keeps none of their own, audited once a view in the admin's name with no word of it", async () => {
    const { t, ada, called } = await world();
    const viewed = { ...ada.principal, viewAs: { by: 'admin-1' } };
    // With no copy yet, the view reads live and keeps nothing.
    const live = await readDay(t.ctx, viewed);
    expect(called.length).toBeGreaterThan(0);
    expect(await holding(t.ctx.db)).toEqual([]);
    const own = await readDay(t.ctx, ada.principal);
    expect(own.activity).toEqual(live.activity);
    const calls = called.length;
    expect((await readDay(t.ctx, viewed)).activity).toEqual(own.activity);
    expect(called).toHaveLength(calls);
    expect((await readTranscript(t.ctx, viewed, 'om-a/t1')).lines).toHaveLength(2);
    const looks = async () => t.ctx.db.query<{ who: string; what: string; target: string; details: Record<string, string> }>("select who, what, target, details from audit where what like '%.read_as' order by at, what");
    const about = `user:${ada.principal.userId}`;
    expect(await looks()).toEqual([
      { who: 'admin-1', what: 'day.read_as', target: about, details: { about: ada.principal.userId, day: dayOf() } },
      { who: 'admin-1', what: 'transcript.read_as', target: about, details: { about: ada.principal.userId } },
    ]);
    expect(JSON.stringify(await looks())).not.toContain(SUBJECT);
    // A new view of the same day is a new look.
    await t.ctx.db.query("insert into audit (id, org_id, who, what, surface, target, at) values ('v2', $1, 'admin-1', 'view_as.start', 'browser', $2, now() + interval '1 second')", [ada.principal.orgId, about]);
    await readDay(t.ctx, viewed);
    expect((await looks()).filter((l) => l.what === 'day.read_as')).toHaveLength(2);
    // The person's own read is never audited as a look.
    await readDay(t.ctx, ada.principal);
    expect((await looks()).filter((l) => l.what === 'day.read_as')).toHaveLength(2);
  });
});
