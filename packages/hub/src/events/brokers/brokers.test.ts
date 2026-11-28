/** The brokers the hub ships: a Service Bus topic by workload identity or a connection string, and any CloudEvents HTTP endpoint. */
import { describe, expect, test } from 'bun:test';
import { fakeFetch } from '../../testing.ts';
import { silentLogger } from '../../log.ts';
import { envelope } from '../envelope.ts';
import type { BrokerContext } from '../broker.ts';
import { serviceBusBroker, sharedAccessSignature, SERVICE_BUS_SCOPE, type ServiceBusConfig } from './service-bus.ts';
import { httpBroker } from './http.ts';

const EVENT = envelope({ id: '01JEVENT', source: 'https://vantage.example.com/orgs/acme', type: 'vantage.item.moved', subject: 'SW-1', time: '2026-12-01T10:00:00.000Z', suite: { actor: 'person:u1', authority: 'person:u1', cause: 'request:m1', effects: ['SW-1'] }, data: { item: 'SW-1' } });
const CONNECTION = 'Endpoint=sb://acme-events.servicebus.windows.net/;SharedAccessKeyName=send;SharedAccessKey=c2VjcmV0';

function context<C>(config: C, fetchImpl: typeof fetch, scopes: string[] = []): BrokerContext<C> {
  return { config, secrets: async (ref) => (ref === 'bus' ? CONNECTION : 'tok'), token: async (scope) => (scopes.push(scope), 'aad-token'), log: silentLogger, fetch: fetchImpl };
}

describe('brokers', () => {
  test('a Service Bus topic takes each event as one message by its id, signed in with the workload identity', async () => {
    const net = fakeFetch([{ match: 'servicebus', status: 201 }]);
    const scopes: string[] = [];
    const config = serviceBusBroker.configSchema.parse({ namespace: 'acme-events', topic: 'vantage' }) as ServiceBusConfig;
    expect(await serviceBusBroker.send(context(config, net.fetch, scopes), [EVENT])).toEqual({ sent: ['01JEVENT'], failed: [] });
    expect(scopes).toEqual([SERVICE_BUS_SCOPE]);
    const call = net.calls[0]!;
    expect(call.url).toBe('https://acme-events.servicebus.windows.net/vantage/messages');
    expect(call.headers['authorization']).toBe('Bearer aad-token');
    expect(JSON.parse(call.headers['brokerproperties']!)).toEqual({ MessageId: '01JEVENT', Label: 'vantage.item.moved' });
    expect(JSON.parse(call.body!)).toEqual(EVENT);
  });

  test('with a connection string read from a secret, each send carries a shared access signature for the topic', async () => {
    const net = fakeFetch([{ match: 'servicebus', status: 201 }]);
    const config = serviceBusBroker.configSchema.parse({ namespace: 'acme-events', topic: 'vantage', auth: 'connection', secret: 'bus' }) as ServiceBusConfig;
    await serviceBusBroker.send(context(config, net.fetch), [EVENT]);
    const sas = net.calls[0]!.headers['authorization']!;
    expect(sas).toMatch(/^SharedAccessSignature sr=https%3A%2F%2Facme-events\.servicebus\.windows\.net%2Fvantage&sig=[^&]+&se=\d+&skn=send$/);
    expect(sas).toBe(await sharedAccessSignature(CONNECTION, 'https://acme-events.servicebus.windows.net/vantage', Number(/se=(\d+)/.exec(sas)![1]) * 1000 - 3_600_000));
    expect(serviceBusBroker.configSchema.safeParse({ namespace: 'acme-events', topic: 'vantage', auth: 'connection' }).success).toBe(false);
  });

  test('a refusal is that event\'s failure, never a throw', async () => {
    const net = fakeFetch([{ match: 'servicebus', status: 401 }]);
    const config = serviceBusBroker.configSchema.parse({ namespace: 'acme-events', topic: 'vantage' }) as ServiceBusConfig;
    const out = await serviceBusBroker.send(context(config, net.fetch), [EVENT]);
    expect(out.sent).toEqual([]);
    expect(out.failed[0]!.id).toBe('01JEVENT');
    expect(out.failed[0]!.reason).toStartWith('401');
  });

  test('an HTTP endpoint takes each event in structured mode, with a bearer token from a secret', async () => {
    const net = fakeFetch([{ match: 'events.example.com', status: 202 }]);
    const config = httpBroker.configSchema.parse({ url: 'https://events.example.com/in', secret: 'hook' });
    expect((await httpBroker.send(context(config, net.fetch), [EVENT])).sent).toEqual(['01JEVENT']);
    expect(net.calls[0]!.headers).toMatchObject({ 'content-type': 'application/cloudevents+json; charset=utf-8', authorization: 'Bearer tok' });
  });
});
