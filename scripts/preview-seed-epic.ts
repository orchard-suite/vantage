/**
 * The preview hub's epics (preview-hub.ts calls it), for the page of work
 * made of smaller parts (VAN-3181): one nobody is on, with parts in every
 * group its page draws, and one with builders at work. Its parts wait on
 * each other, on Ada, and on work outside it. The first stands in a plan:
 * epics before it and after it, in its own program and in another one.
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

/** The parts of the product the epics' own parts change, in turn. */
const AREAS = ['Tills', 'Prices', 'Shelf tags', 'Web shop'] as const;

/** The runs at work on the epic under way: they beat while the preview runs. */
export const EPIC_RUNS = ['run-epic-0', 'run-epic-1', 'run-epic-2'] as const;

/** The ways both seeds file an item, set where items stand, and tie one to what it waits on. */
const filer = (t: TestApp, call: Call, ada: { readonly headers: Headers; readonly email: string }) => ({
  file: async (title: string, more: Record<string, unknown> = {}): Promise<string> => ((await call(ada.headers, 'PUT', '/items', { kind: 'PRC', title, owner: ada.email, ...more })) as { key: string }).key,
  set: async (keys: readonly string[], state: string, cls: string): Promise<void> => void (await t.ctx.db.query("update item_rows set state = $2, class = $3, state_since = now() - make_interval(days => 1 + (abs(hashtext(key)) % 20)) where org_id = $4 and key = any($1::text[])", [keys, state, cls, DEFAULT_ORG])),
  waits: (key: string, on: string): Promise<unknown> => call(ada.headers, 'POST', `/items/${key}/links`, { rel: 'waits-on', target: on }),
});

/** What the epics' seed made that the plan around them is tied to. */
export interface EpicKeys {
  readonly paused: { readonly epic: string; readonly ready: readonly string[] };
  readonly moving: string;
  readonly outside: string;
  readonly before: readonly string[];
}

export async function seedEpics(t: TestApp, call: Call, ada: { readonly headers: Headers; readonly email: string; readonly principal: Principal }, agent: (run: string) => Headers, space: string, other: string): Promise<EpicKeys> {
  await call(ada.headers, 'POST', `/workspaces/${space}/documents`, { name: 'Price work kind', yaml: 'title: Price work\nkind: { prefix: PRC, name: Price work, base: agentic-work, parts: [PRC] }\nviews: []\n' });
  await call(ada.headers, 'POST', `/workspaces/${other}/documents`, { name: 'Till machine work kind', yaml: 'title: Till machine work\nkind: { prefix: TIL, name: Till machine work, base: agentic-work, parts: [TIL] }\nviews: []\n' });
  const { file, set, waits } = filer(t, call, ada);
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
    await fileStep(t.ctx, ada.principal, pane, { steps: [{ title: 'Roll the pane out to every store', body: 'Open the store console and press Roll out.', needs: 'sign-in', because: 'Only you have the sign-in.', verify: 'The console lists the app as signed in.', blocks: 1, unseen: 'Only the console knows who is signed in.' }] }, `epic-step-${pane}`);
    await fileStep(t.ctx, ada.principal, floor, { steps: [{ title: 'Upload the screen app and sign in', body: 'Open the screen console, upload the app, and sign in.', needs: 'sign-in', because: 'Only you have the sign-in.', verify: 'The console lists the app as signed in.', blocks: 1, unseen: 'Only the console knows who is signed in.' }] }, `epic-step-${floor}`);
    return { epic: top, ready };
  };
  const paused = await epic('A clerk changes a price at the till, beside the sale');
  const outside = await file('A clerk finds any product in one list and lands on its price');
  await set([outside], 'ready', 'not-started');
  await waits(paused.epic, outside);
  const before: string[] = [];
  for (const [i, name] of ['One price list for every store', 'Tills update overnight', 'A clerk signs in at the till', 'Prices keep their history'].entries()) {
    const key = await file(name);
    before.push(key);
    await set([key], 'done', 'done');
    await waits(paused.epic, key);
    if (!i) await call(ada.headers, 'POST', `/items/${paused.epic}/links`, { rel: 'relates', target: key });
  }
  const moving = await epic('A shopper sees every price on the shop floor screen');
  await call(ada.headers, 'PUT', '/items', { item: moving.epic, start: true });
  for (const [i, name] of EPIC_RUNS.entries()) {
    const key = moving.ready[i]!;
    const run = agent(name);
    await call(run, 'POST', `/items/${key}/hold`, { claim: 120 });
    await call(run, 'POST', '/runs/beat', {});
  }
  await set([paused.epic, moving.epic, outside], 'building', 'in-progress');
  return { paused, moving: moving.epic, outside, before };
}

