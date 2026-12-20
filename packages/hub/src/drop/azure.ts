/**
 * A Key Vault as the place a typed secret goes. The hub's own identity
 * may set, delete, and purge a secret there, and may give one person the
 * vault's read role on that one secret; it holds no right to read a
 * value. The person reads the secret as themselves, so the vault judges
 * and records every read. An expired secret is deleted and purged, and
 * its role assignment with it.
 */
import type { Logger } from '../log.ts';
import type { DropInput, Dropped, SecretDrop } from './drop.ts';

/** The built-in role that reads a secret's value and nothing else. */
export const SECRETS_USER = '4633458b-17de-408a-b874-0445c86b69e6';
const VAULT_API = '7.4';
const ROLE_API = '2022-04-01';
const ARM = 'https://management.azure.com';

/** A vault's address and its resource id, as the hub's settings name them. */
export interface VaultPlace {
  /** https://<vault>.vault.azure.net */
  readonly url: string;
  /** /subscriptions/<id>/resourceGroups/<group>/providers/Microsoft.KeyVault/vaults/<vault> */
  readonly id: string;
}

export interface AzureDropOptions extends VaultPlace {
  /** An access token of the hub's own identity for a scope. */
  readonly token: (scope: string) => Promise<string>;
  readonly fetch: typeof fetch;
  readonly log: Logger;
  readonly uuid?: () => string;
}

const VAULT_ID = /^\/subscriptions\/[0-9a-f-]+\/resourceGroups\/[^/]+\/providers\/Microsoft\.KeyVault\/vaults\/[A-Za-z0-9-]+$/i;

/** Why a vault's settings cannot be used, or nothing. */
export function vaultProblem(p: VaultPlace): string | undefined {
  if (!/^https:\/\/[a-z0-9-]+\.vault\.[a-z.]+$/i.test(p.url.replace(/\/$/, ''))) return 'SECRET_DROP_VAULT is a vault address, such as https://example.vault.azure.net';
  if (!VAULT_ID.test(p.id)) return 'SECRET_DROP_VAULT_ID is the vault\'s resource id: /subscriptions/<id>/resourceGroups/<group>/providers/Microsoft.KeyVault/vaults/<vault>';
  return undefined;
}

export function azureDrop(o: AzureDropOptions): SecretDrop {
  const vault = o.url.replace(/\/$/, '');
  const host = new URL(vault).host;
  const vaultScope = `https://${host.split('.').slice(1).join('.')}/.default`;
  const subscription = o.id.split('/').slice(0, 3).join('/');
  const uuid = o.uuid ?? (() => crypto.randomUUID());
  const call = async (scope: string, url: string, method: string, body?: unknown): Promise<Response> =>
    o.fetch(url, { method, headers: { authorization: `Bearer ${await o.token(scope)}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(30_000) });
  const vaultCall = (path: string, method: string, body?: unknown): Promise<Response> => call(vaultScope, `${vault}${path}?api-version=${VAULT_API}`, method, body);
  const code = async (res: Response): Promise<string> => ((await res.json().catch(() => ({}))) as { error?: { code?: string } }).error?.code ?? '';
  const gone = (res: Response): boolean => res.ok || res.status === 404 || res.status === 204;

  const remove = async (name: string, access: string | undefined): Promise<boolean> => {
    if (access) {
      const res = await call(`${ARM}/.default`, `${ARM}${access}?api-version=${ROLE_API}`, 'DELETE');
      // Azure refuses the delete of a grant that is already gone, when the hub's right to delete is held to
      // one role: it has no grant to check the role of. A try that took the grant away and then waited on
      // the purge comes back here, so a refusal is read against whether the grant is still there.
      const left = gone(res) || (res.status === 403 && (await call(`${ARM}/.default`, `${ARM}${access}?api-version=${ROLE_API}`, 'GET')).status === 404);
      if (!left) {
        o.log.warn('drop.access.kept', { vault: host, name, status: res.status, code: await code(res) });
        return false;
      }
    }
    const del = await vaultCall(`/secrets/${name}`, 'DELETE');
    if (!gone(del)) {
      o.log.warn('drop.secret.kept', { vault: host, name, status: del.status, code: await code(del) });
      return false;
    }
    // A vault that keeps deleted secrets for a while is told to forget this one now; it answers 409 while the delete is still landing.
    const purge = await vaultCall(`/deletedsecrets/${name}`, 'DELETE');
    if (!gone(purge)) {
      o.log.info('drop.purge.later', { vault: host, name, status: purge.status });
      return false;
    }
    o.log.info('drop.removed', { vault: host, name });
    return true;
  };

  return {
    driver: 'azure-key-vault',
    remove,
    put: async (input: DropInput): Promise<Dropped> => {
      const set = await vaultCall(`/secrets/${input.name}`, 'PUT', { value: input.value, contentType: 'text/plain', attributes: { enabled: true, exp: Math.floor(input.expires.getTime() / 1000) }, tags: { by: 'vantage', reader: input.reader } });
      if (!set.ok) {
        o.log.warn('drop.put.refused', { vault: host, status: set.status, code: await code(set) });
        throw new Error(`the vault refused the secret (${set.status})`);
      }
      const access = `${o.id}/secrets/${input.name}/providers/Microsoft.Authorization/roleAssignments/${uuid()}`;
      const role = await call(`${ARM}/.default`, `${ARM}${access}?api-version=${ROLE_API}`, 'PUT', { properties: { roleDefinitionId: `${subscription}/providers/Microsoft.Authorization/roleDefinitions/${SECRETS_USER}`, principalId: input.reader, principalType: 'User' } });
      if (!role.ok) {
        o.log.warn('drop.access.refused', { vault: host, name: input.name, status: role.status, code: await code(role) });
        // Nobody could read it, so it is not kept.
        await remove(input.name, undefined).catch(() => false);
        throw new Error(`the vault could not give its reader access (${role.status})`);
      }
      o.log.info('drop.put', { vault: host, name: input.name });
      const ref = `${vault}/secrets/${input.name}`;
      return { ref, how: `Read it signed in as that person, straight into the command that uses it: az keyvault secret show --id ${ref} --query value -o tsv. The vault may take a few minutes to let the first read through.`, access };
    },
  };
}
