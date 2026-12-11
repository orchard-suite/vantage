/** A suggested ruling on a waiting record (VAN-3158): it changes nothing, its ruler's card leads with it, and a revision or a ruling ends it. */
import { describe, expect, test } from 'bun:test';
import { HttpError } from '../http.ts';
import { runAction } from '../mcp/item-tools.ts';
import { PAGE_HEADER } from '../web/app-paths.ts';
import type { PageModel } from '../web/app-page.ts';
import { readDecision } from './read.ts';
import { grant, seeded } from './test-kit.ts';
import { recordText } from '../text/record-text.ts';

async function hub() {
  const s = await seeded();
  const bob = await s.t.bearer('bob');
  await s.t.ctx.db.query("update users set display_name = 'Bob Example' where id = $1", [bob.principal.userId]);
  await grant(s.t, s.ws.id, bob.principal.userId, 'viewer');
  const proposed = await s.create({ status: 'proposed', deciders: ['bob example'] });
  const card = async () => {
    const m = (await (await s.t.app.request(`/inbox?open=${encodeURIComponent(`record:${proposed.ref}`)}`, { headers: { ...bob.headers, [PAGE_HEADER]: '1' } })).json()) as PageModel;
    if (m.view.kind !== 'desk' || !('stage' in m.view.stage)) throw new Error('no card');
    return m.view.stage.stage;
  };
  return { ...s, bob, proposed, card };
}

const WHY = 'Decline: the store it names closed, and SHOP-2001 already covers the rest.';

describe('a suggested ruling', () => {
  test('through the item tool, it changes nothing and shows on the record and its text', async () => {
    const s = await hub();
    const r = await runAction(s.t.ctx, s.me.principal, { item: s.proposed.ref, suggest: { move: 'declined', values: { note: WHY } } });
    expect(r.line).toContain(`suggested declining ${s.proposed.ref}; it changes nothing`);
    const d = await readDecision(s.t.ctx, s.bob.principal, s.proposed.ref);
    expect(d.status).toBe('proposed');
    expect(d.waitsOn?.suggested).toMatchObject({ ruling: 'decline', note: WHY });
    expect(recordText(d)).toContain('suggested:');
  });

  test("the ruler's card leads with the picked act and its note filled in", async () => {
    const s = await hub();
    const before = await s.card();
    expect(before.acts.map((a) => a.label)).toEqual(['Accept', 'Decline with a note']);
    await runAction(s.t.ctx, s.me.principal, { item: s.proposed.ref, suggest: { move: 'declined', values: { note: WHY } } });
    const after = await s.card();
    expect(after.acts.map((a) => a.label)).toEqual(['Decline with a note', 'Accept']);
    expect(after.acts[0]).toMatchObject({ primary: true, needs: { suggestion: { note: WHY } } });
    expect(after.acts[1]!.primary).toBeUndefined();
  });

  test('the REST door takes it from an author and refuses a reader', async () => {
    const s = await hub();
    const said = await s.t.json(`/api/v1/decisions/${s.proposed.ref}/suggest`, { method: 'POST', headers: s.me.headers, body: JSON.stringify({ ruling: 'accept', note: 'It matches the code.' }) });
    expect(said.status).toBe(200);
    expect((await readDecision(s.t.ctx, s.bob.principal, s.proposed.ref)).waitsOn?.suggested?.ruling).toBe('accept');
    const refused = await s.t.json(`/api/v1/decisions/${s.proposed.ref}/suggest`, { method: 'POST', headers: s.bob.headers, body: JSON.stringify({ ruling: 'accept', note: 'Fine.' }) });
    expect(refused.status).toBe(403);
  });

  test('a new revision drops it, and a ruling ends it', async () => {
    const s = await hub();
    await runAction(s.t.ctx, s.me.principal, { item: s.proposed.ref, suggest: { move: 'declined', values: { note: WHY } } });
    expect((await s.t.json(`/api/v1/decisions/${s.proposed.ref}`, { method: 'PATCH', headers: s.me.headers, body: JSON.stringify({ decision: 'Only the Shop API writes orders, through one queue.' }) })).status).toBe(200);
    expect((await readDecision(s.t.ctx, s.bob.principal, s.proposed.ref)).waitsOn?.suggested).toBeUndefined();
    await runAction(s.t.ctx, s.me.principal, { item: s.proposed.ref, suggest: { move: 'accept', values: { note: 'It reads right now.' } } });
    await runAction(s.t.ctx, s.bob.principal, { item: s.proposed.ref, accept: true });
    const d = await readDecision(s.t.ctx, s.bob.principal, s.proposed.ref);
    expect(d.status).toBe('accepted');
    expect(d.waitsOn).toBeNull();
  });

  test('a suggestion needs a note and a record that waits', async () => {
    const s = await hub();
    const bare = await runAction(s.t.ctx, s.me.principal, { item: s.proposed.ref, suggest: { move: 'declined' } }).catch((e: unknown) => e);
    expect((bare as HttpError).message).toContain('a suggested ruling says why');
    const settled = await s.create();
    const late = await runAction(s.t.ctx, s.me.principal, { item: settled.ref, suggest: { move: 'declined', values: { note: WHY } } }).catch((e: unknown) => e);
    expect((late as HttpError).status).toBe(409);
  });
});
