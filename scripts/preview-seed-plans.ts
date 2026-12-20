/**
 * The preview hub's plans (VAN-3211): Beacon's sprints, one closed the day
 * after its end with two items carried on, one running, and the next as a
 * draft, each with stories, bugs, and a task, so the plan page draws its
 * three states. Small and medium work is measured from finished runs, so
 * its rows read in hours and the fit line adds them up.
 */
import type { TestApp } from '../packages/hub/src/testing.ts';
import { orderPass } from '../packages/hub/src/tracking/order-check.ts';
import { DEFAULT_ORG } from '../packages/hub/src/auth/authenticate.ts';

type Call = (headers: Record<string, string>, method: string, path: string, body?: unknown) => Promise<Record<string, unknown>>;

const day = (n: number): string => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

export async function seedPlans(t: TestApp, call: Call, ada: { readonly headers: Record<string, string>; readonly email: string }, sam: { readonly email: string }, agent: Record<string, string>, space: string): Promise<void> {
  const work = async (title: string, type: string, size: string, owner = ada.email): Promise<string> => ((await call(ada.headers, 'PUT', '/items', { kind: 'BCN', title, owner, labels: { type, size } })) as { key: string }).key;
  // Finished work, timed, so a size says how long it takes.
  for (const [size, minutes] of [['S', 50], ['M', 170]] as const)
    for (let i = 0; i < 5; i++) {
      const k = await work(`Finished ${size} work ${i + 1}`, 'story', size);
      await call(agent, 'POST', `/items/${k}/hold`, { claim: 60 });
      await call(agent, 'POST', `/items/${k}/release`, { run: { summary: 'Built it.', proof: [], seconds: (minutes + i * 10) * 60 } });
      await call(ada.headers, 'POST', `/items/${k}/move`, { to: 'done', note: 'Shipped.' }).catch(() => undefined);
    }
  const plan = async (title: string, labels: Record<string, string>): Promise<string> => ((await call(ada.headers, 'PUT', '/items', { kind: `${space}/plans`, title, labels })) as { key: string }).key;
  const fill = async (key: string, items: readonly string[]): Promise<void> => {
    for (const k of items) await call(ada.headers, 'PUT', '/items', { item: k, plan: key });
  };
  const goal = 'A reader sees what waits on them the moment they sign in';
  const two = await plan('Sprint 2', { goal: 'The Inbox reads true', start: day(-14), end: day(-1) });
  const twoDone = [await work('The Inbox shows each ask once', 'story', 'S'), await work('A read clears its badge', 'bug', 'S')];
  const twoLeft = [await work('The Inbox count stays at 17 after a read', 'bug', 'S', sam.email), await work('Sign in works behind the estate proxy', 'story', 'M')];
  await fill(two, [...twoDone, ...twoLeft]);
  await call(ada.headers, 'POST', `/items/${two}/move`, { to: 'running' });
  for (const k of twoDone) await call(ada.headers, 'POST', `/items/${k}/move`, { to: 'done', note: 'Shipped.' }).catch(() => undefined);
  const three = await plan('Sprint 3', { goal, start: day(0), end: day(13), cadence: 'every two weeks' });
  await call(ada.headers, 'POST', `/items/${two}/move`, { to: 'closed' });
  await orderPass(t.ctx, DEFAULT_ORG);
  await fill(three, [await work('A standard is built from the accepted records that bind', 'story', 'M', sam.email), await work('A reader sees what waits on them the moment they sign in', 'story', 'L'), await work('Ask Payments for the proxy test address', 'task', 'S')]);
  await call(ada.headers, 'POST', `/items/${three}/move`, { to: 'running' });
  await orderPass(t.ctx, DEFAULT_ORG);
  const four = await plan('Sprint 4', { goal, start: day(14), end: day(27), cadence: 'every two weeks' });
  await fill(four, [await work('The store floor opens on Beacon', 'bug', 'S'), await work('The Floor shows every agent at work with its step and time', 'story', 'M', sam.email), await work('Records that clash are found when written', 'bug', 'M')]);
  // The backlog the page fills from: work in no plan.
  await work('Boards open by state and remember the display', 'story', 'M');
  await work('Renew the carrier key', 'task', 'S');
}
