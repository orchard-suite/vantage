/** A job proposes a person's decision on a request, with its values and its analysis; the Desk card shows them filled in, and one press sends them (VANR-391, VAN-3134). */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { PAGE_HEADER } from '../web/app-paths.ts';
import type { PageModel } from '../web/app-page.ts';
import type { DeskModel } from '../web/desk-model.ts';
import { needsBatch, type StageView } from '../web/desk-stage-model.ts';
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
