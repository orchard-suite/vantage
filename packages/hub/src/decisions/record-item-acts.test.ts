/** vantage_item with a decision record as its item: a note alone is a comment on the record, and an item's act is refused with what a record takes (VAN-3022, VAN-3069). */
import { describe, expect, test } from 'bun:test';
import { HttpError } from '../http.ts';
import { runAction } from '../mcp/item-tools.ts';
import { seeded } from './test-kit.ts';

describe('a decision record as the item', () => {
  test('a note alone lands as a comment on the record', async () => {
    const s = await seeded();
    const d = await s.create({ status: 'proposed' });
    const r = await runAction(s.t.ctx, s.me.principal, { item: d.ref, note: 'Ready to decline: the store it names is gone.' });
    expect(r.line).toContain(`${d.ref} has your note as comment`);
    expect(r.line).toContain(`/decisions/${d.ref}#comments`);
    const said = await s.t.json(`/api/v1/decisions/${d.ref}/comments`, { headers: s.me.headers });
    expect(JSON.stringify(said.body)).toContain('Ready to decline: the store it names is gone.');
  });

  test('a suggestion is refused with what a record takes, not as a missing item', async () => {
    const s = await seeded();
    const d = await s.create({ status: 'proposed' });
    const refused = await runAction(s.t.ctx, s.me.principal, { item: d.ref, suggest: { move: 'declined' } }).catch((e: unknown) => e);
    expect(refused).toBeInstanceOf(HttpError);
    expect((refused as HttpError).status).toBe(400);
    expect((refused as HttpError).message).toContain(`${d.ref} is a decision record, not an item: vantage_item takes accept: true, move declined with a note, or a note alone`);
  });
});
