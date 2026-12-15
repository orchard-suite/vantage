/** A routine that stamps a plan (VAN-0007): recurring work is a routine whose act is Start one like this, with no idea of a recurring item. */
import { describe, expect, test } from 'bun:test';
import { world, type TestApp } from '../testing.ts';
import { HttpError } from '../http.ts';
import { replaceScopes, setWorkspaceScope } from '../scopes/repo.ts';
import { createAgent } from '../auth/agents.ts';
import { dayOf } from '../day.ts';
import { put } from './write.ts';
import { grantStanding } from './standing-write.ts';
import { actOnRoutine, makeRoutine } from './routine-write.ts';
import { fireRoutines, fireScheduled } from './routine-fire.ts';
import { rebuildRoutine } from './routine.ts';
import { readThing } from '../text/things.ts';
import { parseAddress } from '../text/address.ts';
import { write } from '../text/change.ts';

const KINDS = [
  'title: Closes\nkind: { prefix: CLOSE, name: Month closes, base: roadmap-item, parts: [STEP] }\nviews: []\n',
  'title: Close steps\nkind: { prefix: STEP, name: Close steps, base: work-item }\nviews: []\n',
];
const scope = (id: string, parent?: string, steward?: string) => ({ id, name: id, kind: 'team', ...(parent ? { parent } : {}), ...(steward ? { steward } : {}), facets: [], profile: {}, topics: {} });
const nextYear = `${new Date().getUTCFullYear() + 1}-06-30`;
const refusal = (run: Promise<unknown>): Promise<HttpError> => run.then(() => { throw new Error('not refused'); }, (e: unknown) => e as HttpError);
const inDays = (n: number): string => new Date(Date.parse(dayOf()) + n * 86_400_000).toISOString().slice(0, 10);

/** A month close that ran: an outcome with two dated steps, and an agent under a delegation over the space. */
const close = (policy: string[]) => async (t: TestApp) => {
  const ada = await t.bearer('ada');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string; kind: string }[]).find((w) => w.kind === 'personal')!;
  for (const yaml of KINDS) expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  const wsId = (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [ws.slug]))[0]!.id;
  await replaceScopes(t.ctx.db, ada.principal.orgId, 'hub', [scope('finance', undefined, 'ada@example.com')]);
  await setWorkspaceScope(t.ctx.db, ada.principal.orgId, wsId, 'finance');
  const p = ada.principal;
  await put(t.ctx, p, { kind: 'CLOSE', title: 'Close November', owner: 'me', labels: { start: '2026-12-01', end: '2026-12-05' } }, 'c1');
  await put(t.ctx, p, { kind: 'STEP', title: 'Reconcile the bank', owner: 'me', parent: 'ADA-1', labels: { due: '2026-12-02' } }, 's1');
  await put(t.ctx, p, { kind: 'STEP', title: 'Send the statements', owner: 'me', parent: 'ADA-1', labels: { due: '2026-12-05' } }, 's2');
  const agent = await createAgent(t.ctx.db, { orgId: p.orgId, userId: p.userId, name: 'closer', client: 'closer', host: 'box-1' });
  const s = await grantStanding(t.ctx, p, { agent: agent.id, scope: 'finance', policy: policy as never, ends: nextYear });
  return { p, delegation: s.number };
};
const closes = { full: world(close(['file', 'split', 'link', 'dates', 'status'])), narrow: world(close(['file', 'link', 'status'])) };

async function seeded(policy: keyof typeof closes = 'full') {
  const t = await closes[policy]();
  const { p, delegation } = t.made;
  const fires = () => t.ctx.db.query<{ run: string; items: string[]; held: string | null }>('select run, items, held from routine_fires order by at, id');
  const runtime = () => t.ctx.db.query("select 1 from event_outbox where type = 'vantage.routine.fired'");
  return { t, p, delegation, fires, runtime };
}

