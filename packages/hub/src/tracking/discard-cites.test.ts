/**
 * A citation of a discarded item (VAN-3109): a record or a document that
 * names its key is history, stays as written, and never blocks a discard.
 * The dry run names them, matched by the whole key only, and wherever the
 * key is drawn it reads as its pointer and opens the item that replaced it.
 */
import { describe, expect, test } from 'bun:test';
import { SAMPLE_YAML } from '../testing.ts';
import { linkKeys, linksFor, unlinkKeys } from '../text/links.ts';
import { bodyHtml } from '../web/decisions-page.ts';
import { put, move } from './write.ts';
import { discard } from './discard.ts';
import { runCommand } from './command.ts';
import { findItem } from './access.ts';
import { refusal, world } from './discard-test-kit.ts';

type World = Awaited<ReturnType<typeof world>>;

/** A document with one page, indexed as a draw indexes it: its name, its YAML's words, and its page. */
async function page(w: World, name: string, words: string): Promise<void> {
  const yaml = `${SAMPLE_YAML}  - id: day\n    kind: doc\n    title: Day\n    file: pages/day.md\n`;
  const r = await w.t.json(`/api/v1/workspaces/${w.mine}/documents`, { method: 'POST', headers: w.ada.headers, body: JSON.stringify({ name, yaml, pages: { 'pages/day.md': `## Day\n\n${words}\n` } }) });
  expect(r.status).toBe(201);
  await w.t.ctx.db.query("update documents set search = to_tsvector('english', $2) where name = $1", [name, `${name} ${words}`]);
}

/** A decision record whose context names keys as history. */
async function record(w: World, context: string): Promise<string> {
  expect((await w.t.json(`/api/v1/workspaces/${w.mine}/registries`, { method: 'POST', headers: w.ada.headers, body: JSON.stringify({ prefix: 'GOAL', name: 'Goal decisions' }) })).status).toBe(201);
  const r = await w.t.json('/api/v1/registries/GOAL/decisions', { method: 'POST', headers: w.ada.headers, body: JSON.stringify({ title: 'One goal list', category: 2, deciders: ['ada@example.com'], decidedOn: '2026-11-01', context, decision: 'Goals live in one kind.', consequences: 'One list.' }) });
  expect(r.status).toBe(201);
  return (r.body['decision'] as { ref: string }).ref;
}