/**
 * The plan around the first epic: what came before it, what it waits on, and
 * what waits on it. Its items take numbers after every one a picture names.
 */
export async function seedEpicPlan(t: TestApp, call: Call, ada: { readonly headers: Headers; readonly email: string }, { paused, moving, outside, before }: EpicKeys): Promise<void> {
  const { file, set, waits } = filer(t, call, ada);
  const grow = async (top: string, names: readonly string[], done: number, areas: readonly string[] = AREAS, kind = 'PRC'): Promise<string[]> => {
    const keys: string[] = [];
    for (const [i, title] of names.entries()) keys.push(await file(title, { kind, parent: top, labels: { domain: areas[i % areas.length] } }));
    await set(keys.slice(0, done), 'done', 'done');
    await set(keys.slice(done), 'ready', 'not-started');
    return keys;
  };
  const [list, overnight] = before as [string, string];
  await grow(list, ['Every store reads the same list', 'A price has one owner', 'A wrong price is put back in one press', 'The list says who changed a price', 'Old lists are taken down'], 5, ['Prices', 'Web shop']);
  await grow(overnight, ['A till asks for new prices at closing', 'A till says when it was last updated', 'A till that missed a night is found'], 3, ['Tills']);
  await waits(overnight, list);
  const finds = await grow(outside, ['A clerk searches by name or by shelf', 'A product opens on its price', 'The list loads before the clerk sits down', 'A sold out product says so', 'A clerk marks a product to come back to'], 2, ['Prices', 'Tills']);
  await waits(paused.ready[0]!, finds[2]!);
  await waits(paused.ready[1]!, finds[3]!);
  const after = async (title: string, names: readonly string[], on: readonly string[], areas?: readonly string[]): Promise<string> => {
    const top = await file(title);
    const parts = await grow(top, names, 0, areas);
    for (const [i, x] of on.entries()) await waits(parts[i]!, x);
    return top;
  };
  const tap = await after('A shopper pays with one tap', ['A card is read without a pin', 'The price is shown before the tap', 'A tap that fails says why', 'A receipt is sent by email'], [paused.ready[2]!, paused.ready[3]!], ['Tills', 'Web shop']);
  await after('Every store opens with the new tills', ['The first ten stores', 'The stores by the sea', 'The stores in the north', 'The last twenty stores', 'The old tills are sent back', 'Every crew is trained'], [tap], ['Tills']);
  await after('A shopper sees the price of a whole basket', ['The basket adds up as it fills', 'A discount shows its reason'], [], ['Web shop', 'Prices']);
  const machines = await file('New till machines reach every store', { kind: 'TIL' });
  const reach = await grow(machines, ['A till machine starts in ten seconds', 'A till machine works through a power cut', 'A broken till machine is swapped in a day'], 1, ['Machines'], 'TIL');
  await waits(reach[1]!, paused.ready[4]!);
  const labels = await file('Label printers last ten years', { kind: 'TIL' });
  await grow(labels, ['A printer says when it needs paper', 'A printer is fixed without a visit'], 2, ['Machines'], 'TIL');
  await set([labels], 'done', 'done');
  await t.ctx.db.query(`update item_rows set labels = labels || jsonb_build_object('domain', ($2::text[])[1 + number % $3]) where org_id = $4 and parent_id in (select id from item_rows where org_id = $4 and key = any($1::text[]))`, [[paused.epic, moving], [...AREAS], AREAS.length, DEFAULT_ORG]);
}
