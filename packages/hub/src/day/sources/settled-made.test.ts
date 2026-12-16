import { describe, expect, test } from 'bun:test';
import { bare } from '../../testing.ts';
import { windowOf } from '../read.ts';
import { settledSource } from './settled.ts';
import { journalMarks, madeSource } from './made.ts';
import { seeded } from '../../jobs/fixture.ts';
import { makeRule } from '../../jobs/rules.ts';
import { liveInstalls } from '../../jobs/install.ts';
import { setArea } from '../../areas/area.ts';

const WORK = 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n';
const none = { reads: () => undefined };

describe('the settled and made sources', () => {
  test('a question the person answered spans from when it was asked of them to their answer', async () => {
    const t = await bare();
    const ada = await t.bearer('ada');
    const bob = await t.bearer('bob');
    const call = async (headers: Record<string, string>, method: string, path: string, body?: unknown): Promise<void> => {
      const r = await t.json(`/api/v1${path}`, { method, headers: { 'idempotency-key': crypto.randomUUID(), ...headers }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
      if (r.status >= 300) throw new Error(`${method} ${path} answered ${r.status}: ${JSON.stringify(r.body)}`);
    };
    await call(ada.headers, 'POST', '/workspaces', { name: 'Shop' });
    await call(ada.headers, 'POST', '/workspaces/shop/documents', { yaml: WORK });
    await call(ada.headers, 'POST', '/workspaces/shop/grants', { role: 'author', subjectKind: 'user', subjectId: bob.principal.userId });
    await call(ada.headers, 'PUT', '/items', { kind: 'SW', title: 'Cache the prices', owner: 'ada@example.com' });
    await call(bob.headers, 'POST', '/items/SW-1/hold', { person: 'me' });
    await call(bob.headers, 'POST', '/items/SW-1/move', { to: 'doing' });
    await call(bob.headers, 'POST', '/items/SW-1/move', { ask: 'Which cache?', header: 'Cache', why: 'The work waits on it.', words: true });
    expect((await settledSource.read(t.ctx, ada.principal, windowOf(), none)).activity).toEqual([]);
    await call(ada.headers, 'POST', '/items/SW-1/answer', { text: 'The shared one.' });
    const got = (await settledSource.read(t.ctx, ada.principal, windowOf(), none)).activity;
    expect(got.map((a) => [a.kind, a.key, a.lane, a.settled, a.href])).toEqual([['asked', 'SW-1', 'answer', 'answered', '/w/shop/work/SW-1']]);
    expect(Date.parse(got[0]!.end!)).toBeGreaterThanOrEqual(Date.parse(got[0]!.at));
    expect((await settledSource.read(t.ctx, bob.principal, windowOf(), none)).activity).toEqual([]);
  });

  test("a report a person's job handed in today is made for them, linked to its page in their area", async () => {
    const { t, ada, bob } = await seeded();
    await makeRule(t.ctx, ada.principal, { template: 'day-brief', fit: 'personal' });
    const install = (await liveInstalls(t.ctx.db, ada.principal.orgId)).find((i) => i.template === 'day-brief' && i.people.some((x) => x.user === bob.principal.userId))!;
    await t.ctx.db.query("insert into job_fires (id, org_id, install_id, person, run, cause, at, report) values ('f-1', $1, $2, $3, 'job-run-1', '{}', now(), 'day-brief-run-1')", [ada.principal.orgId, install.id, bob.principal.userId]);
    const area = await setArea(t.ctx.db, t.ctx.log, ada.principal.orgId, bob.principal.userId, true);
    const made = (await madeSource.read(t.ctx, bob.principal, windowOf(), none)).activity;
    expect(made.map((a) => [a.kind, a.made, a.title, a.href])).toEqual([['made', 'delivery', 'day-brief report', `/w/${area}/day-brief-run-1`]]);
    expect((await madeSource.read(t.ctx, ada.principal, windowOf(), none)).activity).toEqual([]);
  });

  test("a page a space job's run wrote, with no report, is made for the space's admins and for nobody else", async () => {
    const { t, ada, bob, wsId } = await seeded();
    const doc = await t.json('/api/v1/workspaces/shop-floor/documents', { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: 'title: Program briefing, Dec 16\nviews: []\n' }) });
    expect(doc.status).toBe(201);
    const docId = (await t.ctx.db.query<{ id: string }>("select id from documents where workspace_id = $1 and name = 'Program briefing, Dec 16'", [wsId]))[0]!.id;
    await t.ctx.db.query(`insert into job_installs (id, org_id, workspace_id, template, mode, trigger, installed_by, installed_at, position) values ('ins_pb', $1, $2, 'program-briefing', 'workspace', '{"on":"hand"}'::jsonb, $3, now(), 1)`, [ada.principal.orgId, wsId, ada.principal.userId]);
    await t.ctx.db.query("insert into job_fires (id, org_id, install_id, person, run, cause, at) values ('f-pb', $1, 'ins_pb', null, 'job-pb-1', '{}', now())", [ada.principal.orgId]);
    await t.ctx.db.query("insert into job_acts (id, org_id, run, install_id, template, person, kind, title, thing, workspace_id) values ('a-pb', $1, 'job-pb-1', 'ins_pb', 'program-briefing', $2, 'made', 'Program briefing, Dec 16', $3, $4)", [ada.principal.orgId, ada.principal.userId, `document:${docId}`, wsId]);
    const made = (await madeSource.read(t.ctx, ada.principal, windowOf(), none)).activity.filter((a) => a.made === 'delivery');
    expect(made.map((a) => [a.title, a.href, a.by])).toEqual([['Program briefing, Dec 16', expect.stringMatching(/^\/w\/shop-floor\//), 'program-briefing for Shop floor']]);
    expect((await madeSource.read(t.ctx, bob.principal, windowOf(), none)).activity.filter((a) => a.made === 'delivery')).toEqual([]);
  });

  test('a journal written turn after turn is one mark per stretch of writing, at its last version', () => {
    const v = (id: string, hm: string) => ({ id, at: new Date(`2026-12-11T${hm}:00Z`), day: '2026-12-11', slug: 'ada', agent: 'journal' });
    const got = journalMarks([v('a', '13:00'), v('b', '13:40'), v('c', '14:30'), v('d', '17:00')], '2026-12-11');
    expect(got.map((a) => [a.id, a.at, a.title, a.href])).toEqual([
      ['journal:c', '2026-12-11T14:30:00.000Z', 'Your journal, written 3 times', '/w/ada?tab=journal&day=2026-12-11'],
      ['journal:d', '2026-12-11T17:00:00.000Z', 'Your journal, written', '/w/ada?tab=journal&day=2026-12-11'],
    ]);
  });

  test("a job filling in an older page is its own mark, named for that page's day", () => {
    const v = (id: string, hm: string, day: string) => ({ id, at: new Date(`2026-12-11T${hm}:00Z`), day, slug: 'ada', agent: 'journal' });
    const got = journalMarks([v('a', '02:00', '2026-07-21'), v('b', '02:10', '2026-12-11'), v('c', '02:20', '2026-07-21')], '2026-12-11');
    expect(got.map((a) => [a.id, a.title, a.href])).toEqual([
      ['journal:b', 'Your journal, written', '/w/ada?tab=journal&day=2026-12-11'],
      ['journal:c', 'Your journal for Jul 21, written 2 times', '/w/ada?tab=journal&day=2026-07-21'],
    ]);
  });
});
