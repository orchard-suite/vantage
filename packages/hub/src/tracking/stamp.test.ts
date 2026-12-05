/** Start one like this (VAN-0007): a plan that worked is the template. A copy keeps what the plan says and nothing it lived through, its dates move with one anchor, it links back, and a space lists its starters where people add work. */
import { afterEach, describe, expect, test } from 'bun:test';
import { testApp, type TestApp } from '../testing.ts';
import { runAction } from '../mcp/item-tools.ts';
import { link, move, note, put } from './write.ts';
import { tick } from './tick.ts';
import { shiftOf } from './stamp.ts';

const opened: TestApp[] = [];
afterEach(async () => {
  for (const t of opened.splice(0)) await t.ctx.db.close();
});

const KINDS = [
  'title: Installs\nkind: { prefix: INST, name: Installs, base: roadmap-item, parts: [STEP] }\nviews: []\n',
  'title: Install steps\nkind: { prefix: STEP, name: Install steps, base: task }\nviews: []\n',
];

const BODY = 'A store takes orders on the new tills.\n\n## Done when\n\n- The tills take a card.\n- The staff can close the day.\n';

/** A store install that ran: an outcome with dated steps, one wait between them and one on work outside it, one step done with a note and a tick. */
async function world() {
  const t = await testApp();
  opened.push(t);
  const ada = await t.bearer('ada');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string; kind: string }[]).find((w) => w.kind === 'personal')!;
  for (const yaml of KINDS) expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  const p = ada.principal;
  await put(t.ctx, p, { kind: 'INST', title: 'Install the tills at the north store', owner: 'me', body: BODY, labels: { start: '2026-01-05', end: '2026-01-30', horizon: 'now' } }, 'i1');
  await put(t.ctx, p, { kind: 'STEP', title: 'Order the tills', owner: 'me', parent: 'INST-1', labels: { due: '2026-01-09' }, body: 'Two tills.\n\n## Done when\n\n- The order is placed.\n' }, 's1');
  await put(t.ctx, p, { kind: 'STEP', title: 'Train the staff', owner: 'me', parent: 'INST-1', labels: { due: '2026-01-23' } }, 's2');
  await put(t.ctx, p, { kind: 'STEP', title: 'Book the electrician', owner: 'me' }, 'outside');
  await link(t.ctx, p, 'STEP-2', { rel: 'waits-on', target: 'STEP-1' }, 'w1');
  await link(t.ctx, p, 'STEP-2', { rel: 'waits-on', target: 'STEP-3' }, 'w2');
  await move(t.ctx, p, 'STEP-1', { to: 'doing' }, 'm1');
  await note(t.ctx, p, 'STEP-1', 'The supplier was late.', 'n1');
  await tick(t.ctx, p, 'STEP-1', { criterion: 1, note: 'Placed by phone.' }, 't1');
  const batch = (actions: unknown[]) => t.json('/api/v1/items/batch', { method: 'POST', headers: ada.headers, body: JSON.stringify({ actions }) });
  const get = async (key: string) => (await t.json(`/api/v1/items?keys=${key}`, { headers: ada.headers })).body['items'] as { card: Record<string, unknown> }[];
  return { t, p, ada, ws, batch, get };
}