describe('a citation of a discarded item (VAN-3109)', () => {
  test('a record and a page that cite it never block it; the dry run names them', async () => {
    const w = await world();
    const ref = await record(w, 'The goals moved from PER-3 to PER-1.');
    await page(w, 'Day pages', 'Moved PER-3 into PER-1 today.');
    const dry = await discard(w.t.ctx, w.a, 'PER-3', { note: 'A copy.', to: 'PER-1', dryRun: true }, 'x1');
    expect(dry.line).toContain(`these cite it, stay as written, and read "PER-3 (discarded, see PER-1)": ${ref}, `);
    expect(dry.line).toContain('/day-pages');
    expect(dry.line).toEndWith('Nothing blocks it');
    expect((await discard(w.t.ctx, w.a, 'PER-3', { note: 'A copy.', to: 'PER-1' }, 'd1')).line).toBe('PER-3 discarded; see PER-1');
  });

  test('only the whole key is a citation: BR-CFG-001 never cites CFG-1', async () => {
    const w = await world();
    expect((await w.t.json(`/api/v1/workspaces/${w.mine}/documents`, { method: 'POST', headers: w.ada.headers, body: JSON.stringify({ yaml: 'title: Config\nkind: { prefix: CFG, name: Config, base: work-item }\nviews: []\n' }) })).status).toBe(201);
    for (const n of [1, 2]) await put(w.t.ctx, w.a, { kind: 'CFG', title: `Setting ${n}`, owner: 'me' }, `c${n}`);
    await move(w.t.ctx, w.a, 'CFG-1', { to: 'dropped', note: 'Made twice.' }, 'v1');
    await page(w, 'Requirements', 'BR-CFG-001 to BR-CFG-011 hold the settings; CFG-11 and CFG-10 come later.');
    const dry = await discard(w.t.ctx, w.a, 'CFG-1', { note: 'Made twice.', to: 'CFG-2', dryRun: true }, 'x1');
    expect(dry.line).not.toContain('cite');
    expect(dry.line).toEndWith('Nothing blocks it');
  });

  test('a cited discarded key reads as its pointer and opens the item that replaced it', async () => {
    const w = await world();
    await discard(w.t.ctx, w.a, 'PER-3', { note: 'A copy.', to: 'PER-1' }, 'd1');
    await discard(w.t.ctx, w.a, 'PER-4', { note: 'A copy.' }, 'd2');
    const links = await linksFor(w.t.ctx, w.a, ['PER-1', 'PER-3', 'PER-4']);
    const one = links.get('PER-1')!.url;
    expect(links.get('PER-3')).toMatchObject({ kind: 'item', url: one, aside: 'discarded, see PER-1' });
    expect(links.get('PER-4')).toMatchObject({ aside: 'discarded' });
    expect(links.get('PER-4')!.url).toEndWith('/work/PER-4');
    // A page or a record's body.
    const html = bodyHtml('x', 'Moved from PER-3 to PER-1, and [[item:PER-3]] and [the copy](item:PER-3) with it.', links);
    expect(html).toContain(`href="${one}" title="PER-3 discarded, see PER-1">PER-3 (discarded, see PER-1)</a> to`);
    expect(html).toContain('>PER-3 (discarded, see PER-1)</a> and');
    expect(html).toContain('>the copy (discarded, see PER-1)</a> with it');
    // An answer to an agent, and the hub's own line, which says it already.
    const said = linkKeys('Moved from PER-3 to PER-1.', links);
    expect(said).toBe(`Moved from [PER-3 (discarded, see PER-1)](${one}) to [PER-1 (Learn Go)](${one}).`);
    expect(unlinkKeys(said)).toBe('Moved from PER-3 to PER-1.');
    expect(linkKeys('PER-3 is discarded: it was a copy.', links)).toBe(`[PER-3](${one}) is discarded: it was a copy.`);
    // The viewer asks the same of the hub.
    const viewer = await w.t.json('/api/v1/links?keys=PER-3', { headers: w.ada.headers });
    expect((viewer.body['links'] as Record<string, { aside: string; url: string }>)['PER-3']).toMatchObject({ aside: 'discarded, see PER-1', url: one });
  });

  test('a batch and a command restore, the command on a query that names the discarded', async () => {
    const w = await world();
    const batch = (actions: unknown[]) => w.t.json('/api/v1/items/batch', { method: 'POST', headers: w.ada.headers, body: JSON.stringify({ actions }) });
    const done = await batch([
      { verb: 'discard', item: 'PER-3', key: 'b1', note: 'A copy.', to: 'PER-1' },
      { verb: 'discard', item: 'PER-4', key: 'b2', note: 'A copy.' },
    ]);
    expect((done.body['results'] as { line: string }[]).map((r) => r.line)).toEqual(['PER-3 discarded; see PER-1', 'PER-4 discarded']);
    const back = await batch([{ verb: 'restore', item: 'PER-3', key: 'b3', note: 'It was real.' }]);
    expect((back.body['results'] as { line: string }[]).map((r) => r.line)).toEqual(['PER-3 restored; it is dropped, as it was']);
    expect((await refusal(runCommand(w.t.ctx, w.a, '-is: discarded kind: PER | restore', 'c0'))).message).toContain('never negated');
    expect((await refusal(runCommand(w.t.ctx, w.a, 'is: discarded | restore label: weight=1', 'c1'))).message).toContain('a restore stands alone');
    const r = await runCommand(w.t.ctx, w.a, 'is: discarded kind: PER | restore note: "It was real."', 'c2');
    expect(r.lines).toEqual(['PER-4 restored; it is dropped, as it was']);
    expect((await findItem(w.t.ctx, w.a, 'PER-4')).item.title).toBe('Speak once');
    expect((await runCommand(w.t.ctx, w.a, 'is: discarded | restore', 'c3')).total).toBe(0);
  });
});
