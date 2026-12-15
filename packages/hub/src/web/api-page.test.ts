import { describe, expect, test } from 'bun:test';
import { bare } from '../testing.ts';

describe('api page', () => {
  test('asks for sign in', async () => {
    const t = await bare();
    expect((await t.app.request('/api')).status).toBe(401);
  });
});
