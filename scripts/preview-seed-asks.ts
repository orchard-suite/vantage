/**
 * The preview hub's agents that wait on Ada where they run (VANW-7789):
 * one has a question and a secret open in T3 Code on her studio computer,
 * with its item in a running plan and more work behind it; and one draft
 * plan holds work that waits on an item nobody started, so its page shows
 * what comes along. The computer and the run stay awake for as long as the
 * preview runs, though nothing beats for them.
 */
import type { TestApp } from '../packages/hub/src/testing.ts';
import { DEFAULT_ORG } from '../packages/hub/src/auth/authenticate.ts';
import { goPass } from '../packages/hub/src/tracking/go-check.ts';

type Call = (headers: Record<string, string>, method: string, path: string, body?: unknown) => Promise<Record<string, unknown>>;

const MACHINE = 'studio-mac';
const RUN = 'run-signing';

export async function seedAsks(t: TestApp, call: Call, ada: { readonly headers: Record<string, string>; readonly email: string }, agent: Record<string, string>, space: string): Promise<void> {
  const keyed = async (body: Record<string, unknown>): Promise<string> => ((await call(ada.headers, 'PUT', '/items', body)) as { key: string }).key;
  const work = (title: string, size: string): Promise<string> => keyed({ kind: 'BCN', title, owner: ada.email, labels: { type: 'story', size } });
  const waits = (item: string, on: string): Promise<unknown> => call(ada.headers, 'POST', `/items/${item}/links`, { rel: 'waits-on', target: on });
  const plan = async (title: string, goal: string, items: readonly string[]): Promise<string> => {
    const key = await keyed({ kind: `${space}/plans`, title, labels: { goal } });
    for (const item of items) await call(ada.headers, 'PUT', '/items', { item, plan: key });
    return key;
  };

  const signs = await work('Every shelf label is signed by its printer', 'M');
  const checks = await work('A store checks the label it was sent', 'S');
  const shows = await work('A label nobody signed shows on the board', 'S');
  await waits(checks, signs);
  await waits(shows, signs);
  const labels = await plan('Signed shelf labels', 'No store hangs a label nobody signed', [signs, checks, shows]);
  await call(ada.headers, 'POST', `/items/${labels}/move`, { to: 'running' });
  await goPass(t.ctx, DEFAULT_ORG);

  await call(agent, 'POST', '/session/beat', { seat: { machine: MACHINE, app: 't3', session: 'session-asks', thread: 'thread-asks', dir: '/work/labels' } });
  await call(agent, 'POST', `/items/${signs}/hold`, { claim: 240 });
  await call(agent, 'POST', `/items/${signs}/move`, { to: 'doing' });
  await call(agent, 'POST', '/session/turn', { turn: 'person' });
  await call(agent, 'POST', '/session/ask', {
    call: 'call-asks-key',
    kind: 'question',
    questions: [{ question: `Did you run the one command that makes the signing key?\n\nIt makes the key the printers sign with. Run it in a terminal on ${MACHINE}:\n\n\`\`\`\nlabels key create --for printers\n\`\`\``, header: 'Signing key', options: [{ label: 'Done' }, { label: 'It failed' }] }],
    link: 'https://t3.example.com/threads/thread-asks',
  });
  await call(agent, 'POST', '/session/ask', { call: 'call-asks-secret', kind: 'secret', label: 'the print service key named labels' });
  await call(ada.headers, 'POST', '/listeners/beat', { machine: MACHINE, apps: ['t3', 'claude', 't3:answers'] });
  await t.ctx.db.query("update listeners set seen_at = now() + interval '1 day' where org_id = $1 and machine = $2", [DEFAULT_ORG, MACHINE]);
  await t.ctx.db.query("update runs set seen_at = now() + interval '1 day', last_at = now() where org_id = $1 and id = $2", [DEFAULT_ORG, RUN]);
  await t.ctx.db.query("update item_rows set claim_until = now() + interval '1 day' where org_id = $1 and key = $2", [DEFAULT_ORG, signs]);

  // Work outside the plan that nobody started, and three of the plan behind it.
  const scale = await work('The scale at the till sends its weight', 'S');
  const behind = await Promise.all(['A label shows the price by weight', 'The till reads a weighed label', 'A weighed label prints at the counter'].map((title) => work(title, 'S')));
  for (const item of behind) await waits(item, scale);
  await plan('Weighed goods', 'Fruit is sold by its weight', [...behind, await work('The price list keeps a price by weight', 'M'), await work('A store sets its own weight units', 'S')]);
}

/** The run its question belongs to. */
export const ASKS_RUN = RUN;