describe('a delegation job that stamps a plan', () => {
  test('on its schedule it stamps a copy dated from its anchor rule, as its agent, which names the delegation job; no agent runs', async () => {
    const { t, p, delegation, fires, runtime } = await seeded();
    const r = await makeRoutine(t.ctx, p, { delegation, name: 'Monthly close', on: 'schedule', cron: '0 6 1 * *', stamp: 'ADA-1', days: 2 });
    expect(r.stamp).toEqual({ item: 'ADA-1', anchor: 'start', days: 2 });
    const [fired] = await fireScheduled(t.ctx, r.id, '2026-12-01T06:00');
    expect(fired!.items).toEqual(['ADA-4']);
    const rows = await t.ctx.db.query<{ key: string; labels: Record<string, string>; agent_id: string | null; run: string | null }>(
      "select i.key, i.labels, e.agent_id, e.run from items i join item_events e on e.item_id = i.id and e.type = 'created' where i.key in ('ADA-4', 'ADA-5', 'ADA-6') order by i.key",
    );
    expect(rows.map((x) => [x.key, x.labels['start'] ?? x.labels['due']])).toEqual([['ADA-4', inDays(2)], ['ADA-5', inDays(3)], ['ADA-6', inDays(6)]]);
    expect(rows.every((x) => x.agent_id !== null && x.run === fired!.run)).toBe(true);
    const notes = await t.ctx.db.query<{ text: string }>("select e.data->>'text' as text from item_events e join items i on i.id = e.item_id where i.key = 'ADA-4' and e.type = 'noted'");
    expect(notes.map((n) => n.text)).toEqual(['routines/1 (Monthly close) stamped this plan from ADA-1.']);
    expect((await fires()).map((f) => f.held)).toEqual([null]);
    expect(await runtime()).toEqual([]);
    // Paused, it stamps nothing.
    await actOnRoutine(t.ctx, p, 1, { pause: true });
    expect(await fireScheduled(t.ctx, r.id, '2027-01-01T06:00')).toEqual([]);
    expect((await t.ctx.db.query("select 1 from items where kind_id = (select id from item_kinds where id = (select kind_id from key_codes where code = 'CLOSE'))")).length).toBe(2);
  });

  test('on an event, with the end as its anchor; as text it reads and writes the same; refuses a plan with no parts and a hand-off trigger', async () => {
    const { t, p, delegation, fires } = await seeded();
    expect((await refusal(makeRoutine(t.ctx, p, { delegation, name: 'x', on: 'schedule', cron: '0 6 1 * *', stamp: 'ADA-2' }))).message).toContain('ADA-2 has no parts');
    expect((await refusal(makeRoutine(t.ctx, p, { delegation, name: 'x', on: 'delegated', stamp: 'ADA-1' }))).message).toContain('a stamp runs no agent');
    expect((await refusal(makeRoutine(t.ctx, p, { delegation, name: 'x', on: 'schedule', cron: '0 6 1 * *', anchor: 'end' }))).message).toContain('name the plan to stamp');
    const [made] = await write(t.ctx, p, [{ address: 'routines', text: `---\ndelegation: ${delegation}\nname: Close when it is called\non: event\nevents: [created]\nquery: "kind: STEP"\nstamp: ADA-1\nanchor: end\ndays: 10\n---\nA new step asks for a close.` }], undefined, { surface: 'mcp' });
    expect(made).toMatchObject({ address: 'routines/1', status: 'created' });
    const text = (await readThing(t.ctx, p, parseAddress('routines/1'))).text;
    expect(text).toContain('stamp: ADA-1\nanchor: end\ndays: 10');
    expect((await write(t.ctx, p, [{ address: 'routines/1', text }], undefined, { surface: 'mcp' }))[0]!.status).toBe('unchanged');
    await put(t.ctx, p, { kind: 'STEP', title: 'Count the till', owner: 'me' }, 'ask');
    const { fired } = await fireRoutines(t.ctx, p.orgId);
    expect(fired.map((f) => f.items)).toEqual([['ADA-5']]);
    expect((await t.ctx.db.query<{ end: string }>("select labels->>'end' as end from items where key = 'ADA-5'"))[0]!.end).toBe(inDays(10));
    // Its own stamp made new steps, but an event its agent made never fires it again.
    expect((await fireRoutines(t.ctx, p.orgId)).fired).toEqual([]);
    expect((await fires()).length).toBe(1);
    // Written without its stamp line, it stamps nothing, and its row is what its events fold to.
    await write(t.ctx, p, [{ address: 'routines/1', text: text.replace('stamp: ADA-1\nanchor: end\ndays: 10\n', '') }], undefined, { surface: 'mcp' });
    const r = (await t.ctx.db.query<{ id: string }>('select id from routines'))[0]!;
    const { folded, stored } = await rebuildRoutine(t.ctx.db, r.id);
    expect([stored!.stamp, folded]).toEqual([null, stored!]);
  });

  test("a stamp its delegation does not allow is held back, and the fire keeps why", async () => {
    const { t, p, delegation, fires } = await seeded('narrow');
    const r = await makeRoutine(t.ctx, p, { delegation, name: 'Monthly close', on: 'schedule', cron: '0 6 1 * *', stamp: 'ADA-1' });
    const [fired] = await fireScheduled(t.ctx, r.id, '2026-12-01T06:00');
    expect([fired!.items, fired!.held]).toEqual([[], expect.stringContaining('the stamp of ADA-1 was refused')]);
    expect((await fires())[0]!.held).toContain('split an item into parts');
    expect((await t.ctx.db.query("select 1 from items where key = 'ADA-4'")).length).toBe(0);
  });
});
