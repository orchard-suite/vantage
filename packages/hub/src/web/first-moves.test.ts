/** The spaces named under another space (VAN-5059 point 12): their goals, asks, and first moves read together, each as it reads alone. */
import { expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { dayOf } from '../day.ts';
import { requireWorkspaceById } from '../authz.ts';
import { kindsIn } from '../tracking/kinds.ts';
import { listRegistries } from '../decisions/read.ts';
import { goalsView, goalsViewsOf, goalsWorkspace } from '../tracking/goals-view.ts';
import { roomAsksOf } from './room.ts';
import { firstMoves, roomGoalsOf, type FirstMoveOf } from './space-moves-read.ts';

const TODAY = dayOf();
const YEAR = Number(TODAY.slice(0, 4));
const work = (prefix: string, name: string) =>
  `title: ${name}\nkind: { prefix: ${prefix}, name: ${name}, lifecycle: life }\nviews:\n  - id: life\n    kind: lifecycle\n    title: How it moves\n    states:\n      - { id: open, text: Open, class: not-started }\n      - { id: placed, text: Placed, class: in-progress }\n      - { id: closed, text: Closed, class: done }\n    moves:\n      - { from: open, to: placed, label: place, who: [owner] }\n      - { from: placed, to: closed, label: close, who: [owner] }\n`;

/** Beacon with work under way and this year's goal; Harbor with work under way and only next year's goal. */
const two = world(async (t) => {
  const ada = (await t.bearer('ada')).headers;
  const send = async (method: string, path: string, body: unknown): Promise<void> => {
    await t.json(`/api/v1${path}`, { method, headers: { 'idempotency-key': crypto.randomUUID(), ...ada }, body: JSON.stringify(body) });
  };
  for (const name of ['Beacon', 'Harbor']) await send('POST', '/workspaces', { name });
  await send('POST', '/workspaces/beacon/documents', { yaml: work('BCN', 'Beacon work') });
  await send('POST', '/workspaces/harbor/documents', { yaml: work('HBR', 'Harbor work') });
  await send('POST', '/workspaces/beacon/documents', { yaml: 'title: Beacon goals\nkind: { prefix: BGL, name: Beacon goals, base: goal }\nviews: []\n' });
  await send('POST', '/workspaces/harbor/documents', { yaml: 'title: Harbor goals\nkind: { prefix: HGL, name: Harbor goals, base: goal }\nviews: []\n' });
  for (const kind of ['BCN', 'BCN', 'HBR']) await send('PUT', '/items', { kind, title: `Work in ${kind}`, owner: 'me' });
  for (const key of ['BCN-1', 'HBR-1']) await send('POST', `/items/${key}/move`, { to: 'placed' });
  await send('PUT', '/items', { kind: 'BGL', title: 'Ship faster', labels: { year: YEAR, weight: 100 } });
  await send('PUT', '/items', { kind: 'HGL', title: 'Open the harbor', labels: { year: YEAR + 1, weight: 100 } });
  return {};
});

const spaces = async (t: Awaited<ReturnType<typeof two>>) => {
  const p = (await t.bearer('ada')).principal;
  const [beacon, harbor] = await Promise.all(['beacon', 'harbor'].map((slug) => goalsWorkspace(t.ctx, p, slug)));
  return { p, beacon: beacon!, harbor: harbor! };
};

test("several spaces' goals read together are each space's own, as one reads them, and a space with none this year shows next year's", async () => {
  const t = await two();
  const { p, beacon, harbor } = await spaces(t);
  const both = await goalsViewsOf(t.ctx, p, [beacon, harbor], YEAR);
  expect(both.get(beacon.id)).toEqual(await goalsView(t.ctx, p, 'beacon', YEAR));
  expect(both.get(harbor.id)).toEqual(await goalsView(t.ctx, p, 'harbor', YEAR));
  expect(both.get(beacon.id)!.goals).toHaveLength(1);
  const shown = await roomGoalsOf(t.ctx, p, [beacon, harbor], TODAY);
  expect([shown.get(beacon.id)!.shown.year, shown.get(harbor.id)!.shown.year, shown.get(harbor.id)!.next?.total]).toEqual([YEAR, YEAR + 1, 1]);
  expect(shown.get(harbor.id)).toEqual((await roomGoalsOf(t.ctx, p, [harbor], TODAY)).get(harbor.id));
});

test("several spaces' asks and first moves read together are each space's own, as one reads them", async () => {
  const t = await two();
  const { p, beacon, harbor } = await spaces(t);
  const of = await Promise.all(
    [beacon, harbor].map(async (g): Promise<FirstMoveOf> => {
      const ws = await requireWorkspaceById(t.ctx.db, p, g.id, 'viewer');
      const [kinds, registries] = await Promise.all([kindsIn(t.ctx.db, p.orgId, [ws.id]), listRegistries(t.ctx, p, ws.slug)]);
      return { ws, b: { kinds, registries, mirrored: false }, lined: false };
    }),
  );
  const asks = (s: FirstMoveOf) => ({ kinds: s.b.kinds, registries: s.b.registries });
  expect(await roomAsksOf(t.ctx, p, of.map(asks))).toEqual([...(await roomAsksOf(t.ctx, p, [asks(of[0]!)])), ...(await roomAsksOf(t.ctx, p, [asks(of[1]!)]))]);
  const together = await firstMoves(t.ctx, p, of);
  expect(together).toEqual([...(await firstMoves(t.ctx, p, [of[0]!])), ...(await firstMoves(t.ctx, p, [of[1]!]))]);
  // Late in the year only Beacon is asked for next year's goals: Harbor holds them already.
  const late = Date.UTC(YEAR + 1, 0, 1) - Date.parse(`${TODAY}T00:00:00Z`) <= 32 * 86_400_000;
  if (late) expect(together.map((m) => m?.title)).toEqual([`It has no goals for ${YEAR + 1}`, undefined]);
});
