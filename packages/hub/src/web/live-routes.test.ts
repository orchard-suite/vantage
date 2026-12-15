/** A presence beat: the hub names who sent it, a guest sees no more than their link allows, and a beat without access, too big, or one of a flood is refused. */
import { describe, expect, test } from 'bun:test';
import { world, SAMPLE_YAML } from '../testing.ts';
import { createWorker } from '../worker/loop.ts';
import { BeatSchema, forReader, stamp } from '../presence.ts';
import { BEAT_LIMIT } from './live-routes.ts';

const SEAT = { view: 'context', step: { path: 0, step: 1 }, groups: { open: ['shop-api'], shut: [] }, cam: { x: 10, y: 20, w: 800, h: 600 } };

/** Ada's sample diagram, and a guest link limited to its context view. */
const shop = world(async (t) => {
  const ada = (await t.bearer('ada')).headers;
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada })).body['workspaces'] as { slug: string }[])[0]!;
  await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada, body: JSON.stringify({ yaml: SAMPLE_YAML }) });
  await createWorker(t.ctx).drain();
  const link = await t.json(`/api/v1/workspaces/${ws.slug}/documents/sample/guest-links`, { method: 'POST', headers: ada, body: JSON.stringify({ expiresInHours: 24, view: 'context' }) });
  return { ada, file: `${ws.slug}/sample`, guest: new URL(link.body['url'] as string).pathname.slice(3) };
});

describe('presence', () => {
  test("a beat carries the hub's name for its sender, never one the browser claims, and a guest on a link limited to one view sees no seat on another", () => {
    const beat = BeatSchema.parse({ session: 'sess-ada-1', name: 'Spoofed', ...SEAT });
    const wire = JSON.stringify(stamp(beat, { userId: 'u1', name: 'Ada', named: true, guest: false }));
    expect(JSON.parse(forReader(wire, { userId: 'u2', guest: false })!)).toMatchObject({ name: 'Ada', ...SEAT });
    const guest = JSON.parse(forReader(wire, { userId: null, guest: true, onlyView: 'elsewhere' })!) as Record<string, unknown>;
    expect([guest['name'], guest['view'], guest['cam'], guest['groups'], guest['step']]).toEqual(['Ada', undefined, undefined, undefined, undefined]);
    expect(JSON.parse(forReader(wire, { userId: null, guest: true, onlyView: 'context' })!)).toMatchObject({ view: 'context', cam: SEAT.cam });
  });

  test('a beat is refused to a reader without access, with a bad body, an oversized seat, or in a flood; a guest link may post', async () => {
    const t = await shop();
    const { ada, file, guest } = t.made;
    const post = async (body: unknown, headers: Record<string, string> = ada, at = file) => (await t.app.request(`/api/presence?file=${at}`, { method: 'POST', headers, body: JSON.stringify(body) })).status;
    expect(await post({ session: 'sess-anon-1' }, {})).toBe(401);
    expect(await post({ session: 'x' })).toBe(400);
    expect(await post({ session: 'sess-big-1', groups: { open: Array.from({ length: 200 }, (_, i) => `group-${i}-${'x'.repeat(40)}`), shut: [] } })).toBe(413);
    expect(await post({ session: 'sess-guest-1', event: 'follow', following: 'sess-ada-1' }, {}, `g/${guest}`)).toBe(204);
    let last = 0;
    for (let i = 0; i < BEAT_LIMIT.requests + 2 && last !== 429; i++) last = await post({ session: 'sess-flood-1' });
    expect(last).toBe(429);
  });
});
