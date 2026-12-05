import { describe, expect, test } from 'bun:test';
import { bundleCommand, bundleRequest } from './bundle.ts';

describe('vantage bundle', () => {
  test('a steward pulls, darkens, and goes back through the bundle verb', async () => {
    expect(bundleRequest(['pull', 'guides', 'shop/guide/pages/x.md'], {})).toEqual({ path: '/bundles/guides', body: { act: 'pull', address: 'shop/guide/pages/x.md' } });
    expect(bundleRequest(['back', 'guides'], { manifest: 'm1', site: 's1' })).toEqual({ path: '/bundles/guides', body: { act: 'back', manifest: 'm1', site: 's1' } });
    expect(() => bundleRequest(['pull', 'guides'], {})).toThrow('pull needs an address');
    expect(() => bundleRequest(['dark'], {})).toThrow('an act and a bundle');
  });

  test('answers what the hub says', async () => {
    const calls: unknown[] = [];
    const rest = async (method: string, path: string, body?: unknown): Promise<Response> => {
      calls.push([method, path, body]);
      return method === 'GET' ? new Response('the bundle') : Response.json({ message: 'pulled shop/map' });
    };
    expect(await bundleCommand(rest, ['pull', 'guides', 'shop/map'], {})).toBe('pulled shop/map');
    expect(await bundleCommand(rest, ['show', 'guides'], {})).toBe('the bundle');
    expect(calls).toEqual([['POST', '/bundles/guides', { act: 'pull', address: 'shop/map' }], ['GET', '/bundles/guides', undefined]]);
  });
});
