/** The vault holds a typed secret for one reader: a secret nobody was given the read of is never kept, and one that ends leaves nothing behind. */
import { describe, expect, test } from 'bun:test';
import { silentLogger } from '../log.ts';
import { azureDrop, SECRETS_USER, vaultProblem } from './azure.ts';

const PLACE = { url: 'https://acme-drop.vault.azure.net', id: '/subscriptions/00000000-0000-0000-0000-00000000000a/resourceGroups/shop/providers/Microsoft.KeyVault/vaults/acme-drop' };

function vault(answer: (method: string, url: string) => number) {
  const calls: { method: string; url: string; scope: string; body: unknown }[] = [];
  const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
    const status = answer(init?.method ?? 'GET', String(url));
    calls.push({ method: init?.method ?? 'GET', url: String(url).split('?')[0]!, scope: String((init?.headers as Record<string, string>)['authorization']).replace('Bearer ', ''), body: init?.body ? JSON.parse(String(init.body)) : undefined });
    return new Response(status === 204 ? null : '{}', { status });
  }) as typeof fetch;
  return { calls, drop: azureDrop({ ...PLACE, token: async (scope) => scope, fetch: fetchImpl, log: silentLogger, uuid: () => 'a1' }) };
}

describe('a typed secret in a key vault', () => {
  const access = `${PLACE.id}/secrets/drop-1/providers/Microsoft.Authorization/roleAssignments/a1`;

  test('only its reader is given the read, on that one secret, and it says when it ends', async () => {
    const { calls, drop } = vault(() => 200);
    const kept = await drop.put({ name: 'drop-1', value: 'tok', reader: 'oid-ada', expires: new Date('2026-01-01T01:00:00Z') });
    expect(kept).toMatchObject({ ref: `${PLACE.url}/secrets/drop-1`, access });
    expect(kept.how).not.toContain('tok');
    expect(calls.map((c) => [c.method, c.url, c.scope])).toEqual([
      ['PUT', `${PLACE.url}/secrets/drop-1`, 'https://vault.azure.net/.default'],
      ['PUT', `https://management.azure.com${access}`, 'https://management.azure.com/.default'],
    ]);
    expect(calls[0]!.body).toMatchObject({ value: 'tok', attributes: { exp: 1767229200 } });
    expect(calls[1]!.body).toEqual({ properties: { roleDefinitionId: `/subscriptions/00000000-0000-0000-0000-00000000000a/providers/Microsoft.Authorization/roleDefinitions/${SECRETS_USER}`, principalId: 'oid-ada', principalType: 'User' } });
  });

  test('a secret nobody could be given the read of is taken away at once', async () => {
    const { calls, drop } = vault((method, url) => (method === 'PUT' && url.includes('roleAssignments') ? 403 : 200));
    await expect(drop.put({ name: 'drop-1', value: 'tok', reader: 'oid-ada', expires: new Date() })).rejects.toThrow('could not give its reader access');
    expect(calls.slice(2).map((c) => [c.method, c.url])).toEqual([['DELETE', `${PLACE.url}/secrets/drop-1`], ['DELETE', `${PLACE.url}/deletedsecrets/drop-1`]]);
  });

  test('one that ends loses its reader, its value, and its deleted copy; a vault still deleting is asked again', async () => {
    const done = vault((_m, url) => (url.includes('roleAssignments') ? 204 : 200));
    expect(await done.drop.remove('drop-1', access)).toBe(true);
    expect(done.calls.map((c) => [c.method, c.url])).toEqual([['DELETE', `https://management.azure.com${access}`], ['DELETE', `${PLACE.url}/secrets/drop-1`], ['DELETE', `${PLACE.url}/deletedsecrets/drop-1`]]);
    expect(await vault((_m, url) => (url.includes('deletedsecrets') ? 409 : 200)).drop.remove('drop-1', access)).toBe(false);
    // Asked again after its secret went, every part answers that it is gone.
    expect(await vault(() => 404).drop.remove('drop-1', access)).toBe(true);
    // Azure refuses to delete a grant that is already gone; the try that comes back still purges the copy.
    const again = (grant: number) => vault((method, url) => (url.includes('roleAssignments') ? (method === 'DELETE' ? 403 : grant) : 404));
    expect(await again(404).drop.remove('drop-1', access)).toBe(true);
    // A grant that is still there and cannot be taken away keeps the secret's row open.
    expect(await again(200).drop.remove('drop-1', access)).toBe(false);
  });

  test('settings that name no vault are refused when the hub starts', () => {
    expect(vaultProblem(PLACE)).toBeUndefined();
    expect(vaultProblem({ ...PLACE, id: 'acme-drop' })).toContain('resource id');
  });
});
