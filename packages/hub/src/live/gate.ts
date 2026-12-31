/**
 * A call to a live session's tool at the runtime's gate (ORC-0063 point 3),
 * with the session's secret. The gate gives the call its authority (the
 * person's pass) and holds it to what the tool may reach; the hub passes
 * inputs through and holds no credential of any product. A call's inputs
 * and answer are never logged here.
 */
import { z } from 'zod';
import type { Principal } from '../auth/principal.ts';
import type { AppContext } from '../context.ts';
import { passUrl } from '../jobs/grant.ts';
import type { GateTool, LiveOpen } from './session.ts';

/** The name Claude Code knows the server by: its tools read `mcp__gate__<name>`. */
export const GATE_SERVER = 'gate';
/** How long one call waits where the runtime named no time for its tool. */
export const CALL_TIMEOUT_MS = 60_000;
/** The longest any call waits, whatever time its tool names: the runtime's own ceiling. */
export const MAX_CALL_MS = 30 * 60_000;

/** How long one call of a tool waits: the time the runtime sent for it, at most the ceiling. */
export const waitOf = (tool: Pick<GateTool, 'timeout_ms'> | undefined): number => Math.min(tool?.timeout_ms ?? CALL_TIMEOUT_MS, MAX_CALL_MS);

/**
 * What a worker's own reads and saves wait: the short time, whatever their
 * tool may take. What a worker acts on is leased to it for minutes, and one
 * that waited past its lease would be done twice. It asks again instead.
 */
export const ownLimit = (p: Pick<Principal, 'surface'>): { readonly limitMs?: number } => (p.surface === 'worker' ? { limitMs: CALL_TIMEOUT_MS } : {});

/**
 * What a call that may stay silent for minutes is fetched with: any idle
 * limit of the runtime's own fetch is off, so the signal its caller set is
 * the only limit.
 */
export const silent = (init: RequestInit): RequestInit => ({ ...init, timeout: false }) as RequestInit;

const ResultSchema = z.object({ state: z.string().default('failed'), text: z.string().default(''), truncated: z.boolean().optional(), act: z.string().optional(), consent: z.boolean().optional(), file: z.object({ type: z.string(), data: z.string() }).optional() }).loose();
export type GateSaid = z.output<typeof ResultSchema>;

/** What one call at the gate came to: what the gate said, a secret it no longer serves, or a gate that did not answer, with why. */
export type GateAnswer = { readonly said: GateSaid } | { readonly ended: true } | { readonly unreachable: string };

/** Calls one tool of a session at the gate, with the session's secret. Inputs pass through as they are. It waits as long as the tool may take; `how` gives the call a time of its asker's own, and drops it once its asker is gone. */
export async function gateCall(ctx: Pick<AppContext, 'fetch'>, live: Pick<LiveOpen, 'gate' | 'secret' | 'tools'>, id: string, inputs: unknown, how: { readonly limitMs?: number; readonly signal?: AbortSignal } = {}): Promise<GateAnswer> {
  const signal = AbortSignal.any([AbortSignal.timeout(how.limitMs ?? waitOf(live.tools.find((t) => t.id === id))), ...(how.signal ? [how.signal] : [])]);
  try {
    const res = await ctx.fetch(`${live.gate}/tools/${encodeURIComponent(id)}/call`, silent({ method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${live.secret}` }, body: JSON.stringify({ inputs }), signal }));
    if (res.status === 401) return { ended: true };
    if (!res.ok) return { unreachable: `The tool could not be called (${res.status}).` };
    return { said: ResultSchema.parse(await res.json()) };
  } catch (err) {
    return { unreachable: `The tool could not be called: ${(err as Error).name === 'TimeoutError' ? 'it did not answer in time' : 'the gate did not answer'}.` };
  }
}

/** One answer the gate passed on from a product: its status, the version stamp it named, and its body. */
export function answerOf(text: string): { readonly status: number; readonly stamp?: string; readonly body: string } {
  const lines = text.split('\n');
  const status = Number(/^(\d{3})\b/.exec(lines[0] ?? '')?.[1] ?? 0);
  const stamp = lines[1]?.startsWith('stamp: ') ? lines[1].slice('stamp: '.length) : undefined;
  return { status, ...(stamp ? { stamp } : {}), body: lines.slice(stamp ? 2 : 1).join('\n') };
}

/** Where a person signs in for the tools that act as them, when the hub has such a page. */
export const signInLink = (ctx: Pick<AppContext, 'config'>, person: string): string | undefined => passUrl(ctx, person, ctx.config.PUBLIC_URL);

/** A gate's answer as its reader gets it. */
export const answerText = (said: GateSaid): string => `${said.text}${said.truncated ? '\n\n(The answer was cut short.)' : ''}`;
