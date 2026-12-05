/**
 * The environment Claude Code runs in for Sprout: the hub's one model
 * credential (VAN-2011), and nothing else of the hub's. The environment
 * replaces the hub's own, so no database address or secret of the hub
 * reaches the process.
 */
import { hasKey } from '../ai-key.ts';
import type { Config } from '../config.ts';

type CredentialConfig = Pick<Config, 'AI_BASE_URL' | 'AI_API_KEY' | 'AI_KEY_HEADER' | 'AI_KEY_FILE' | 'AI_KEY_KIND'>;

/** Whether the hub has what Sprout needs to run: a key, and where to send it. */
export function sproutConfigured(c: CredentialConfig): boolean {
  return hasKey(c) && (c.AI_KEY_KIND === 'claude-subscription' || c.AI_BASE_URL !== undefined);
}

/** What Claude Code reads its endpoint and key from; the base URL drops the version Claude Code adds itself. */
export function credentialEnv(c: CredentialConfig, key: string): Record<string, string> {
  if (c.AI_KEY_KIND === 'claude-subscription') return { CLAUDE_CODE_OAUTH_TOKEN: key, ...(c.AI_BASE_URL ? { ANTHROPIC_BASE_URL: c.AI_BASE_URL.replace(/\/v1$/, '') } : {}) };
  const base = c.AI_BASE_URL ? { ANTHROPIC_BASE_URL: c.AI_BASE_URL.replace(/\/v1$/, '') } : {};
  const header = c.AI_KEY_HEADER.toLowerCase();
  if (header === 'x-api-key') return { ...base, ANTHROPIC_API_KEY: key };
  if (header === 'authorization') return { ...base, ANTHROPIC_AUTH_TOKEN: key };
  // A gateway that takes its key in a header of its own: Claude Code sends it there, and as its bearer so it counts as signed in.
  return { ...base, ANTHROPIC_CUSTOM_HEADERS: `${c.AI_KEY_HEADER}: ${key}`, ANTHROPIC_AUTH_TOKEN: key };
}

/** The whole environment of one Sprout process: its own home, the credential, and no traffic Sprout does not need. */
export function processEnv(home: string, credential: Record<string, string>, path: string | undefined): Record<string, string> {
  return {
    PATH: path ?? '/usr/local/bin:/usr/bin:/bin',
    HOME: home,
    CLAUDE_CONFIG_DIR: home,
    TMPDIR: home,
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    DISABLE_AUTOUPDATER: '1',
    DISABLE_TELEMETRY: '1',
    DISABLE_ERROR_REPORTING: '1',
    ...credential,
  };
}
