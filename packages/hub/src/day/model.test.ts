/** The day Today draws (VAN-5052), over HTTP: the hub's own rows first, then the whole day, with the days on either side. */
import { afterEach, describe, expect, test } from 'bun:test';
import { testApp } from '../testing.ts';
import { move, put } from '../tracking/write.ts';
import { dayOf } from '../day.ts';
import { forgetDays } from './read.ts';
import { seenBy, type DayModel } from './model.ts';

const WORK = 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n';

afterEach(forgetDays);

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
    // Before the tools answer, the day sees every kind, so the page does not grow when they do.
    expect(own.sees).toEqual(['closed', 'mail-in', 'mail-out', 'meeting', 'call']);
    const all = (await t.json('/api/v1/day', { headers: ada.headers })).body as unknown as DayModel;
    expect(all.own).toBe(false);
    expect(all.gaps).toEqual([{ source: 'microsoft', gap: 'off' }]);
    expect(all.sees).toEqual(['closed']);
    const before = (await t.json(`/api/v1/day?day=${own.prev}&sources=own`, { headers: ada.headers })).body as unknown as DayModel;
    expect([before.day, before.label, before.next, before.fold.chapters]).toEqual([own.prev, 'yesterday', dayOf(), []]);
    expect((await t.json('/api/v1/day?day=soon', { headers: ada.headers })).status).toBe(400);
    expect((await t.json('/api/v1/day/transcript', { headers: ada.headers })).status).toBe(400);
    await t.ctx.db.close();
  });

  test('sees the kinds of each source connected, and a source whose read only failed', () => {
    const talkAndMail = ['mail-in', 'mail-out', 'meeting', 'call'] as const;
    expect(seenBy([])).toEqual(['closed', ...talkAndMail]);
    expect(seenBy([{ source: 'microsoft', gap: 'failed' }])).toEqual(['closed', ...talkAndMail]);
    for (const gap of ['off', 'unreached', 'sign-in'] as const) expect(seenBy([{ source: 'microsoft', gap }])).toEqual(['closed']);
  });
});
