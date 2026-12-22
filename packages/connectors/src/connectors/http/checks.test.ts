/** Named checks (VAN-3063): the http connector calls the estate's own service for each check the hub hands it, and passes or fails it on the value it reads. */
import { expect, test } from 'bun:test';
import type { FetchLike } from '../../connector.ts';
import { drain, fixtureContext, fixtureFetch } from '../../testing.ts';
import { httpConnector, HttpConfigSchema } from './http.ts';
import { checkUrl } from './checks.ts';

const base = { url: 'https://qa.example.test/api/', headers: { authorization: 'Bearer {{secret:qa-token}}' } };
const call = (item: string, path: string, over: Record<string, unknown> = {}) => ({ item, check: 'qa-signoff', path, method: 'GET' as const, read: '$.status', pass: ['passed'], timeout: 5, ...over });

test('each check the hub hands a run is called under the connector URL with its secrets, and passes only on a value it names', async () => {
  const f = fixtureFetch('', [
    { match: '/runs/SHOP-1', json: { status: 'passed' } },
    { match: '/runs/SHOP-2', json: { status: 'failed' } },
    { match: '/runs/SHOP-3', json: { other: 1 } },
    { match: '/runs/SHOP-4', status: 503, json: { error: 'down' } },
  ]);
  const config = httpConnector.withChecks!(HttpConfigSchema.parse(base), [call('SHOP-1', '/runs/SHOP-1'), call('SHOP-2', '/runs/SHOP-2'), call('SHOP-3', '/runs/SHOP-3'), call('SHOP-4', '/runs/SHOP-4')]);
  const batches = await drain(httpConnector.discover(fixtureContext(config, f.fetch, { 'qa-token': 'tok' })));
  expect(f.calls.map((c) => c.url)).toEqual(['https://qa.example.test/api/runs/SHOP-1', 'https://qa.example.test/api/runs/SHOP-2', 'https://qa.example.test/api/runs/SHOP-3', 'https://qa.example.test/api/runs/SHOP-4']);
  expect(f.calls[0]?.headers).toMatchObject({ authorization: 'Bearer tok' });
  // A connector that only answers checks reads no entities.
  expect(batches).toHaveLength(1);
  expect(batches[0]?.checks).toEqual([
    { item: 'SHOP-1', check: 'qa-signoff', pass: true, read: 'passed' },
    { item: 'SHOP-2', check: 'qa-signoff', pass: false, read: 'failed' },
    { item: 'SHOP-3', check: 'qa-signoff', pass: false, error: 'the answer has nothing at $.status', missing: true },
    { item: 'SHOP-4', check: 'qa-signoff', pass: false, error: 'the service answered 503' },
  ]);
});

test('a POST sends its body, a number passes against the value as written, and a call past its time fails the check', async () => {
  const f = fixtureFetch('', [{ match: '/gate', json: { score: 92 } }]);
  const config = httpConnector.withChecks!(HttpConfigSchema.parse(base), [call('SHOP-5', '/gate', { method: 'POST', body: { key: 'SHOP-5' }, read: '$.score', pass: [92] })]);
  const [batch] = await drain(httpConnector.discover(fixtureContext(config, f.fetch, { 'qa-token': 'tok' })));
  expect(f.calls[0]?.method).toBe('POST');
  expect(f.calls[0]?.body).toBe('{"key":"SHOP-5"}');
  expect(batch?.checks).toEqual([{ item: 'SHOP-5', check: 'qa-signoff', pass: true, read: '92' }]);

  const hangs: FetchLike = (_input, init) => new Promise((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(Object.assign(new Error('timed out'), { name: 'TimeoutError' }))));
  const slow = httpConnector.withChecks!(HttpConfigSchema.parse(base), [call('SHOP-6', '/slow', { timeout: 1 })]);
  const [late] = await drain(httpConnector.discover(fixtureContext(slow, hangs, { 'qa-token': 'tok' })));
  expect(late?.checks).toEqual([{ item: 'SHOP-6', check: 'qa-signoff', pass: false, error: 'no answer in 1 seconds' }]);
});

test('a check path goes under the connector URL however its slashes fall', () => {
  expect(checkUrl('https://qa.example.test/api/', '/runs/1')).toBe('https://qa.example.test/api/runs/1');
  expect(checkUrl('https://qa.example.test/api', 'runs/1')).toBe('https://qa.example.test/api/runs/1');
  expect(checkUrl('https://qa.example.test/api', undefined)).toBe('https://qa.example.test/api');
});
