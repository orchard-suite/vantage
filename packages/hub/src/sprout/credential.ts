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

/**
 * Claude Code's own token and cost metrics, sent where the hub sends its
 * telemetry, when it sends any: a pool of model accounts counts each
 * consumer's draw by `host.name`, which names the hub's service. No person,
 * account, or session goes on a metric.
 */
export function telemetryEnv(hub: Readonly<Record<string, string | undefined>>): Record<string, string> {
  const endpoint = hub['OTEL_EXPORTER_OTLP_ENDPOINT'];
  if (!endpoint) return {};
  const attributes = [hub['OTEL_RESOURCE_ATTRIBUTES'], `host.name=${hub['OTEL_SERVICE_NAME'] ?? 'vantage-hub'}`].filter(Boolean).join(',');
  return {
    CLAUDE_CODE_ENABLE_TELEMETRY: '1',
    OTEL_METRICS_EXPORTER: 'otlp',
    OTEL_LOGS_EXPORTER: 'none',
    OTEL_EXPORTER_OTLP_ENDPOINT: endpoint,
    OTEL_EXPORTER_OTLP_PROTOCOL: hub['OTEL_EXPORTER_OTLP_PROTOCOL'] ?? 'http/protobuf',
    ...(hub['OTEL_EXPORTER_OTLP_HEADERS'] ? { OTEL_EXPORTER_OTLP_HEADERS: hub['OTEL_EXPORTER_OTLP_HEADERS'] } : {}),
    OTEL_RESOURCE_ATTRIBUTES: attributes,
    OTEL_METRICS_INCLUDE_ACCOUNT_UUID: 'false',
    OTEL_METRICS_INCLUDE_SESSION_ID: 'false',
  };
}

/** How long the model keeps a call's cache: an hour, or five minutes. */
export type CacheLife = '5m' | '1h';

/**
 * How long the model keeps what Claude Code caches. Left alone, Claude Code
 * picks by the kind of credential, and a hub's turns would cost differently
 * by where its key came from.
 */
export function cacheEnv(life: CacheLife): Record<string, string> {
  return life === '1h' ? { ENABLE_PROMPT_CACHING_1H: '1' } : { FORCE_PROMPT_CACHING_5M: '1' };
}

/** The whole environment of one Sprout process: its own home, the credential, its metrics, how long its cache is kept, no traffic Sprout does not need, and no memory or reminder of Claude Code's own. */
export function processEnv(home: string, credential: Record<string, string>, hub: Readonly<Record<string, string | undefined>>, cache: CacheLife): Record<string, string> {
  return {
    ...cacheEnv(cache),
    PATH: hub['PATH'] ?? '/usr/local/bin:/usr/bin:/bin',
    HOME: home,
    CLAUDE_CONFIG_DIR: home,
    TMPDIR: home,
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    DISABLE_AUTOUPDATER: '1',
    DISABLE_TELEMETRY: '1',
    DISABLE_ERROR_REPORTING: '1',
    ...telemetryEnv(hub),
    ...credential,
    // Claude Code's own memory stays off: what Sprout keeps lives in the hub, in its instructions' layers and on the things it changes (VAN-5042 point 15).
    CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1',
    CLAUDE_CODE_DISABLE_ORG_MEMORY: '1',
    // Claude Code adds no words of its own to a session: left on, it tells the agent to say what it is doing after a few quiet steps. When Sprout speaks is said by its instructions' layers (ORC-0082).
    CLAUDE_CODE_SILENT_TURN_REMINDER: '0',
  };
}
