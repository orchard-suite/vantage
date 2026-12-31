/**
 * The preview hub's department plan (VAN-3050): Technology's teams on one
 * timeline. One launch is split among three teams, and each has its own
 * work beside it. Two teams finished work before, at different paces, and
 * state their hours a week, one of them too few; the third is new, so it
 * has no history and states no hours. A part waits on another team's work
 * that lands after the part is needed.
 */
import type { TestApp } from '../packages/hub/src/testing.ts';
import { DEFAULT_ORG } from '../packages/hub/src/auth/authenticate.ts';

type Headers = Record<string, string>;
type Call = (headers: Headers, method: string, path: string, body?: unknown) => Promise<Record<string, unknown>>;

/** The teams, for the scope tree. */
export const DEPARTMENT_TEAMS = [
  { id: 'prices', name: 'Prices', kind: 'team', parent: 'technology' },
  { id: 'tills', name: 'Tills', kind: 'team', parent: 'technology' },
  { id: 'stores', name: 'Stores', kind: 'team', parent: 'technology' },
] as const;

const DAY = 86_400_000;
const day = (n: number): string => new Date(Date.now() + n * DAY).toISOString().slice(0, 10);

/** What each team finished before: the days one item takes, and its agent hours. */
const PACE = { prices: { days: 4, hours: 5 }, tills: { days: 7, hours: 9 } } as const;

export async function seedDepartment(t: TestApp, call: Call, ada: { readonly headers: Headers; readonly email: string }, agent: Headers, space: string): Promise<{ readonly epic: string }> {
  await call(ada.headers, 'POST', `/workspaces/${space}/documents`, { name: 'Launch work kind', yaml: 'title: Launch work\nkind: { prefix: LNC, name: Launch work, base: work-item, parts: [LNC], start_limit: 0 }\nviews: []\n' });
  const file = async (title: string, more: Record<string, unknown> = {}): Promise<string> => ((await call(ada.headers, 'PUT', '/items', { kind: 'LNC', title, owner: ada.email, ...more })) as { key: string }).key;
  const waits = (key: string, on: string): Promise<unknown> => call(ada.headers, 'POST', `/items/${key}/links`, { rel: 'waits-on', target: on });
  /** Runs an item for some agent hours, and sets when it began and, when it is done, ended. */
  const worked = async (key: string, hours: number, began: number, ended?: number): Promise<void> => {
    await call(agent, 'POST', `/items/${key}/hold`, { claim: 60 });
    await call(agent, 'POST', `/items/${key}/move`, { to: 'doing' });
    await call(agent, 'POST', `/items/${key}/release`, { run: { summary: 'Built it.', proof: [], seconds: hours * 3600 } });
    if (ended !== undefined) await call(ada.headers, 'POST', `/items/${key}/move`, { to: 'done', note: 'Shipped.' });
    const at = (n: number): Date => new Date(Date.now() - n * DAY);
    await t.ctx.db.query("update item_events e set at = case when e.type = 'moved' and e.data ->> 'to' = 'done' then $3::timestamptz else $2::timestamptz end from item_rows i where i.id = e.item_id and i.org_id = $4 and i.key = $1", [key, at(began), at(ended ?? began), DEFAULT_ORG]);
    await t.ctx.db.query('update item_rows set began = $2, state_since = $3, created_at = $2 where org_id = $4 and key = $1', [key, at(began), at(ended ?? began), DEFAULT_ORG]);
  };
  for (const [scope, pace] of Object.entries(PACE)) for (let i = 0; i < 8; i++) await worked(await file(`${scope === 'prices' ? 'Price rule' : 'Till screen'} ${i + 1}`, { scope, labels: { size: 'M' } }), pace.hours, 2 + i * 2 + pace.days, 2 + i * 2);

  const epic = await file('Every store opens with the new till', { body: 'Each team builds its part, and the stores open together.\n\n## Done when\n- Every store sells on the new till.' });
  const M = { labels: { size: 'M' } };
  const part = (title: string, scope: string, more: Record<string, unknown> = {}): Promise<string> => file(title, { parent: epic, scope, ...M, ...more });
  const list = await part('Prices reach the till from one list', 'prices');
  const sales = await part('Sale prices start and end by themselves', 'prices');
  const screen = await part('The till shows the price before the scan ends', 'tills');
  const pay = await part('The till takes a card with no signal', 'tills', { labels: { size: 'M', start: day(3), due: day(12) } });
  await part('A receipt prints in the store\'s language', 'tills');
  const crews = await part('Store crews practice on the new till', 'stores', { labels: { size: 'M', start: day(5), due: day(14) } });
  const open = await part('Ten stores open with the new till', 'stores', { labels: { due: day(75) } });
  await worked(list, 3, 2);
  await worked(screen, 4, 3);
  await waits(pay, screen);
  await waits(sales, list);
  await waits(crews, screen);
  await waits(open, crews);
  await call(ada.headers, 'PUT', '/items', { item: epic, shares: { prices: 25, tills: 45, stores: 30 } });
  // Each team's own work, which the launch does not draw: it still fills their weeks.
  await file('Price tags reprint by aisle', { scope: 'prices', ...M });
  await file('Old tills keep selling through the change', { scope: 'tills', ...M });
  await t.ctx.db.query(`insert into steering (org_id, scope, rules, lineup) values ($1, 'prices', '{"hours": 6}', '{}'), ($1, 'tills', '{"hours": 3}', '{}') on conflict (org_id, scope) do update set rules = steering.rules || excluded.rules`, [DEFAULT_ORG]);
  return { epic };
}
