/**
 * The preview hub's work put off to a day (VAN-3211, preview-hub.ts calls
 * it): a card that asks to start work, two items that wait in the plan of
 * the next working day, a sprint that starts that day too, and a plan that
 * started by itself this morning with two changes to approve.
 */
import type { Principal } from '../packages/hub/src/auth/principal.ts';
import { dayOf, dayStartOf } from '../packages/hub/src/day.ts';
import { planMornings } from '../packages/hub/src/sprout/plan-morning.ts';
import type { TestApp } from '../packages/hub/src/testing.ts';
import { nextWorkday, putOff } from '../packages/hub/src/tracking/plan-day.ts';
import { put } from '../packages/hub/src/tracking/write.ts';

type Call = (headers: Record<string, string>, method: string, path: string, body?: unknown) => Promise<Record<string, unknown>>;

interface Person {
  readonly headers: Record<string, string>;
  readonly email: string;
  readonly principal: Principal;
}

export async function seedDays(t: TestApp, call: Call, ada: Person, agent: Record<string, string>, space: string): Promise<void> {
  const p = ada.principal;
  const work = async (title: string): Promise<string> => ((await call(ada.headers, 'PUT', '/items', { kind: 'BCN', title, owner: ada.email, labels: { type: 'story', size: 'S' } })) as { key: string }).key;
  const day = nextWorkday();
  // Checked this morning: one of its three still holds, and its check would change the other two.
  const [label, count, list] = [await work('The sale label prints at the till'), await work('Count the shelf labels again'), await work('Email the stores their price list')];
  for (const k of [label, count, list]) await putOff(t.ctx, p, k, { on: day }, undefined, k === count ? { stuck: 'Stores can open with last week\'s prices on the shelf.' } : undefined);
  const [today] = await t.ctx.db.query<{ key: string; slug: string }>('select p.key, w.slug from items i join items p on p.id = i.plan_id join workspaces w on w.id = p.workspace_id where i.org_id = $1 and i.key = $2', [p.orgId, label]);
  await call(ada.headers, 'PUT', '/items', { item: today!.key, labels: { start: dayOf() } });
  const [own] = await t.ctx.db.query<{ id: string }>('select id from agents where user_id = $1 order by created_at desc limit 1', [p.userId]);
  const alone: Principal = { ...p, agent: { id: own!.id, label: 'Sprout' }, surface: 'mcp', run: 'run-morning', background: { kind: 'delegation', ref: 'morning' } };
  const changes = [`{ id: c1, do: drop, item: ${count}, note: A release on Saturday did it }`, `{ id: c2, do: plan, item: ${list}, plan: null, why: The mail service it uses was turned off }`];
  await put(t.ctx, alone, { kind: `${today!.slug}/proposals`, title: 'The work for today, read again', owner: 'me', body: `Two of the three changed.\n\n\`\`\`proposal\nreason: Two of the three changed since the day was picked.\nrefresh: { plan: ${today!.key}, read: [${label}, ${count}, ${list}] }\nchanges:\n${changes.map((c) => `  - ${c}`).join('\n')}\n\`\`\`\n` }, undefined);
  await planMornings(t.ctx, p.orgId, new Date(dayStartOf(dayOf()).getTime() + 12 * 3_600_000));
  // Two that wait for the next working day, and a sprint that starts that day too.
  for (const title of ['Shelf labels show the sale price', 'The price list loads on a slow phone']) await putOff(t.ctx, p, await work(title), { on: day }, undefined);
  const sprint = ((await call(ada.headers, 'PUT', '/items', { kind: `${space}/plans`, title: 'Checkout sprint', labels: { start: day } })) as { key: string }).key;
  for (const title of ['A basket keeps its prices overnight', 'The till reads a coupon twice', 'A refund shows its reason']) await call(ada.headers, 'PUT', '/items', { item: await work(title), plan: sprint });
  // The card: work this item cannot go on without, which another job owes.
  const stuck = await work('Checkout shows the sale price');
  await call(agent, 'POST', `/items/${stuck}/move`, {
    header: 'The price service needs a change first',
    why: 'Shoppers still see yesterday\'s price after a sale starts. The price service never says that a price changed.',
    ask: 'The checkout side is built and waits. The price service has to send word when a price changes.',
    stuck: 'Shoppers keep seeing old prices for up to a day after a sale starts.',
    work: { title: 'The price service says when a price changes', done: ['A changed price sends word within a minute.', 'Checkout shows the new price without a reload.'] },
  });
}
