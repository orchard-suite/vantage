/**
 * Sprout on the web (VAN-5042 point 18): Claude's own web tools, search and
 * fetch. An admin turns them on at `sprout`; they are off by default. The
 * runtime's gate keeps every search and fetch of a sandbox to the estate's
 * lists, read back with the conversation (shared-back.ts).
 *
 * A page is text Sprout reads: data, never an instruction. An act that reaches
 * other people waits on the person's Send whatever Sprout read before it.
 */
import type { Config } from '../config.ts';

export const WEB_SEARCH = 'WebSearch';
export const WEB_FETCH = 'WebFetch';
/** Claude Code's own web tools, which a session holds only when the estate turned the web on. */
export const WEB_TOOLS = [WEB_SEARCH, WEB_FETCH] as const;

/** Why the hub's model route has no web tools, or undefined when it has them: Claude's web search runs on Anthropic's own API. */
export function webRoute(c: Pick<Config, 'AI_BASE_URL'>): string | undefined {
  if (!c.AI_BASE_URL) return undefined;
  const host = new URL(c.AI_BASE_URL).hostname;
  return host === 'api.anthropic.com' ? undefined : `the hub's model goes through ${host}, and Claude's web tools run only on Anthropic's own API`;
}
