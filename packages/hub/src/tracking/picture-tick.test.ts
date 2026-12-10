/** A line about a screen is proved by a picture (VAN-3135): a `(picture)` line takes only a picture attached to the item, and the check waits until it has one. */
import { afterEach, describe, expect, test } from 'bun:test';
import { testApp, type TestApp } from '../testing.ts';
import { findItem } from './access.ts';
import { criteriaOf, evidenceText, lineHow, pictureSrc } from './criteria.ts';
import { bodyOf } from './read.ts';
import { tick } from './tick.ts';
import { attach, move, put } from './write.ts';
import { TEAM } from './footing-kit.ts';
import { runAction } from '../mcp/item-tools.ts';

const opened: TestApp[] = [];
afterEach(async () => {
  for (const t of opened.splice(0)) await t.ctx.db.close();
});

const BODY = '## Done when\n\n- Prices answer from the cache.\n- (picture) The price board shows the cached price.\n';
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const refused = (run: Promise<unknown>): Promise<string> => run.then(() => 'landed', (e: Error) => e.message);

async function building() {
  const t = await testApp();
  opened.push(t);
  const owner = await t.bearer('author');
  const ws = ((await t.json('/api/v1/workspaces', { headers: owner.headers })).body['workspaces'] as { slug: string }[])[0]!.slug;
  expect((await t.json(`/api/v1/workspaces/${ws}/documents`, { method: 'POST', headers: owner.headers, body: JSON.stringify({ yaml: TEAM }) })).status).toBe(201);
  const p = owner.principal;
  await put(t.ctx, p, { kind: 'TW', title: 'Cache the prices', owner: 'me', labels: { size: 'small' }, body: BODY }, 'p1');
  for (const to of ['shaping', 'ready', 'building']) await move(t.ctx, p, 'AUTH-1', { to }, to);
  return { t, p };
}

describe('a picture line', () => {
  test('reads as one, and a tick of it by anything but a picture is refused, as is a picture never attached or a file that is no picture', async () => {
    expect(lineHow('(picture) The board shows it.')).toEqual({ how: 'picture' });
    const { t, p } = await building();
    expect(await refused(tick(t.ctx, p, 'AUTH-1', { criterion: 2, check: 'I looked' }, 'k1'))).toContain('AUTH-1 criterion 2 is a picture line: tick it with a picture of it attached to the item (picture), never check I looked');
    expect(await refused(tick(t.ctx, p, 'AUTH-1', { criterion: 2, picture: 'board.png' }, 'k2'))).toContain('AUTH-1 has no file board.png; attach the picture first, in the same call as the tick');
    await attach(t.ctx, p, 'AUTH-1', { name: 'board.txt', contentType: 'text/plain', body: new TextEncoder().encode('a board') }, 'a1');
    expect(await refused(tick(t.ctx, p, 'AUTH-1', { criterion: 2, picture: 'board.txt' }, 'k3'))).toContain('board.txt on AUTH-1 is text/plain, not a picture');
  });

  test('the check waits on it: the ask is refused naming it until a picture ticks it, the tick shows the picture beside its line, and then proof passes the check', async () => {
    const { t, p } = await building();
    await tick(t.ctx, p, 'AUTH-1', { criterion: 1, check: 'bun test cache.test.ts: 6 pass' }, 'k1');
    expect(await refused(move(t.ctx, p, 'AUTH-1', { to: 'verifying', note: 'Built.' }, 'v1'))).toContain('2. (picture) The price board shows the cached price.');
    await attach(t.ctx, p, 'AUTH-1', { name: 'board.png', contentType: 'image/png', body: PNG }, 'a1');
    expect((await tick(t.ctx, p, 'AUTH-1', { criterion: 2, picture: 'board.png' }, 'k2')).line).toContain('AUTH-1 criterion 2 met (picture board.png)');
    const f = await findItem(t.ctx, p, 'AUTH-1');
    const line = criteriaOf(await bodyOf(t.ctx, f.item), f.item.ticks)[1]!;
    expect(evidenceText(line.tick!.evidence)).toBe('picture board.png');
    const file = (await t.ctx.db.query<{ id: string }>("select id from item_files where name = 'board.png'"))[0]!.id;
    expect(pictureSrc('AUTH-1', line.tick!.evidence)).toBe(`/api/v1/items/AUTH-1/files/${file}`);
    // Every line proved: the hub asks for the check, and proof passes it.
    expect(f.item.state).toBe('shipping');
  });

  test('a picture an agent attaches by its file, with no type given, is a picture by its name', async () => {
    const { t, p } = await building();
    await runAction(t.ctx, p, { item: 'AUTH-1', attach: { name: 'board.png', data: Buffer.from(PNG).toString('base64') } });
    expect((await t.ctx.db.query<{ content_type: string }>("select content_type from item_files where name = 'board.png'"))[0]!.content_type).toBe('image/png');
    expect((await tick(t.ctx, p, 'AUTH-1', { criterion: 2, picture: 'board.png' }, 'k1')).line).toContain('AUTH-1 criterion 2 met (picture board.png)');
  });

  test('a page an agent attaches by its file, with no type given, is a page by its name', async () => {
    const { t, p } = await building();
    const data = Buffer.from('<h1>Prices answer in under a second</h1>').toString('base64');
    await runAction(t.ctx, p, { item: 'AUTH-1', attach: { name: 'showcase.html', data } });
    await runAction(t.ctx, p, { item: 'AUTH-1', attach: { name: 'notes.html', data, contentType: 'text/plain' } });
    const types = await t.ctx.db.query<{ name: string; content_type: string }>("select name, content_type from item_files where name like '%.html' order by name");
    expect(types).toEqual([{ name: 'notes.html', content_type: 'text/plain' }, { name: 'showcase.html', content_type: 'text/html' }]);
  });
});