describe('Start one like this', () => {
  test('copies the plan as new work: what it says, its own waits, and owners; no history, notes, ticks, proof, or state; every date moves with the anchor', async () => {
    const { t, p, ws, batch } = await world();
    const r = await batch([{ verb: 'stamp', item: 'INST-1', key: 'k1', start: '2026-03-02', title: 'Install the tills at the south store' }]);
    const line = (r.body['results'] as { status: string; key: string; line: string }[])[0]!;
    expect(line).toMatchObject({ status: 'done', key: 'INST-2' });
    expect(line.line).toBe('INST-2 is a new plan like INST-1, with 2 parts: STEP-4, STEP-5; its dates moved 56 days, so it starts 2026-03-02');
    const rows = await t.ctx.db.query<{ key: string; title: string; state: string; labels: Record<string, string>; owner_id: string; notes: number; ticks: unknown[]; body: string | null }>(
      "select i.key, i.title, i.state, i.labels, i.owner_id, i.notes, i.ticks, b.text as body from items i left join item_bodies b on b.id = i.body_id where i.key in ('INST-2', 'STEP-4', 'STEP-5') order by i.key",
    );
    expect(rows.map((x) => [x.key, x.title, x.state, x.labels['start'] ?? x.labels['due'], x.labels['end'] ?? null, x.notes, x.ticks.length])).toEqual([
      ['INST-2', 'Install the tills at the south store', 'planned', '2026-03-02', '2026-03-27', 0, 0],
      ['STEP-4', 'Order the tills', 'todo', '2026-03-06', null, 0, 0],
      ['STEP-5', 'Train the staff', 'todo', '2026-03-20', null, 0, 0],
    ]);
    expect(rows.every((x) => x.owner_id === p.userId)).toBe(true);
    expect([rows[0]!.body, rows[1]!.body]).toEqual([BODY, 'Two tills.\n\n## Done when\n\n- The order is placed.\n']);
    expect(rows[0]!.labels['horizon']).toBe('now');
    // The copy hangs together on its own: parts under it, its own wait kept, the wait on outside work left behind, and a link back.
    const links = await t.ctx.db.query<{ key: string; rel: string; target: string }>("select i.key, l.rel, t.key as target from item_links l join items i on i.id = l.item_id join item_rows t on t.id = l.target where i.key in ('INST-2', 'STEP-4', 'STEP-5') order by i.key, l.rel, t.key");
    expect(links.map((l) => `${l.key} ${l.rel} ${l.target}`)).toEqual(['INST-2 came-from INST-1', 'STEP-4 came-from STEP-1', 'STEP-4 part-of INST-2', 'STEP-5 came-from STEP-2', 'STEP-5 part-of INST-2', 'STEP-5 waits-on STEP-4']);
    // Sent twice, it makes nothing twice.
    expect(((await batch([{ verb: 'stamp', item: 'INST-1', key: 'k1', start: '2026-03-02' }])).body['results'] as { key: string }[])[0]!.key).toBe('INST-2');
    // The page of the new plan says where it came from.
    expect(await (await t.app.request(`/w/${ws.slug}/work/INST-2`, { headers: (await t.bearer('ada')).headers })).text()).toContain('INST-1');
  });

  test('an end anchor moves the latest date; no anchor keeps every date; one item action, its answer within its limit', async () => {
    const { t, p, batch } = await world();
    for (let i = 0; i < 21; i++) await put(t.ctx, p, { kind: 'STEP', title: `Check till ${i + 1}`, owner: 'me', parent: 'INST-1' }, `c${i}`);
    const a = await runAction(t.ctx, { ...p, surface: 'mcp' }, { item: 'INST-1', stamp: { end: '2026-02-27' }, key: 'agent-1' });
    expect(a.key).toBe('INST-2');
    expect(a.line).toContain('INST-2 is a new plan like INST-1, with 23 parts: ');
    expect(a.line).toContain(', and 3 more (vantage_read INST-2#parts lists them); its dates moved 28 days, so it ends 2026-02-27');
    expect(a.line.length).toBeLessThan(600);
    const plain = ((await batch([{ verb: 'stamp', item: 'INST-1', key: 'k2' }])).body['results'] as { key: string; line: string }[])[0]!;
    expect(plain.line).not.toContain('moved');
    const labels = (await t.ctx.db.query<{ labels: Record<string, string> }>('select labels from items where key = $1', [plain.key]))[0]!.labels;
    expect([labels['start'], labels['end']]).toEqual(['2026-01-05', '2026-01-30']);
  });

  test('refuses an item with no parts, two anchors, and a reader who does not write the space', async () => {
    const { t, batch } = await world();
    const refused = (await batch([{ verb: 'stamp', item: 'STEP-3', key: 'r1' }, { verb: 'stamp', item: 'INST-1', key: 'r2', start: '2026-03-02', end: '2026-03-30' }])).body['results'] as { status: string; line: string }[];
    expect(refused.map((r) => r.status)).toEqual(['refused', 'refused']);
    expect(refused[0]!.line).toContain('STEP-3 has no parts');
    expect(refused[1]!.line).toContain('name one anchor');
    const ben = await t.bearer('ben');
    const r = await t.json('/api/v1/items/batch', { method: 'POST', headers: ben.headers, body: JSON.stringify({ actions: [{ verb: 'stamp', item: 'INST-1', key: 'b1' }] }) });
    expect((r.body['results'] as { status: string }[])[0]!.status).toBe('refused');
  });

  test('the dates move by whole days from the anchor', () => {
    expect([shiftOf(['2026-01-30', '2026-01-05'], { start: '2026-01-12' }), shiftOf(['2026-01-30', '2026-01-05'], { end: '2026-01-29' }), shiftOf([], { start: '2026-01-12' }), shiftOf(['2026-01-05'], {})]).toEqual([7, -1, 0, 0]);
  });
});

describe('a starter', () => {
  test('a space marks a plan as a starter; it is listed where people add work and opens Start one like this', async () => {
    const { t, ada, ws, batch } = await world();
    const page = async (path: string) => (await t.app.request(path, { headers: ada.headers })).text();
    const before = await page(`/w/${ws.slug}/work/INST-1`);
    expect(before).toContain('<form class="work-stamp" data-item="INST-1"');
    expect(before).toContain('List it as a starter');
    expect(((await batch([{ verb: 'starter', item: 'INST-1', on: true, key: 's1' }])).body['results'] as { line: string }[])[0]!.line).toContain('INST-1 is a starter');
    expect(await page(`/w/${ws.slug}/work/INST-1`)).toContain('Stop listing it as a starter');
    const data = JSON.parse(/<script type="application\/json" id="create-data">([\s\S]*?)<\/script>/.exec(await page('/'))![1]!) as { spaces: { slug: string; starters: { key: string; title: string }[] }[] };
    expect(data.spaces.find((s) => s.slug === ws.slug)!.starters).toEqual([{ key: 'INST-1', title: 'Install the tills at the north store' }]);
    // A step with no parts is no plan to start from.
    expect(((await batch([{ verb: 'starter', item: 'STEP-3', on: true, key: 's2' }])).body['results'] as { status: string }[])[0]!.status).toBe('refused');
    await batch([{ verb: 'starter', item: 'INST-1', on: false, key: 's3' }]);
    expect(await page(`/w/${ws.slug}/work/INST-1`)).toContain('List it as a starter');
  });
});
