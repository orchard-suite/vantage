import type { Config } from '../config.ts';
import type { Logger } from '../log.ts';
import { azureDrop } from './azure.ts';
import type { SecretDrop } from './drop.ts';

export type { SecretDrop } from './drop.ts';
export { memoryDrop } from './drop.ts';

/** The store a typed secret goes to, when the hub names one. */
export async function openSecretDrop(config: Config, log: Logger, fetchImpl: typeof fetch): Promise<SecretDrop | undefined> {
  if (!config.SECRET_DROP_VAULT || !config.SECRET_DROP_VAULT_ID) return undefined;
  const { DefaultAzureCredential } = await import('@azure/identity');
  const credential = new DefaultAzureCredential();
  log.info('drop.azure', { vault: config.SECRET_DROP_VAULT });
  return azureDrop({ url: config.SECRET_DROP_VAULT, id: config.SECRET_DROP_VAULT_ID, token: async (scope) => (await credential.getToken(scope)).token, fetch: fetchImpl, log: log.child({ component: 'drop' }) });
}
