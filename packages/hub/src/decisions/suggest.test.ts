/** A suggested ruling on a waiting record (VAN-3158): it changes nothing, its ruler's card leads with it, and a revision or a ruling ends it. */
import { describe, expect, test } from 'bun:test';
import { HttpError } from '../http.ts';
import { runAction } from '../mcp/item-tools.ts';
import { readDecision } from './read.ts';
import { grant, seeded } from './test-kit.ts';
import { recordText } from '../text/record-text.ts';

async function hub() {
  const s = await seeded();
  const bob = await s.t.bearer('bob');
  await s.t.ctx.db.query("update users set display_name = 'Bob Example' where id = $1", [bob.principal.userId]);
  await grant(s.t, s.ws.id, bob.principal.userId, 'viewer');
  const proposed = await s.create({ status: 'proposed', deciders: ['bob example'] });
  return { ...s, bob, proposed };
}

const WHY = 'Decline: the store it names closed, and SHOP-2001 already covers the rest.';

describe('a suggested ruling', () => {
  test('through the item tool or the REST door, it changes nothing and shows on the record; a reader may not make one', async () => {
    const s = await hub();
    const r = await runAction(s.t.ctx, s.me.principal, { item: s.proposed.ref, suggest: { move: 'declined', values: { note: WHY } } });
    expect(r.line).toContain(`suggested declining ${s.proposed.ref}; it changes nothing`);
    const d = await readDecision(s.t.ctx, s.bob.principal, s.proposed.ref);
    expect(d.status).toBe('proposed');
    expect(d.waitsOn?.suggested).toMatchObject({ ruling: 'decline', note: WHY });
    expect(recordText(d)).toContain('suggested:');
    // The REST door takes one from an author and refuses a reader.
    const said = await s.t.json(`/api/v1/decisions/${s.proposed.ref}/suggest`, { method: 'POST', headers: s.me.headers, body: JSON.stringify({ ruling: 'accept', note: 'It matches the code.' }) });
    expect(said.status).toBe(200);
    expect((await readDecision(s.t.ctx, s.bob.principal, s.proposed.ref)).waitsOn?.suggested?.ruling).toBe('accept');
    const refused = await s.t.json(`/api/v1/decisions/${s.proposed.ref}/suggest`, { method: 'POST', headers: s.bob.headers, body: JSON.stringify({ ruling: 'accept', note: 'Fine.' }) });
    expect(refused.status).toBe(403);
  });

  test('a new revision drops it, a ruling ends it, and one with no note or on a settled record is refused', async () => {
    const s = await hub();
    // A suggestion says why.
    const bare = await runAction(s.t.ctx, s.me.principal, { item: s.proposed.ref, suggest: { move: 'declined' } }).catch((e: unknown) => e);
    expect((bare as HttpError).message).toContain('a suggested ruling says why');
    await runAction(s.t.ctx, s.me.principal, { item: s.proposed.ref, suggest: { move: 'declined', values: { note: WHY } } });
    expect((await s.t.json(`/api/v1/decisions/${s.proposed.ref}`, { method: 'PATCH', headers: s.me.headers, body: JSON.stringify({ decision: 'Only the Shop API writes orders, through one queue.' }) })).status).toBe(200);
    expect((await readDecision(s.t.ctx, s.bob.principal, s.proposed.ref)).waitsOn?.suggested).toBeUndefined();
    await runAction(s.t.ctx, s.me.principal, { item: s.proposed.ref, suggest: { move: 'accept', values: { note: 'It reads right now.' } } });
    await runAction(s.t.ctx, s.bob.principal, { item: s.proposed.ref, accept: true });
    const d = await readDecision(s.t.ctx, s.bob.principal, s.proposed.ref);
    expect(d.status).toBe('accepted');
    expect(d.waitsOn).toBeNull();
    // A suggestion needs a record that waits.
    const settled = await s.create();
    const late = await runAction(s.t.ctx, s.me.principal, { item: settled.ref, suggest: { move: 'declined', values: { note: WHY } } }).catch((e: unknown) => e);
    expect((late as HttpError).status).toBe(409);
  });
});
