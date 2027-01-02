/** Plans that start by themselves (VAN-3211): work put off to a day is checked that morning, and only what still holds starts. */
import { describe, expect, test } from 'bun:test';
import { createAgent } from '../auth/agents.ts';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { dayName, dayOf, dayStartOf } from '../day.ts';
import { readDesk } from '../desk/read.ts';
import { stageOf } from '../desk/stage.ts';
import { planMornings } from '../sprout/plan-morning.ts';
import { world } from '../testing.ts';
import { toldOf } from '../web/desk-routes.ts';
import { personNotifications } from '../notify/notify.ts';
import { findItem } from './access.ts';
import { goPass } from './go-check.ts';
import { START_UNCHECKED } from './hub-questions.ts';
import { link } from './link-write.ts';
import { beat } from './liveness.ts';
import { dayOffer, nextWorkday, putOff } from './plan-day.ts';
import { listsFor } from './projects.ts';
import { answerQuestion } from './questions.ts';
import { move, put } from './write.ts';

const SEAT = { machine: 'laptop-1', app: 't3', thread: 'thread-1', session: 'session-1', dir: '/work/shop' };
/** Work builders take, in a list of its own. */
const BUILT = 'title: Built work\nkind: { prefix: BW, name: Built work, base: agentic-work, parts: [BW] }\nviews: []\n';
const STUCK = 'The prices can still be wrong, and this work stays blocked';

/** The key of the plan an item is in. */
const planOf = async (ctx: AppContext, p: Principal, key: string): Promise<string> => (await ctx.db.query<{ key: string }>('select key from items where id = $1', [(await findItem(ctx, p, key)).item.plan!.id]))[0]!.key;

