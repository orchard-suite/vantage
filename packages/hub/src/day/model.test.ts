/** The day Today draws (VAN-5052), over HTTP: the hub's own rows first, then the whole day, with the days on either side. */
import { afterEach, describe, expect, test } from 'bun:test';
import { testApp } from '../testing.ts';
import { move, put } from '../tracking/write.ts';
import { dayOf } from '../day.ts';
import { forgetDays } from './read.ts';
import { seenBy, type DayModel } from './model.ts';
import type { ActivityKind } from './activity.ts';

const WORK = 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n';

afterEach(forgetDays);

/** The kinds the hub's own sources fill: they draw a lane whether or not any tool is connected. */
const HUB: ActivityKind[] = ['closed', 'asked', 'run'];

describe('GET /api/v1/day', () => {
  test("answers the hub's own rows at once, then the whole day with the gap it cannot see", async () => {
    const t = await testApp();
    const ada = await t.bearer('ada');
    const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
    await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: WORK }) });
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Show the sale price', owner: 'me' }, 'p');
    await move(t.ctx, ada.principal, 'ADA-1', { to: 'done', note: 'Shipped.' }, 'm');
    const own = (await t.json('/api/v1/day?sources=own', { headers: ada.headers })).body as unknown as DayModel;
    expect([own.own, own.today, own.label, own.next, own.gaps]).toEqual([true, true, 'today', undefined, []]);
    expect(own.fold.counts.closed).toBe(1);
    // A source never read for the person draws no lane, so the page never takes one away.
    expect(own.sees).toEqual(HUB);
    const all = (await t.json('/api/v1/day', { headers: ada.headers })).body as unknown as DayModel;
    expect(all.own).toBe(false);
    expect(all.gaps).toEqual([{ source: 'microsoft', gap: 'off' }]);
    expect(all.sees).toEqual(HUB);
    const before = (await t.json(`/api/v1/day?day=${own.prev}&sources=own`, { headers: ada.headers })).body as unknown as DayModel;
    expect([before.day, before.label, before.next, before.fold.chapters, before.gaps, before.sees]).toEqual([own.prev, 'yesterday', dayOf(), [], [], HUB]);
    // Once a whole read found Microsoft 365 reaches the person, the first read of any day draws its lanes.
    await t.ctx.db.query("update users set day_reached = '{microsoft}' where id = $1", [ada.principal.userId]);
    const reached = (await t.json(`/api/v1/day?day=${own.prev}&sources=own`, { headers: ada.headers })).body as unknown as DayModel;
    expect(reached.sees).toEqual([...HUB, 'mail-in', 'mail-out', 'meeting', 'call']);
    // A whole read that says it does not reach any more takes that back.
    await t.json(`/api/v1/day?day=${own.prev}`, { headers: ada.headers });
    expect(((await t.json(`/api/v1/day?day=${own.prev}&sources=own`, { headers: ada.headers })).body as unknown as DayModel).sees).toEqual(HUB);
    expect((await t.json('/api/v1/day?day=soon', { headers: ada.headers })).status).toBe(400);
    expect((await t.json('/api/v1/day/transcript', { headers: ada.headers })).status).toBe(400);
    await t.ctx.db.close();
  });

  test('sees a live source when it answered, and when it was not asked or only failed, once it reached before', () => {
    const talkAndMail = ['mail-in', 'mail-out', 'meeting', 'call'] as const;
    const all = ['items', 'asks', 'runs', 'microsoft'];
    expect(seenBy([], all, [])).toEqual([...HUB, ...talkAndMail]);
    expect(seenBy([], ['items', 'asks', 'runs'], [])).toEqual(HUB);
    expect(seenBy([], ['items', 'asks', 'runs'], ['microsoft'])).toEqual([...HUB, ...talkAndMail]);
    expect(seenBy([{ source: 'microsoft', gap: 'failed' }], all, [])).toEqual(HUB);
    expect(seenBy([{ source: 'microsoft', gap: 'failed' }], all, ['microsoft'])).toEqual([...HUB, ...talkAndMail]);
    for (const gap of ['off', 'unreached', 'sign-in'] as const) expect(seenBy([{ source: 'microsoft', gap }], all, ['microsoft'])).toEqual(HUB);
  });
});
