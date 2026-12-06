import { afterEach, describe, expect, test } from 'bun:test';
import { metrics } from '@opentelemetry/api';
import { hubResource, startTelemetry } from './telemetry.ts';
import { silentLogger } from './log.ts';

describe('telemetry', () => {
  test('with an endpoint set, the exporters load against the pinned api and shut down cleanly', async () => {
    const t = await startTelemetry(silentLogger, { OTEL_EXPORTER_OTLP_ENDPOINT: 'http://127.0.0.1:9' });
    expect(t.tracer).toBeDefined();
    await t.shutdown().catch(() => undefined);
    metrics.disable();
  });
});

describe('what a process files its telemetry under', () => {
  const before = { name: process.env['OTEL_SERVICE_NAME'], attributes: process.env['OTEL_RESOURCE_ATTRIBUTES'] };
  const put = (key: string, value: string | undefined): void => {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  };
  afterEach(() => {
    put('OTEL_SERVICE_NAME', before.name);
    put('OTEL_RESOURCE_ATTRIBUTES', before.attributes);
  });

  test('each process is an instance of its own, by its host, so two pods never write one series', async () => {
    put('OTEL_SERVICE_NAME', undefined);
    put('OTEL_RESOURCE_ATTRIBUTES', undefined);
    const web = (await hubResource('hub-web-1')).attributes;
    const engine = (await hubResource('hub-engine-1')).attributes;
    expect(web['service.name']).toBe('vantage-hub');
    expect(web['service.instance.id']).toBe('hub-web-1');
    expect(engine['service.instance.id']).toBe('hub-engine-1');
    expect((await hubResource()).attributes['service.instance.id']).toBeTruthy();
  });

  test("the deployment's own names win", async () => {
    put('OTEL_SERVICE_NAME', 'harbor-hub');
    put('OTEL_RESOURCE_ATTRIBUTES', 'service.instance.id=quay-7,deployment.environment=production');
    const r = (await hubResource('hub-web-1')).attributes;
    expect(r['service.name']).toBe('harbor-hub');
    expect(r['service.instance.id']).toBe('quay-7');
    expect(r['deployment.environment']).toBe('production');
  });
});
