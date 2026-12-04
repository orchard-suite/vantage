/** A text call with no address is told the call to make and what it sent in its place, so an agent mends its own read. */
import { describe, expect, test } from 'bun:test';
import { seeded } from '../jobs/fixture.ts';

describe('a text call with no address', () => {
  test('names the call to make and the names it sent', async () => {
    const { t, ada } = await seeded();
    const read = await t.json('/api/v1/text/read?addresses=sales%2Fplan', { headers: ada.headers });
    expect(read.status).toBe(400);
    expect(String(read.body['error'])).toBe('address is required: name the thing as ?address=, such as /api/v1/text/read?address=sales/plan; this call sent addresses');
    const list = await t.json('/api/v1/text/list', { headers: ada.headers });
    expect(String(list.body['error'])).toBe('address is required: name the thing as ?address=, such as /api/v1/text/list?address=sales/plan');
  });
});
