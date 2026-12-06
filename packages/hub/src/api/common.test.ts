/** A refused body names what it takes: a key the route does not know is answered with the keys it does. */
import { describe, expect, test } from 'bun:test';
import { testApp } from '../testing.ts';

describe('a refused body', () => {
  test('a key the route does not know names the keys it takes', async () => {
    const t = await testApp();
    const me = await t.bearer('author');
    const res = await t.json('/api/v1/items', { method: 'PUT', headers: me.headers, body: JSON.stringify({ kind: 'PROP', title: 'Close 1 shipped items', proposal: { reason: 'shipped' } }) });
    expect(res.status).toBe(400);
    const issues = ((res.body['details'] as { issues: string[] }).issues).join('\n');
    expect(issues).toContain('unknown key proposal');
    expect(issues).toContain('the body takes');
    expect(issues).toContain('title');
    expect(issues).toContain('body');
  });
});
