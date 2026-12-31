/** What the hub's pulse tells everyone (VAN-5067 point 4): totals, and never a name to a reader who may not open the thing. */
import { expect, test } from 'bun:test';
import { settleModels, world } from '../testing.ts';
import type { Principal } from '../auth/principal.ts';
import { HubPulse } from './hub-pulse.ts';
import { FEW_PEOPLE, type HubPulseNow, type PulseCard } from './model.ts';

const shop = world(async (t) => {
  const ada = await t.bearer('ada');
  const sam = await t.bearer('sam');
  const write = async (method: string, path: string, body: unknown): Promise<void> => {
    const r = await t.json(`/api/v1${path}`, { method, headers: { 'idempotency-key': crypto.randomUUID(), ...ada.headers }, body: JSON.stringify(body) });
    if (r.status >= 300) throw new Error(`${path}: ${JSON.stringify(r.body)}`);
  };
  await write('POST', '/workspaces', { name: 'Hidden lab' });
  await write('POST', '/workspaces/hidden-lab/documents', { name: 'Lab work', yaml: 'title: Lab work\nkind: { prefix: LAB, name: Lab work, base: work-item }\nviews: []\n' });
  await write('PUT', '/items', { kind: 'LAB', title: 'A price tag reads itself aloud' });
  await write('POST', '/items/LAB-1/hold', { person: 'me' });
  await write('POST', '/items/LAB-1/move', { to: 'doing' });
  await write('POST', '/items/LAB-1/move', { to: 'done' });
  await write('POST', '/workspaces/hidden-lab/registries', { prefix: 'LABD', name: 'Lab decisions' });
  await write('POST', '/registries/LABD/decisions', { title: 'Every tag speaks twice', status: 'accepted', category: 3, decidedOn: '2026-11-20', context: 'Why.', decision: 'It does.', consequences: 'What follows.' });
  await settleModels(t.ctx);
  return { ada: ada.headers, sam: sam.headers, as: ada.principal };
});

test("the card names a thing, its key, or its space to a reader who may not open it", async () => {
  const t = await shop();
  const read = async (headers: Record<string, string>): Promise<PulseCard> => (await t.json('/api/v1/pulse', { headers })).body as unknown as PulseCard;
  const own = await read(t.made.ada);
  expect(own.just.map((l) => [l.what, l.thing?.key]).sort()).toEqual([['decided', 'LABD-3001'], ['shipped', 'LAB-1']]);
  const other = await read(t.made.sam);
  // The same totals for both, and the same moments, with nothing that says what or where.
  expect(other).toEqual({ ...own, just: own.just.map(({ thing: _, ...l }) => l) });
  expect(other.done).toMatchObject({ shipped: 1, decided: 1 });
  expect(JSON.stringify(other)).not.toMatch(/LAB|hidden-lab|Hidden lab|aloud|speaks/);
});

test('a few people are never counted out loud, one person counts once, and a look as someone or a token counts as nobody', async () => {
  const t = await shop();
  const as = (n: number, over: Partial<Principal> = {}): Principal => ({ ...t.made.as, via: 'session', userId: `usr_${n}`, ...over });
  const pulse = new HubPulse(t.ctx);
  const said: HubPulseNow[] = [];
  const leave: (() => void)[] = [];
  const join = async (p: Principal): Promise<void> => void leave.push(await pulse.join(p, (s) => said.push(s)));
  const next = async (): Promise<HubPulseNow> => {
    // The beat that counts is one in several seconds: the last one is made old, so this beat counts.
    await t.ctx.db.query("update hub_pulse_told set at = now() - interval '1 minute'");
    const heard = said.length;
    await pulse.beatAll();
    while (said.length === heard) await Bun.sleep(5);
    return said.at(-1)!;
  };
  // The first page's own count is told on its own time: heard here, it is never taken for a later one.
  await join(as(1));
  while (!said.length) await Bun.sleep(5);
  for (let n = 2; n < FEW_PEOPLE; n++) await join(as(n));
  await join(as(1));
  await join(as(90, { viewAs: { by: 'usr_1' } }));
  await join(as(91, { token: { id: 'tok_1', kind: 'personal', scope: {} } }));
  expect((await next()).people).toBeUndefined();
  await join(as(FEW_PEOPLE));
  expect((await next()).people).toBe(FEW_PEOPLE);
  for (const go of leave) go();
});
