/**
 * An Azure Service Bus topic over its REST API: each event is one message,
 * its body the structured envelope and its message id the event's id, so
 * the topic's duplicate detection drops a second send. Auth is the hub's
 * workload identity (a token for `https://servicebus.azure.net`), or a
 * connection string read from a secret like any other, signed into a
 * shared access signature for each send.
 */
import { z } from 'zod';
import { sendEach, SEND_TIMEOUT_MS, type Broker } from '../broker.ts';
import { CLOUDEVENTS_JSON } from '../envelope.ts';

const Config = z
  .object({
    namespace: z.string().min(1).describe('The namespace, acme-events, or its host acme-events.servicebus.windows.net'),
    topic: z.string().min(1).describe('The topic every event goes to'),
    auth: z.enum(['workload', 'connection']).default('workload'),
    secret: z.string().min(1).optional().describe('With auth connection: the secret reference holding the connection string'),
    endpoint: z.url().optional().describe('Override the namespace endpoint, for an emulator'),
  })
  .strict()
  .refine((c) => c.auth !== 'connection' || c.secret, { message: 'auth connection names the secret that holds the connection string', path: ['secret'] });

export type ServiceBusConfig = z.output<typeof Config>;

/** The scope a workload identity's token is for. */
export const SERVICE_BUS_SCOPE = 'https://servicebus.azure.net/.default';
/** How long a signature stays good. */
const SAS_SECONDS = 3600;

const base64 = (b: ArrayBuffer): string => Buffer.from(b).toString('base64');

/** A shared access signature for one resource, from a connection string's key name and key. */
export async function sharedAccessSignature(connection: string, resource: string, now = Date.now()): Promise<string> {
  const parts = new Map(connection.split(';').flatMap((p) => (p.includes('=') ? [[p.slice(0, p.indexOf('=')).trim().toLowerCase(), p.slice(p.indexOf('=') + 1).trim()] as const] : [])));
  const name = parts.get('sharedaccesskeyname');
  const key = parts.get('sharedaccesskey');
  if (!name || !key) throw new Error('the connection string has no SharedAccessKeyName and SharedAccessKey');
  const sr = encodeURIComponent(resource.toLowerCase());
  const se = Math.floor(now / 1000) + SAS_SECONDS;
  const hmac = await crypto.subtle.importKey('raw', new TextEncoder().encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = encodeURIComponent(base64(await crypto.subtle.sign('HMAC', hmac, new TextEncoder().encode(`${sr}\n${se}`))));
  return `SharedAccessSignature sr=${sr}&sig=${sig}&se=${se}&skn=${encodeURIComponent(name)}`;
}

export const serviceBusBroker: Broker<ServiceBusConfig> = {
  id: 'azure-service-bus',
  description: 'An Azure Service Bus topic, by workload identity or a connection string',
  configSchema: Config,
  async send(ctx, events) {
    const c = ctx.config;
    const host = c.namespace.includes('.') ? c.namespace : `${c.namespace}.servicebus.windows.net`;
    const origin = (c.endpoint ?? `https://${host}`).replace(/\/$/, '');
    const resource = `${origin}/${c.topic}`;
    const auth = c.auth === 'workload' ? `Bearer ${await ctx.token(SERVICE_BUS_SCOPE)}` : await sharedAccessSignature(await ctx.secrets(c.secret!), resource);
    ctx.log.debug('broker.service-bus', { topic: c.topic, events: events.length, auth: c.auth });
    return sendEach(events, ctx.log, (e) =>
      ctx.fetch(`${resource}/messages`, {
        method: 'POST',
        headers: { authorization: auth, 'content-type': CLOUDEVENTS_JSON, brokerproperties: JSON.stringify({ MessageId: e.id, Label: e.type }) },
        body: JSON.stringify(e),
        signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
      }),
    );
  },
};
