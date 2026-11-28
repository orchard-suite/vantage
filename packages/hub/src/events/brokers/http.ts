/**
 * Any endpoint that takes CloudEvents over HTTP: each event is POSTed in
 * structured mode (the HTTP binding's `application/cloudevents+json`),
 * with a bearer token from a secret when the endpoint asks for one. An
 * estate's own forwarder, Event Grid's CloudEvents endpoint, or Knative
 * all take this.
 */
import { z } from 'zod';
import { sendEach, SEND_TIMEOUT_MS, type Broker } from '../broker.ts';
import { CLOUDEVENTS_JSON } from '../envelope.ts';

const Config = z
  .object({
    url: z.url().describe('Where each event is POSTed'),
    secret: z.string().min(1).optional().describe('Secret reference holding a bearer token, or the header value with header set'),
    header: z.string().min(1).default('authorization').describe('The header the secret goes in; authorization sends it as a bearer token'),
  })
  .strict();

export const httpBroker: Broker<z.output<typeof Config>> = {
  id: 'http',
  description: 'Any endpoint that takes CloudEvents over HTTP in structured mode',
  configSchema: Config,
  async send(ctx, events) {
    const c = ctx.config;
    const secret = c.secret ? await ctx.secrets(c.secret) : undefined;
    const auth: Record<string, string> = secret ? { [c.header]: c.header.toLowerCase() === 'authorization' ? `Bearer ${secret}` : secret } : {};
    return sendEach(events, ctx.log, (e) => ctx.fetch(c.url, { method: 'POST', headers: { 'content-type': CLOUDEVENTS_JSON, ...auth }, body: JSON.stringify(e), signal: AbortSignal.timeout(SEND_TIMEOUT_MS) }));
  },
};
