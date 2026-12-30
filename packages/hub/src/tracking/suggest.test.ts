/** A job proposes a person's decision on a request, with its values and its analysis; the Desk card shows them filled in, and one press sends them (VANR-391, VAN-3134). */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { PAGE_HEADER } from '../web/app-paths.ts';
import type { PageModel } from '../web/app-page.ts';
import type { DeskModel } from '../web/desk-model.ts';
import { needsBatch, type SetView, type StageView } from '../web/desk-stage-model.ts';
import { pickedOf, sendSet, type SetPick } from '../web/desk-set-model.ts';
import { itemOutline } from '../text/items.ts';

const REQUESTS = 'title: Shop requests\nkind: { prefix: REQ, name: Shop requests, base: request }\nviews: []\n';
const WORK = 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: agentic-work }\nviews: []\n';

const base = world(async (t) => {
  const ada = await t.bearer('ada');
  const browser = { 'x-forwarded-user': 'ada', 'x-forwarded-email': 'ada@example.com', origin: 'http://hub.test' };
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  for (const yaml of [REQUESTS, WORK]) expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  return { ada, browser };
});

async function seeded() {
  const t = await base();
  const { ada, browser } = t.made;
  const call = (method: string, path: string, body?: unknown) => t.json(`/api/v1${path}`, { method, headers: { 'idempotency-key': crypto.randomUUID(), ...ada.headers }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
  const stage = async (row: string): Promise<StageView> => {
    const res = await t.app.request(`/inbox?open=${encodeURIComponent(row)}`, { headers: { ...browser, [PAGE_HEADER]: '1' } });
    const text = await res.text();
    const m = ((): PageModel => {
      try {
        return JSON.parse(text) as PageModel;
      } catch {
        throw new Error(`the Desk answered ${res.status}: ${text.slice(0, 300)}`);
      }
    })();
    if (!m.view) throw new Error(`the Desk answered ${res.status} with no view: ${text.slice(0, 300)}`);
    const at = (m.view as DeskModel).stage;
    if (!('stage' in at)) throw new Error(`${row} has no stage`);
    return at.stage;
  };
  return { t, ada, browser, call, stage };
}

const PICK = 'It widens the shop roadmap item for price display, and nothing else asks for it.';

describe('a suggestion for a decision', () => {
  test("fills the card's inputs with why, and one press sends them; it stands only until the item moves", async () => {
    const s = await seeded();
    await s.call('PUT', '/items', { kind: 'REQ', title: 'A price feed for the shop' });
    await s.call('PUT', '/items', { kind: 'REQ', title: 'A price feed', owner: 'me' });
    const made = await s.call('POST', '/items/ADA-2/suggest', { move: 'duplicate', values: { 'link:duplicates': 'ADA-1' }, why: { 'link:duplicates': 'Both ask for the same daily price feed.' } });
    expect(made.status).toBe(200);
    expect(made.body['line']).toContain('suggested for ADA-2');
    // It changes nothing on the item.
    const card = (await s.call('GET', '/items/ADA-2')).body['card'] as { state: string; suggested?: string };
    expect(card.state).toBe('new');
    expect(card.suggested).toContain('duplicates ADA-1, for the move to duplicate');
    expect(await itemOutline(s.t.ctx, s.ada.principal, 'ADA-2')).toContain('suggested: duplicates ADA-1');
    const dup = (await s.stage('item:ADA-2')).acts.find((a) => a.label === 'Duplicate')!;
    const link = dup.needs!.inputs.find((i) => i.need === 'link:duplicates')!;
    expect(link.suggested).toEqual({ value: 'ADA-1', why: 'Both ask for the same daily price feed.' });
    // The card's values are the suggestion's: one press sends it.
    const vals = Object.fromEntries(dup.needs!.inputs.flatMap((i) => (i.suggested ? [[i.need, i.suggested.value]] : [])));
    const r = await s.t.json('/api/v1/items/batch', { method: 'POST', headers: { ...s.browser, 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify(needsBatch(dup, 'ADA-2', '', vals, 'k1')) });
    expect((r.body['results'] as { status: string }[]).map((x) => x.status)).not.toContain('refused');
    const after = (await s.call('GET', '/items/ADA-2')).body['card'] as { state: string; suggested?: string };
    expect(after.state).toBe('duplicate');
    expect(after.suggested).toBeUndefined();
  });

  test("a pick for a decision carries its analysis as the move's note, and one press makes it", async () => {
    const s = await seeded();
    await s.call('PUT', '/items', { kind: 'REQ', title: 'Show the sale price', owner: 'me' });
    const longNote = await s.call('POST', '/items/ADA-1/suggest', { move: 'accept', values: { note: 'w'.repeat(4001) }, why: { note: 'Accept it into the roadmap.' } });
    expect(JSON.stringify(longNote.body)).toContain('this note is 4001 characters; a suggested note');
    const longWhy = await s.call('POST', '/items/ADA-1/suggest', { move: 'accept', values: { note: PICK }, why: { note: 'w'.repeat(301) } });
    expect(JSON.stringify(longWhy.body)).toContain('this why is 301 characters; why.note is one line');
    // The work it becomes is named too (VAN-3155): here, work that exists.
    await s.call('PUT', '/items', { kind: 'SW', title: 'Strike the list price' });
    expect((await s.call('POST', '/items/ADA-1/suggest', { move: 'accept', values: { note: PICK, work: 'ADA-2' }, why: { note: 'Accept it into the roadmap.', work: 'ADA-2 already does it.' } })).status).toBe(200);
    const accept = (await s.stage('item:ADA-1')).acts.find((a) => a.label === 'Accept')!;
    expect(accept.needs!.suggestion).toMatchObject({ note: PICK });
    const r = await s.t.json('/api/v1/items/batch', { method: 'POST', headers: { ...s.browser, 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify(needsBatch(accept, 'ADA-1', PICK, { work: 'ADA-2' }, 'k2')) });
    expect((r.body['results'] as { status: string }[]).map((x) => x.status)).not.toContain('refused');
    expect(((await s.call('GET', '/items/ADA-1')).body['card'] as { state: string }).state).toBe('accepted');
  });

  test('a suggestion it cannot make says so, and the card says what it would need to know', async () => {
    const s = await seeded();
    await s.call('PUT', '/items', { kind: 'REQ', title: 'Make it faster', owner: 'me' });
    const long = await s.call('POST', '/items/ADA-1/suggest', { move: 'accept', unsure: 'w'.repeat(601) });
    expect(long.status).toBe(400);
    expect(JSON.stringify(long.body)).toContain('this text is 601 characters; unsure is at most 600');
    expect((await s.call('POST', '/items/ADA-1/suggest', { move: 'accept', unsure: 'Which page is slow, and how slow?' })).status).toBe(200);
    const accept = (await s.stage('item:ADA-1')).acts.find((a) => a.label === 'Accept')!;
    expect(accept.needs!.suggestion?.unsure).toBe('Which page is slow, and how slow?');
  });

  test('each value is one its need takes, with a line of why, on a move open in this space', async () => {
    const s = await seeded();
    await s.call('PUT', '/items', { kind: 'REQ', title: 'A price feed for the shop' });
    const refused = async (body: unknown) => ((await s.call('POST', '/items/ADA-1/suggest', body)).body['error'] as string) ?? '';
    expect(await refused({ move: 'ship' })).toContain('has no move ship from new; from there: duplicate, decline, accept');
    // With no triage agent in the space, there is no triage to suggest (VAN-3134).
    expect(await refused({ move: 'triage' })).toContain('has no move triage from new');
    expect(await refused({ move: 'accept', values: { 'label:size': 'small' }, why: { 'label:size': 'small' } })).toContain('label:size is not one of them');
    expect(await refused({ move: 'accept', values: { note: PICK } })).toContain('why.note');
    expect(await refused({ move: 'duplicate', values: { 'link:duplicates': 'REQ-9' }, why: { 'link:duplicates': 'same' } })).toContain('no item REQ-9');
    expect(await refused({ move: 'accept' })).toContain('fills a value, names a duplicate, or says what it is unsure of');
  });
});

describe('requests that share one need', () => {
  const NEED = 'People cannot see a price before they open a product.';
  const NEW = { title: 'Show prices in the list', kind: '' };
  /** Three requests with one need, and a fourth with another. */
  async function asked() {
    const s = await seeded();
    const { db } = s.t.ctx;
    const titles = ['Prices in the list', 'A price on each card', 'Sort by price', 'A darker theme'];
    for (const title of titles) expect((await s.call('PUT', '/items', { kind: 'REQ', title, owner: 'me' })).status).toBeLessThan(300);
    const kind = (await db.query<{ address: string }>("select address from item_kinds where root = 'work-item'"))[0]!.address;
    const suggest = async (key: string, body: unknown) => {
      const r = await s.call('POST', `/items/${key}/suggest`, body);
      return r.status === 200 ? (r.body['line'] as string) : `refused: ${r.body['error'] as string}`;
    };
    const page = async (open: string) => {
      const res = await s.t.app.request(`/inbox?open=${encodeURIComponent(open)}`, { headers: { ...s.browser, [PAGE_HEADER]: '1' } });
      return ((await res.json()) as PageModel).view as DeskModel;
    };
    const card = async (open: string): Promise<SetView> => {
      const at = (await page(open)).stage;
      if (!('stack' in at) || !('need' in at.stack)) throw new Error(`${open} opened no set: ${JSON.stringify(at).slice(0, 200)}`);
      return at.stack;
    };
    const post = async (actions: readonly Record<string, unknown>[]) => (await s.t.json('/api/v1/items/batch', { method: 'POST', headers: { ...s.browser, 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify({ actions }) })).body['results'] as { status: string; key?: string; line: string }[];
    const state = async (key: string) => ((await s.call('GET', `/items/${key}`)).body['card'] as { state: string }).state;
    const setOn = async (key: string) => (await page('')).desk.rows.find((r) => r.key === key)?.set;
    return { ...s, kind, suggest, page, card, post, state, setOn };
  }
  const pick = (i: SetView['items'][number]): SetPick => {
    const act = pickedOf(i)!;
    return { item: i, act, note: act.needs!.suggestion!.note ?? '', vals: {} };
  };
  const note = (words: string) => ({ values: { note: words }, why: { note: 'It is the same need.' } });

  test('one press files their work once, sends each its own pick and answer, and leaves the one taken out alone', async () => {
    const s = await asked();
    const lead = await s.suggest('ADA-1', { move: 'accept', ...note('Yes: the list will say it.'), set: { need: NEED, new: { ...NEW, kind: s.kind } } });
    expect(lead).toContain('the first of its set');
    // A lone member is an ordinary card until another joins.
    expect((await s.stage('item:ADA-1')).form).toBe('move');
    expect(await s.suggest('ADA-2', { move: 'accept', ...note('Yes: each card gets one.'), set: { with: 'ADA-1' } })).toContain('in one set with ADA-1');
    expect(await s.suggest('ADA-3', { move: 'decline', ...note('Not sorting yet.'), set: { with: 'ADA-2' } })).toContain('in one set with ADA-1, ADA-2');
    await s.suggest('ADA-4', { move: 'decline', ...note('No theme.') });
    const set = (await s.setOn('ADA-1'))!;
    expect([(await s.setOn('ADA-3'))?.id, await s.setOn('ADA-4')]).toEqual([set.id, undefined]);
    const at = `set:decide:${set.id}`;
    const view = await s.card(at);
    expect(view.need).toBe(NEED);
    expect(view.work).toEqual({ value: `new:${s.kind}`, title: NEW.title });
    expect(view.items.map((i) => [i.key, pickedOf(i)?.label])).toEqual([['ADA-1', 'Accept'], ['ADA-2', 'Accept'], ['ADA-3', 'Decline']]);
    // Every other move stays open on each, so the reader can change one pick.
    expect(view.items[0]!.acts.map((a) => a.label)).toContain('Decline');

    const sent = { linked: new Set<string>() };
    const work = { value: view.work!.value, title: view.work!.title };
    const landed: string[] = [];
    const no = await sendSet([pick(view.items[0]!), pick(view.items[2]!)], { need: view.need, work }, sent, s.post, (p) => landed.push(p.item.key));
    expect([[...no], landed]).toEqual([[], ['ADA-1', 'ADA-3']]);
    expect([await s.state('ADA-1'), await s.state('ADA-2'), await s.state('ADA-3'), await s.state('ADA-4')]).toEqual(['accepted', 'new', 'declined', 'new']);
    // Each request's history holds its own answer, never the others'.
    const said = async (key: string) => (await s.t.ctx.db.query<{ note: string }>("select e.data ->> 'note' as note from item_events e join items i on i.id = e.item_id where i.key = $1 and e.type = 'moved'", [key])).map((r) => r.note);
    expect([await said('ADA-1'), await said('ADA-3')]).toEqual([['Yes: the list will say it.'], ['Not sorting yet.']]);

    // The one left is still at the set's address, and a second press files nothing more.
    const last = await s.card(at);
    expect(last.items.map((i) => i.key)).toEqual(['ADA-2']);
    expect([...(await sendSet([pick(last.items[0]!)], { need: view.need, work }, sent, s.post, () => undefined))]).toEqual([]);
    const filed = await s.t.ctx.db.query<{ key: string; title: string }>("select i.key, i.title from items i join item_kinds k on k.id = i.kind_id where k.root = 'work-item'");
    expect(filed.map((f) => f.title)).toEqual([NEW.title]);
    // The new work links both requests that became it.
    expect(await itemOutline(s.t.ctx, s.ada.principal, filed[0]!.key)).toContain('#links 2');
  });

  test('a pick the hub refuses stays with why, and the rest go', async () => {
    const s = await asked();
    await s.suggest('ADA-1', { move: 'accept', ...note('Yes.'), set: { need: NEED, new: { ...NEW, kind: s.kind } } });
    await s.suggest('ADA-2', { move: 'accept', ...note('Yes too.'), set: { with: 'ADA-1' } });
    const view = await s.card(`set:decide:${(await s.setOn('ADA-1'))!.id}`);
    // Someone declines the first between the read and the press.
    expect((await s.call('POST', '/items/ADA-1/move', { to: 'declined', note: 'No.' })).status).toBe(200);
    const no = await sendSet(view.items.map(pick), { need: view.need, work: { value: view.work!.value, title: view.work!.title } }, { linked: new Set() }, s.post, () => undefined);
    expect([...no.keys()]).toEqual(['ADA-1']);
    expect(no.get('ADA-1')).toContain('ADA-1');
    expect([await s.state('ADA-1'), await s.state('ADA-2')]).toEqual(['declined', 'accepted']);
    // Work that could not be filed holds back only the picks that become it.
    const failed = await sendSet([{ ...pick(view.items[1]!), act: view.items[1]!.acts.find((a) => a.label === 'Accept')! }], { need: view.need, work: { value: 'new:shop/none', title: 'x' } }, { linked: new Set() }, s.post, () => undefined);
    expect(failed.get('ADA-2')).toContain('was not filed');
  });

  test('a set that names no need, two pieces of work, or a request in none is refused with what to send', async () => {
    const s = await asked();
    const accept = { move: 'accept', ...note('Yes.') };
    expect(await s.suggest('ADA-1', { ...accept, set: { work: 'ADA-2' } })).toContain('says the need');
    expect(await s.suggest('ADA-1', { ...accept, set: { need: NEED } })).toContain('name it once on the set');
    expect(await s.suggest('ADA-1', { ...accept, set: { need: NEED, work: 'ADA-2', new: { ...NEW, kind: s.kind } } })).toContain('one piece of work');
    expect(await s.suggest('ADA-1', { ...accept, set: { need: NEED, new: { ...NEW, kind: 'shop/none' } } })).toContain(s.kind);
    expect(await s.suggest('ADA-1', { ...accept, set: { with: 'ADA-2' } })).toContain('is in no set yet');
    // Suggested again apart, a request leaves its set.
    await s.suggest('ADA-1', { ...accept, set: { need: NEED, new: { ...NEW, kind: s.kind } } });
    await s.suggest('ADA-2', { ...accept, set: { with: 'ADA-1' } });
    await s.suggest('ADA-2', { move: 'decline', ...note('No.') });
    expect([(await s.setOn('ADA-1'))?.need, await s.setOn('ADA-2')]).toEqual([NEED, undefined]);
  });
});
