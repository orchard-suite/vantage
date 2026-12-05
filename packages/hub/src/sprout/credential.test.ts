import { describe, expect, test } from 'bun:test';
import { currentKey } from '../ai-key.ts';
import { credentialEnv, processEnv, sproutConfigured } from './credential.ts';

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
    const env = processEnv('/tmp/sprout/c1', { ANTHROPIC_API_KEY: 'k' }, '/usr/bin');
    expect(env).toMatchObject({ HOME: '/tmp/sprout/c1', CLAUDE_CONFIG_DIR: '/tmp/sprout/c1', TMPDIR: '/tmp/sprout/c1', PATH: '/usr/bin', ANTHROPIC_API_KEY: 'k' });
    expect(Object.keys(env).some((k) => k.startsWith('DATABASE') || k.startsWith('SESSION') || k.startsWith('SECRETS'))).toBe(false);
  });
});
