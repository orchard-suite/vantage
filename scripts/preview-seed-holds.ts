/**
 * The preview hub's finished work in Ember (preview-hub.ts calls it), begun
 * and ended on set days, so the hub can play its past forecasts again and
 * say how often they held. Two pieces ran long: one waited on work that came
 * late, one shows no cause. One more is open and is older than most of it.
 */
import { DEFAULT_ORG } from '../packages/hub/src/auth/authenticate.ts';
import { keepForecast } from '../packages/hub/src/forecast/plan.ts';
import type { TestApp } from '../packages/hub/src/testing.ts';

type Headers = Record<string, string>;
type Call = (headers: Headers, method: string, path: string, body?: unknown) => Promise<Record<string, unknown>>;

/** Each finished piece: its title, how many days ago it began, and how many days it took. */
const DONE: readonly (readonly [title: string, began: number, took: number])[] = [
  ['A price shows its currency', 60, 2],
  ['A sold out product says so', 57, 3],
  ['The shelf label prints from the list', 53, 2],
  ['A clerk finds a product by its code', 50, 3],
  ['A bundle adds up its parts', 46, 2],
  ['A sale price ends on its day', 43, 9],
  ['The stock count runs at night', 33, 3],
  ['A supplier sends prices as a file', 29, 15],
  ['A discount shows what it saves', 20, 3],
  ['A till says which store it is in', 16, 2],
  ['A basket keeps a note for the packer', 13, 9],
];
const LATE = 'The supplier file has a fixed shape';
const OPEN = 'A gift card pays in every store';

export async function seedHolds(t: TestApp, call: Call, ada: { readonly headers: Headers }, owners: { readonly done: string; readonly open: string; readonly late: string }, space: string): Promise<string> {
  const { db } = t.ctx;
  await call(ada.headers, 'POST', `/workspaces/${space}/documents`, { name: 'Ember stories kind', yaml: 'title: Ember stories\nkind: { prefix: EMS, name: Ember stories, base: work-item }\nviews: []\n' });
  const ago = (days: number): Date => new Date(Date.now() - days * 86_400_000);
  const file = async (title: string, owner: string): Promise<string> => ((await call(ada.headers, 'PUT', '/items', { kind: 'EMS', title, owner, labels: { size: 'M' }, body: '## Done when\n- It works in every store.' })) as { key: string }).key;
  const at = (key: string, when: Date, cls?: string) =>
    db.query(`update item_events set at = $2 where item_id = (select id from item_rows where org_id = $4 and key = $1) and ($3::text is null or (type = 'moved' and data ->> 'class' = $3))`, [key, when, cls ?? null, DEFAULT_ORG]);
  const run = async (key: string, began: number, took?: number): Promise<void> => {
    await call(ada.headers, 'POST', `/items/${key}/move`, { to: 'doing' });
    if (took !== undefined) await call(ada.headers, 'POST', `/items/${key}/move`, { to: 'done', note: 'It works in every store.' });
    await at(key, ago(began + 1));
    await at(key, ago(began), 'in-progress');
    if (took !== undefined) await at(key, ago(began - took), 'done');
    await db.query('update item_rows set created_at = $2 where org_id = $3 and key = $1', [key, ago(began + 1), DEFAULT_ORG]);
  };
  const keys = new Map<string, string>();
  for (const [title] of DONE) keys.set(title, await file(title, owners.done));
  const late = await file(LATE, owners.late);
  await call(ada.headers, 'POST', `/items/${keys.get('A supplier sends prices as a file')}/links`, { rel: 'waits-on', target: late });
  await run(late, 30, 14);
  for (const [title, began, took] of DONE) await run(keys.get(title)!, began, took);
  const open = await file(OPEN, owners.open);
  await run(open, 14);
  // Twice, as the hub's own job asks for itself again: the first plays the past, the second shows the rate.
  await keepForecast(db, DEFAULT_ORG);
  await keepForecast(db, DEFAULT_ORG);
  return open;
}
