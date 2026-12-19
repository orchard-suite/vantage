import { describe, expect, test } from 'bun:test';
import { currentKey } from '../ai-key.ts';
import { cacheEnv, credentialEnv, processEnv, sproutConfigured, telemetryEnv } from './credential.ts';

const base = { AI_BASE_URL: undefined, AI_API_KEY: undefined, AI_KEY_HEADER: 'x-api-key', AI_KEY_FILE: undefined, AI_KEY_KIND: 'key' as const };

describe("Sprout's credential", () => {
  test('is set up with a key and somewhere to send it; a subscription needs only its token', () => {
    expect(sproutConfigured(base)).toBe(false);
    expect(sproutConfigured({ ...base, AI_API_KEY: 'k' })).toBe(false);
    expect(sproutConfigured({ ...base, AI_API_KEY: 'k', AI_BASE_URL: 'https://gateway.test/v1' })).toBe(true);
    expect(sproutConfigured({ ...base, AI_KEY_FILE: '/run/key', AI_KEY_KIND: 'claude-subscription' })).toBe(true);
  });

  test("reads the key from its file each time: the raw key, or a rotation's JSON token", async () => {
    const files: Record<string, string> = { '/raw': ' sk-raw \n', '/json': JSON.stringify({ account: 'a', token: 'oat-1' }), '/empty': '{"account":"a"}' };
    const read = async (p: string): Promise<string> => files[p] ?? '';
    expect(await currentKey({ ...base, AI_API_KEY: 'k' }, read)).toBe('k');
    expect(await currentKey({ ...base, AI_KEY_FILE: '/raw' }, read)).toBe('sk-raw');
    expect(await currentKey({ ...base, AI_KEY_FILE: '/json' }, read)).toBe('oat-1');
    expect(await currentKey({ ...base, AI_KEY_FILE: '/empty' }, read)).toBeUndefined();
  });

  test('hands Claude Code the key where its kind and header say, without the version in the base URL', () => {
    const url = { AI_BASE_URL: 'https://gateway.test/claude/v1' };
    expect(credentialEnv({ ...base, AI_KEY_KIND: 'claude-subscription' }, 't')).toEqual({ CLAUDE_CODE_OAUTH_TOKEN: 't' });
    expect(credentialEnv({ ...base, ...url }, 'k')).toEqual({ ANTHROPIC_BASE_URL: 'https://gateway.test/claude', ANTHROPIC_API_KEY: 'k' });
    expect(credentialEnv({ ...base, ...url, AI_KEY_HEADER: 'Authorization' }, 'k')).toEqual({ ANTHROPIC_BASE_URL: 'https://gateway.test/claude', ANTHROPIC_AUTH_TOKEN: 'k' });
    expect(credentialEnv({ ...base, ...url, AI_KEY_HEADER: 'api-key' }, 'k')).toEqual({ ANTHROPIC_BASE_URL: 'https://gateway.test/claude', ANTHROPIC_CUSTOM_HEADERS: 'api-key: k', ANTHROPIC_AUTH_TOKEN: 'k' });
  });

  test("the process gets its own home and the credential, and nothing else of the hub's environment", () => {
    const env = processEnv('/tmp/sprout/c1', { ANTHROPIC_API_KEY: 'k' }, { PATH: '/usr/bin', DATABASE_URL: 'postgres://db', SESSION_SECRET: 's', SECRETS_KEY: 'x' }, '1h');
    expect(env).toMatchObject({ HOME: '/tmp/sprout/c1', CLAUDE_CONFIG_DIR: '/tmp/sprout/c1', TMPDIR: '/tmp/sprout/c1', PATH: '/usr/bin', ANTHROPIC_API_KEY: 'k' });
    expect(Object.keys(env).some((k) => k.startsWith('DATABASE') || k.startsWith('SESSION') || k.startsWith('SECRETS') || k.startsWith('OTEL') || k === 'CLAUDE_CODE_ENABLE_TELEMETRY')).toBe(false);
  });

  test("Claude Code's own memory is off in every session: Sprout neither reads nor writes it", () => {
    const env = processEnv('/h', {}, {}, '1h');
    expect(env).toMatchObject({ CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1', CLAUDE_CODE_DISABLE_ORG_MEMORY: '1' });
    // A credential or the hub's own environment never turns it back on.
    expect(processEnv('/h', {}, { CLAUDE_CODE_DISABLE_AUTO_MEMORY: '0' }, '1h')['CLAUDE_CODE_DISABLE_AUTO_MEMORY']).toBe('1');
  });

  test("Claude Code never reminds a session to speak: when Sprout speaks is its layers' to say", () => {
    expect(processEnv('/h', {}, {}, '1h')['CLAUDE_CODE_SILENT_TURN_REMINDER']).toBe('0');
    // A credential or the hub's own environment never turns it back on.
    expect(processEnv('/h', { CLAUDE_CODE_SILENT_TURN_REMINDER: '1' }, { CLAUDE_CODE_SILENT_TURN_REMINDER: '1' }, '1h')['CLAUDE_CODE_SILENT_TURN_REMINDER']).toBe('0');
  });

  test("the model's cache lives as the hub sets it, an hour or five minutes, whatever the credential", () => {
    expect(cacheEnv('1h')).toEqual({ ENABLE_PROMPT_CACHING_1H: '1' });
    expect(cacheEnv('5m')).toEqual({ FORCE_PROMPT_CACHING_5M: '1' });
    expect(processEnv('/h', {}, {}, '5m')).toMatchObject({ FORCE_PROMPT_CACHING_5M: '1' });
    expect(processEnv('/h', {}, {}, '1h')).not.toHaveProperty('FORCE_PROMPT_CACHING_5M');
  });

  test("Claude Code sends its token metrics where the hub sends its telemetry, named for the hub's service, with no account or session", () => {
    const env = telemetryEnv({ OTEL_EXPORTER_OTLP_ENDPOINT: 'http://collector.test:4318', OTEL_RESOURCE_ATTRIBUTES: 'deployment.environment=production', OTEL_SERVICE_NAME: 'vantage' });
    expect(env).toEqual({
      CLAUDE_CODE_ENABLE_TELEMETRY: '1',
      OTEL_METRICS_EXPORTER: 'otlp',
      OTEL_LOGS_EXPORTER: 'none',
      OTEL_EXPORTER_OTLP_ENDPOINT: 'http://collector.test:4318',
      OTEL_EXPORTER_OTLP_PROTOCOL: 'http/protobuf',
      OTEL_RESOURCE_ATTRIBUTES: 'deployment.environment=production,host.name=vantage',
      OTEL_METRICS_INCLUDE_ACCOUNT_UUID: 'false',
      OTEL_METRICS_INCLUDE_SESSION_ID: 'false',
    });
    expect(telemetryEnv({ OTEL_EXPORTER_OTLP_ENDPOINT: 'http://collector.test:4318' })['OTEL_RESOURCE_ATTRIBUTES']).toBe('host.name=vantage-hub');
    expect(processEnv('/h', {}, { OTEL_EXPORTER_OTLP_ENDPOINT: 'http://collector.test:4318' }, '1h')['CLAUDE_CODE_ENABLE_TELEMETRY']).toBe('1');
  });
});
