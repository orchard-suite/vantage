/** The day Today draws (VAN-5052), over HTTP: the hub's own rows first, then the whole day, with the days on either side. */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { move, put } from '../tracking/write.ts';
import { dayOf } from '../day.ts';
import { AWAY_MS, dayLook, seenBy, type DayModel } from './model.ts';
import type { ActivityKind } from './activity.ts';

const WORK = 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n';

/** The kinds the hub's own sources fill: they draw a lane whether or not any tool is connected. */
const HUB: ActivityKind[] = ['closed', 'asked', 'run', 'made'];

/** Ada's Shop work kind, with one item she closed today. */
const closed = world(async (t) => {
  const ada = await t.bearer('ada');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: WORK }) });
  await put(t.ctx, ada.principal, { kind: 'SW', title: 'Show the sale price', owner: 'me' }, 'p');
  await move(t.ctx, ada.principal, 'ADA-1', { to: 'done', note: 'Shipped.' }, 'm');
  return {};
});

describe('GET /api/v1/day', () => {
  test("answers the hub's own rows at once, then the whole day with the gap it cannot see", async () => {
    const t = await closed();
    const ada = await t.bearer('ada');
    const own = (await t.json('/api/v1/day?sources=own', { headers: ada.headers })).body as unknown as DayModel;
    expect([own.own, own.today, own.label, own.next, own.gaps]).toEqual([true, true, 'today', undefined, []]);
    expect(own.fold.counts.closed).toBe(1);
    // A source never read for the person draws no lane, so the page never takes one away.
    expect(own.sees).toEqual(HUB);
    const all = (await t.json('/api/v1/day', { headers: ada.headers })).body as unknown as DayModel;
    expect(all.own).toBe(false);
    expect(all.gaps.filter((g) => g.source === 'microsoft')).toEqual([{ source: 'microsoft', gap: 'off' }]);
    expect(all.sees).toEqual(HUB);
    const before = (await t.json(`/api/v1/day?day=${own.prev}&sources=own`, { headers: ada.headers })).body as unknown as DayModel;
    expect([before.day, before.label, before.next, before.fold.chapters, before.gaps, before.sees]).toEqual([own.prev, 'yesterday', dayOf(), [], [], HUB]);
    // Once a whole read found Microsoft 365 reaches the person, the first read of any day draws its lanes.
    await t.ctx.db.query("update users set day_reached = '{microsoft}' where id = $1", [ada.principal.userId]);
    const reached = (await t.json(`/api/v1/day?day=${own.prev}&sources=own`, { headers: ada.headers })).body as unknown as DayModel;
    expect(reached.sees).toEqual([...HUB, 'mail-in', 'mail-out', 'meeting', 'entry']);
    // A whole read that says it does not reach any more takes that back.
    await t.json(`/api/v1/day?day=${own.prev}`, { headers: ada.headers });
    expect(((await t.json(`/api/v1/day?day=${own.prev}&sources=own`, { headers: ada.headers })).body as unknown as DayModel).sees).toEqual(HUB);
    expect((await t.json('/api/v1/day?day=soon', { headers: ada.headers })).status).toBe(400);
    expect((await t.json('/api/v1/day/transcript', { headers: ada.headers })).status).toBe(400);
  });

  test('sees a live source when it answered, and when it was not asked or only failed, once it reached before', () => {
    const talkAndMail = ['mail-in', 'mail-out', 'meeting', 'entry'] as const;
    const all = ['items', 'asks', 'settled', 'runs', 'made', 'microsoft'];
    const hub = ['items', 'asks', 'settled', 'runs', 'made'];
    expect(seenBy([], all, [])).toEqual([...HUB, ...talkAndMail]);
    expect(seenBy([], hub, [])).toEqual(HUB);
    expect(seenBy([], hub, ['microsoft'])).toEqual([...HUB, ...talkAndMail]);
    expect(seenBy([{ source: 'microsoft', gap: 'failed' }], all, [])).toEqual(HUB);
    expect(seenBy([{ source: 'microsoft', gap: 'failed' }], all, ['microsoft'])).toEqual([...HUB, ...talkAndMail]);
    for (const gap of ['off', 'unreached', 'sign-in'] as const) expect(seenBy([{ source: 'microsoft', gap }], all, ['microsoft'])).toEqual(HUB);
    // Teams is its own source: tools that read mail but no chat draw no Teams marks, and never a call.
    expect(seenBy([{ source: 'teams', gap: 'unreached' }], [...all, 'teams'], ['microsoft'])).toEqual([...HUB, ...talkAndMail]);
    expect(seenBy([], [...all, 'teams'], ['microsoft'])).toEqual([...HUB, ...talkAndMail, 'said-in', 'said-out', 'call']);
  });

  test('Today says when the person was last away: none on a first look, the same through a stretch of looking, and the last look after an absence', async () => {
    const t = await closed();
    const ada = await t.bearer('ada');
    const t0 = Date.parse('2026-12-14T13:00:00Z');
    expect(await dayLook(t.ctx, ada.principal, t0)).toEqual({ since: null });
    expect(await dayLook(t.ctx, ada.principal, t0 + 60_000)).toEqual({ since: null });
    const back = t0 + 60_000 + AWAY_MS + 1;
    expect(await dayLook(t.ctx, ada.principal, back)).toEqual({ since: new Date(t0 + 60_000).toISOString() });
    expect(await dayLook(t.ctx, ada.principal, back + 60_000)).toEqual({ since: new Date(t0 + 60_000).toISOString() });
    expect((await t.json('/api/v1/day/look', { method: 'POST', headers: ada.headers })).status).toBe(200);
  });
});