/** A person whose builders open on their laptop, with two items put off to one day and one more that is not. */
const desk = world(
  async (t) => {
    const ada = await t.bearer('ada');
    const p = ada.principal;
    const own = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { id: string; slug: string; kind: string }[]).find((w) => w.kind === 'personal')!;
    await listsFor(t.ctx, own.id);
    const agent = await createAgent(t.ctx.db, { orgId: p.orgId, userId: p.userId, name: 'vantage', client: 'vantage', host: SEAT.machine });
    const session: Principal = { ...p, agent: { id: agent.id, label: 'vantage on laptop-1' }, surface: 'mcp', run: 'run-a' };
    await beat(t.ctx, session, undefined, SEAT);
    const as = { ...ada.headers, origin: new URL(t.ctx.config.PUBLIC_URL).origin };
    const text = (await t.json('/api/v1/text/read?address=sprout', { headers: as })).body['text'] as string;
    await t.json('/api/v1/text/write', { method: 'POST', headers: as, body: JSON.stringify({ writes: [{ address: 'sprout', text: text.replace('own_machines: false', 'own_machines: true') }] }) });
    await t.json(`/api/v1/hosts/${SEAT.machine}`, { method: 'PUT', headers: as });
    await t.json(`/api/v1/workspaces/${own.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: BUILT }) });
    const task = async (title: string, key: string) => (await put(t.ctx, p, { kind: 'BW', title, owner: 'me', labels: { type: 'story' } }, key)).key;
    const [one, two, three] = [await task('Cache the prices', 'g1'), await task('Show the prices', 'g2'), await task('Price the shipping', 'g3')];
    const day = nextWorkday();
    await putOff(t.ctx, p, one, { on: day }, 'd1', { stuck: STUCK });
    await putOff(t.ctx, p, two, { on: day }, 'd2');
    return { p, own, session, one, two, three, day, plan: await planOf(t.ctx, p, one) };
  },
  { env: { AI_API_KEY: 'sk-test', AI_BASE_URL: 'https://models.example.com/v1', AI_MODEL: 'claude-model' } },
);

/** The desk on the day itself: its plan starts today, and `morning` is the hub's pass at noon. */
async function onTheDay() {
  const t = await desk();
  const { p, plan, one, two } = t.made;
  await put(t.ctx, p, { item: plan, labels: { start: dayOf() } }, 'today');
  const noon = new Date(dayStartOf(dayOf()).getTime() + 12 * 3_600_000);
  const item = async (key: string) => (await findItem(t.ctx, p, key)).item;
  return {
    t,
    ...t.made,
    item,
    morning: () => planMornings(t.ctx, p.orgId, noon),
    /** The items of the plan an agent was opened on. */
    opened: async () => {
      await goPass(t.ctx, p.orgId);
      return (await t.ctx.db.query<{ key: string }>("select i.key from sprout_conversations c join items i on i.id = c.item_id where i.key = any($1::text[]) and c.works is distinct from 'refresh' order by i.key", [[one, two]])).map((r) => r.key);
    },
  };
}

describe('a plan that starts by itself', () => {
  test('work put off to a day goes in one plan named for it, and a day offers the plan this work unblocks before that one', async () => {
    const t = await desk();
    const { p, one, two, three, day, plan, own } = t.made;
    const at = await findItem(t.ctx, p, plan);
    expect([at.item.title, await planOf(t.ctx, p, two)]).toEqual([dayName(day), plan]);
    expect((await dayOffer(t.ctx, p, await findItem(t.ctx, p, three), day, false)).pick).toBe('day');
    const sprint = (await put(t.ctx, p, { kind: `${own.slug}/plans`, title: 'Checkout sprint', labels: { start: day } }, 's1')).key;
    const waits = (await put(t.ctx, p, { kind: 'BW', title: 'Ship the basket', owner: 'me', labels: { type: 'story' }, plan: sprint }, 's2')).key;
    await link(t.ctx, p, waits, { rel: 'waits-on', target: three }, 's4');
    expect((await dayOffer(t.ctx, p, await findItem(t.ctx, p, three), day, false)).pick).toBe(sprint);
    // Its own plan for the day moves with one press; work another plan holds says when it starts.
    await expect(putOff(t.ctx, p, waits, { on: day }, 's3')).rejects.toThrow(sprint);
    expect((await findItem(t.ctx, p, one)).item.auto).toMatchObject({ from: { stuck: STUCK } });
  });

  test('checked that morning with nothing to change, it starts, and its person hears it did; one with only dates on it stays', async () => {
    const w = await onTheDay();
    const dated = (await put(w.t.ctx, w.p, { kind: `${w.own.slug}/plans`, title: 'Checkout sprint', labels: { start: dayOf() } }, 'c1')).key;
    await put(w.t.ctx, w.p, { item: w.three, plan: dated }, 'c2');
    await put(w.t.ctx, w.p, { item: w.plan, labels: { checked: dayOf() } }, 'c3');
    await w.morning();
    expect([(await w.item(w.plan)).class, (await w.item(dated)).class, await w.opened()]).toEqual(['in-progress', 'not-started', [w.one, w.two].sort()]);
    const told = toldOf(await personNotifications(w.t.ctx, w.p.userId), Date.now()).find((n) => n.plan);
    expect([told?.outcome, told?.line, told?.plan]).toEqual([`${dayName(dayOf())} has started`, 'Both items were checked and still hold.', `/w/${w.own.slug}/work/${w.plan}`]);
  });

  test('with changes to approve, only the work they touch waits, and it starts on either answer', async () => {
    const w = await onTheDay();
    const alone: Principal = { ...w.session, run: 'job-1', background: { kind: 'delegation', ref: '1' } };
    const filed = await put(w.t.ctx, alone, { kind: `${w.own.slug}/proposals`, title: 'Read the day again', owner: 'me', body: `Read it.\n\n\`\`\`proposal\nreason: One is done.\nrefresh: { plan: ${w.plan}, read: [${w.one}, ${w.two}] }\nchanges:\n  - { id: d, do: drop, item: ${w.one}, note: A release on Saturday did it }\n\`\`\`\n` }, 'f1');
    await w.morning();
    expect([(await w.item(w.plan)).class, await w.opened()]).toEqual(['in-progress', [w.two]]);
    const { desk: d, mine } = await readDesk(w.t.ctx, w.p, (s) => s);
    const row = d.rows.find((r) => r.key === filed.key)!;
    const s = await stageOf(w.t.ctx, w.p, row, mine, []);
    if (s.form !== 'proposal') throw new Error(`the card is a ${s.form}`);
    expect([s.ask, s.starts]).toEqual([
      '1 change to approve before the rest starts',
      { ask: '1 change to approve before the rest starts', says: '1 of 2 items still holds and has started. This one changed since you picked the day.', rows: [{ ids: ['d'], line: 'Close "Cache the prices"', why: 'A release on Saturday did it.' }], until: `${STUCK}.` },
    ]);
    await move(w.t.ctx, w.p, filed.key, s.acts[1]!.body as { to: string; note: string }, 'f2');
    expect(await w.opened()).toEqual([w.one, w.two].sort());
  });

  test('a check that could not be done starts nothing and asks, and its person may start it without one', async () => {
    const w = await onTheDay();
    await w.morning();
    await w.t.ctx.db.query("update sprout_conversation_rows set state = 'failed' where works = 'refresh'");
    await w.morning();
    await w.morning();
    const s = await w.item(w.plan);
    expect([s.class, s.questions.length, await w.opened()]).toEqual(['not-started', 1, []]);
    await answerQuestion(w.t.ctx, w.p, w.plan, { question: s.questions[0]!.id, option: START_UNCHECKED }, 'u1');
    expect([(await w.item(w.plan)).class, await w.opened()]).toEqual(['in-progress', [w.one, w.two].sort()]);
  });
});
