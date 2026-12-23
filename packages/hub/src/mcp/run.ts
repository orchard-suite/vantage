/**
 * What every hub tool shares: an answer as text, and a guard that turns a
 * refusal into an answer an agent can read. The call itself is measured
 * and logged once, at the door (index.ts), not here.
 */
import type { Logger } from '../log.ts';
import { HttpError } from '../http.ts';
import { GIVEN_UP_WORDS, givenUp } from '../db/lanes.ts';
import { asCall } from '../areas/mark.ts';

export type Content = { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string };
export type ToolResult = { content: Content[]; isError?: boolean };

export const text = (t: string, isError = false): ToolResult => ({ content: [{ type: 'text', text: t }], ...(isError ? { isError } : {}) });

/** A refusal as an agent reads it: the status, what was wrong, and each issue on its own line. */
export function refusalText(err: unknown): string {
  const gaveUp = givenUp(err);
  if (gaveUp) return `503: ${GIVEN_UP_WORDS[gaveUp]}`;
  if (!(err instanceof HttpError)) return (err as Error).message;
  const issues = Array.isArray(err.details?.['issues']) ? `\n${(err.details['issues'] as string[]).map((i) => `- ${i}`).join('\n')}` : '';
  return `${err.status}: ${err.message}${issues}`;
}

/** Where a call points, for the line that names it: the tool, then the address, addresses, place, or workspace its arguments name. */
function callName(tool: string, args: unknown): string {
  const a = (typeof args === 'object' && args !== null ? args : {}) as Record<string, unknown>;
  const inner = typeof a['tool'] === 'string' ? `${tool} ${a['tool']}` : tool;
  const inside = typeof a['arguments'] === 'object' && a['arguments'] !== null ? (a['arguments'] as Record<string, unknown>) : {};
  const at = [a, inside].flatMap((o) => [o['address'], o['addresses'], o['in'], o['slug'], o['workspace']]).flatMap((v) => (typeof v === 'string' ? [v] : Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []));
  return at.length ? `${inner} ${at.join(', ')}` : inner;
}

/** Wraps a tool so that anything it throws comes back as its answer. */
export function guardFor(log: Logger) {
  return <A>(name: string, fn: (args: A) => Promise<ToolResult>) =>
    async (args: A): Promise<ToolResult> => {
      try {
        return await asCall(callName(name, args), () => fn(args));
      } catch (err) {
        const message = refusalText(err);
        log.warn('mcp.tool.failed', { tool: name, error: message });
        return text(message, true);
      }
    };
}
