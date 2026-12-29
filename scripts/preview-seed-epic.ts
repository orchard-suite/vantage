/**
 * The preview hub's epics (preview-hub.ts calls it), for the page of work
 * made of smaller parts (VAN-3181): one nobody is on, with parts in every
 * group its page draws, and one with builders at work. Its parts wait on
 * each other, on Ada, and on work outside it.
 */
import { DEFAULT_ORG } from '../packages/hub/src/auth/authenticate.ts';
import type { Principal } from '../packages/hub/src/auth/principal.ts';
import type { TestApp } from '../packages/hub/src/testing.ts';
import { fileStep } from '../packages/hub/src/tracking/step-ask.ts';

type Headers = Record<string, string>;
type Call = (headers: Headers, method: string, path: string, body?: unknown) => Promise<Record<string, unknown>>;

const READY: readonly (readonly [title: string, size?: string, priority?: string])[] = [
  ['A clerk can give each price tag a different look for the season', 'M'],
  ['Stores and the web shop use one shared price list, so each price shows once', 'M'],
  ['A till with outdated prices updates itself and stops hanging', 'M', 'high'],
  ['A clerk starts a sale from one sentence, on one card'],
  ["A tag's words come only from the product list"],
  ['The price screen answers a shopper who scans a tag in any aisle', 'L'],
  ['A clerk brings their old price notes into the shop', 'M'],
  ['A shopper chooses how much of a price a screen reader hears', 'S'],
];
const SHIPPED = ['The shop keeps one price for each product', 'A till reads its prices at opening', 'A clerk sees yesterday\'s prices', 'A tag prints on the shelf printer', 'A sale ends by itself at closing', 'The web shop shows the shelf price'];

/** The runs at work on the epic under way: they beat while the preview runs. */
export const EPIC_RUNS = ['run-epic-0', 'run-epic-1', 'run-epic-2'] as const;

export async function seedEpics(t: TestApp, call: Call, ada: { readonly headers: Headers; readonly email: string; readonly principal: Principal }, agent: (run: string) => Headers, space: string): Promise<{ readonly paused: string; readonly moving: string }> {
  await call(ada.headers, 'POST', `/workspaces/${space}/documents`, { name: 'Price work kind', yaml: 'title: Price work\nkind: { prefix: PRC, name: Price work, base: agentic-work, parts: [PRC] }\nviews: []\n' });
  const file = async (title: string, more: Record<string, unknown> = {}): Promise<string> => ((await call(ada.headers, 'PUT', '/items', { kind: 'PRC', title, owner: ada.email, ...more })) as { key: string }).key;
  const set = async (keys: readonly string[], state: string, cls: string): Promise<void> => void (await t.ctx.db.query("update item_rows set state = $2, class = $3, state_since = now() - make_interval(days => 1 + (abs(hashtext(key)) % 20)) where org_id = $4 and key = any($1::text[])", [keys, state, cls, DEFAULT_ORG]));
  const waits = (key: string, on: string): Promise<unknown> => call(ada.headers, 'POST', `/items/${key}/links`, { rel: 'waits-on', target: on });
  const epic = async (title: string): Promise<{ epic: string; ready: string[] }> => {
    const top = await file(title, { labels: { size: 'XL' }, body: 'Today a clerk who wants to change a price leaves the till, opens the office computer, and comes back. The till should carry its own price panel, beside whatever sale the clerk is on.\n\nThe price list stays where it is.\n\n## How it works\n\nThe panel reads the one price list, and a change shows on every tag within a minute.\n\n## Done when\n- A clerk changes a price at the till.\n- Every tag shows the new price within a minute.' });
    const part = (name: string, labels: Record<string, string> = {}, body?: string): Promise<string> => file(name, { parent: top, labels, ...(body ? { body } : {}) });
    const ready: string[] = [];
    for (const [name, size, priority] of READY) ready.push(await part(name, { ...(size ? { size } : {}), ...(priority ? { priority } : {}) }));
    const [show, list] = [await part('A sale started from a sentence shows its steps and asks its questions there'), await part("The price panel lists a clerk's work: needs you, running, done, unread")];
    const [pane, floor] = [await part('A price pane works beside the open order sheet', {}, '## Done when\n- Every store has it.'), await part('A shopper asks for a price on the shop floor screen', {}, '## Done when\n- Every store has it.')];
    const [shelved, gone] = [await part('A price tag plays a short sound'), await part('A price tag shows the weather')];
    const shipped: string[] = [];
    for (let i = 0; i < 30; i++) shipped.push(await part(`${SHIPPED[i % SHIPPED.length]!}${i < SHIPPED.length ? '' : `, in store ${i}`}`));
    await set([...ready, show, list, pane, floor], 'ready', 'not-started');
    await set([top], 'building', 'in-progress');
    await set([shelved], 'aside', 'not-started');
    await set([gone], 'declined', 'parked');
    await set(shipped, 'done', 'done');
    await waits(show, ready[3]!);
    await waits(list, show);
    await fileStep(t.ctx, ada.principal, pane, { steps: [{ title: 'Roll the pane out to every store', body: 'Open the store console and press Roll out.', needs: 'sign-in', because: 'No tool signs in there as them.', verify: 'The console lists the app as signed in.', blocks: 1, unseen: 'Only the console knows who is signed in.' }] }, `epic-step-${pane}`);
    await fileStep(t.ctx, ada.principal, floor, { steps: [{ title: 'Upload the screen app and sign in', body: 'Open the screen console, upload the app, and sign in.', needs: 'sign-in', because: 'No tool signs in there as them.', verify: 'The console lists the app as signed in.', blocks: 1, unseen: 'Only the console knows who is signed in.' }] }, `epic-step-${floor}`);
    return { epic: top, ready };
  };
  const paused = await epic('A clerk changes a price at the till, beside the sale');
  const outside = await file('A clerk finds any product in one list and lands on its price');
  await set([outside], 'ready', 'not-started');
  await waits(paused.epic, outside);
  for (const [i, name] of ['One price list for every store', 'Tills update overnight', 'A clerk signs in at the till', 'Prices keep their history'].entries()) {
    const before = await file(name);
    await set([before], 'done', 'done');
    await waits(paused.epic, before);
    if (!i) await call(ada.headers, 'POST', `/items/${paused.epic}/links`, { rel: 'relates', target: before });
  }
  const moving = await epic('A shopper sees every price on the shop floor screen');
  await call(ada.headers, 'PUT', '/items', { item: moving.epic, start: true });
  for (const [i, name] of EPIC_RUNS.entries()) {
    const key = moving.ready[i]!;
    const run = agent(name);
    await call(run, 'POST', `/items/${key}/hold`, { claim: 120 });
    await call(run, 'POST', '/runs/beat', {});
  }
  await set([paused.epic, moving.epic], 'building', 'in-progress');
  return { paused: paused.epic, moving: moving.epic };
}
