import { expect, test } from 'bun:test';
import { bare, SAMPLE_YAML, settleModels } from '../testing.ts';

/**
 * Each page's statement budget (VAN-3123 point 6): how many statements one
 * request of the page may send. A page over its budget fails here; lower a
 * budget when a page needs fewer. The rail's Desk count reads the reader's
 * snoozes on every page, one statement (VAN-3141); the item page reads its own.
 * The frame reads which agent starts on each kind the reader writes, so New
 * offers a hand-over only where one will, one statement (VAN-5043).
 * The item page reads how the item weighs against its program's lines, one
 * statement (VAN-3151), and what Start offers its owner, one statement
 * (ORC-1025), and which open order holds it, one statement (VANW-2145).
 * An item not yet started reads its path (VAN-3182), since its card says
 * whether it can start (VAN-5017): the lines with a start limit, then its
 * items and their waits, a statement for each step outward. Work under way
 * with nothing before it reads none.
 * Today reads the dashboards its tabs name, its own and its spaces', one
 * statement (VAN-5058), and those a bundle shares with the reader from a
 * space they are not in, one more (VAN-5079); a space's page reads its own, for its tabs and
 * its Overview, one statement (VAN-5059 point 12). The frame reads what
 * applies to the reader, one statement, and the estate's words for empty
 * spots, which a page that reads no other organization setting pays for
 * with one more (VAN-5066). Every page reads which scopes the reader
 * stewards, so a steward reads the goals under them, one statement (VAN-5066).
 * An item's page reads which waiting decisions hold it, one statement (VAN-0025).
 * Every page reads the reader's Recent, one statement, and the page of a
 * work item, a record, or a document keeps the visit, one more (VAN-5075).
 * Every page reads which of the reader's journals have today's page, one
 * statement, and Today's journal reads the reader's day, one more (VAN-5080).
 * An item's page reads the conversations that work it now, one statement (VAN-5085).
 * A piece of work's page reads who asked for it, one statement (VAN-3211).
 * A space's Overview reads the edition of the standard that binds it, for
 * its library line, one statement (VAN-5059 point 12).
 */
const BUDGETS: Record<string, number> = {
  '/': 36,
  '/w/beacon': 46,
  '/w/beacon/work/BCN-1': 73,
  '/w/beacon/work/BCN-2': 76,
  '/w/beacon/beacon-map': 33,
};

test('each page sends no more statements than its budget, and none twice', async () => {
  const t = await bare();
  const ada = await t.bearer('ada', { admin: true });
  const send = (method: string, path: string, body: unknown) => t.json(`/api/v1${path}`, { method, headers: { 'idempotency-key': crypto.randomUUID(), ...ada.headers }, body: JSON.stringify(body) });
  await send('POST', '/workspaces', { name: 'Beacon' });
  await send('POST', '/workspaces/beacon/documents', { name: 'Beacon roadmap kind', yaml: 'title: Beacon roadmap\nkind: { prefix: BCN, name: Beacon roadmap, base: work-item }\nviews: []\n' });
  for (let i = 0; i < 5; i++) await send('PUT', '/items', { kind: 'BCN', title: `Item ${i}`, owner: 'ada@example.com' });
  // BCN-2 waits on BCN-3, so its page reads its path (VAN-3182).
  await send('POST', '/items/BCN-2/links', { rel: 'waits-on', target: 'BCN-3' });
  await send('POST', '/workspaces/beacon/documents', { name: 'Beacon map', yaml: SAMPLE_YAML });
  await send('POST', '/workspaces/beacon/registries', { prefix: 'BEA', name: 'Beacon decisions' });
  // The first read of the Desk asks the worker for the reader's row.
  await t.app.request('/', { headers: ada.headers });
  await settleModels(t.ctx);
  const db = t.ctx.db;
  let sent: { text: string; params: string }[] = [];
  const counted = { ...db, query: ((text: string, params?: readonly unknown[]) => (sent.push({ text, params: JSON.stringify(params ?? []) }), db.query(text, params))) as typeof db.query };
  Object.assign(t.ctx, { db: counted, dbRead: counted });
  const over: string[] = [];
  for (const [path, budget] of Object.entries(BUDGETS)) {
    sent = [];
    const r = await t.app.request(path, { headers: ada.headers });
    await r.text();
    expect(r.status).toBe(200);
    if (sent.length > budget) over.push(`${path}: ${sent.length} statements, budget ${budget}`);
    const twice = [...new Set(sent.map((s) => `${s.text}\n${s.params}`))].length;
    if (twice < sent.length) over.push(`${path}: ${sent.length - twice} statements sent again with the same values`);
  }
  expect(over).toEqual([]);
});
