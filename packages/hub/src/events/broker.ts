/**
 * The estate's broker (VAN-6002), as a plugin interface like a publish
 * target: each broker is one file that takes envelopes and puts them on
 * the broker, and answers which went and which did not. The outbox owns
 * retries, so a broker tries each event once and never throws for one.
 */
import type { ZodType } from 'zod';
import type { CloudEvent } from './envelope.ts';

export interface BrokerLogger {
  debug(msg: string, data?: Record<string, unknown>): void;
  info(msg: string, data?: Record<string, unknown>): void;
  warn(msg: string, data?: Record<string, unknown>): void;
}

export interface BrokerContext<C = unknown> {
  readonly config: C;
  /** Resolves a secret reference (a stored secret's name, or `env:NAME`); never log the result. */
  readonly secrets: (ref: string) => Promise<string>;
  /** A bearer token for a resource scope, from the hub's workload identity. */
  readonly token: (scope: string) => Promise<string>;
  readonly log: BrokerLogger;
  readonly fetch: typeof fetch;
}

export interface SendResult {
  /** The ids the broker took. */
  readonly sent: readonly string[];
  /** The ids it did not, each with why. */
  readonly failed: readonly { readonly id: string; readonly reason: string }[];
}

export interface Broker<C = unknown> {
  readonly id: string;
  readonly description: string;
  readonly configSchema: ZodType<C>;
  send(ctx: BrokerContext<C>, events: readonly CloudEvent[]): Promise<SendResult>;
}

/** How long one send waits for the broker. */
export const SEND_TIMEOUT_MS = 10_000;

/** Sends each event with one request of its own; a refusal or an error is that event's failure. */
export async function sendEach(events: readonly CloudEvent[], log: BrokerLogger, one: (e: CloudEvent) => Promise<Response>): Promise<SendResult> {
  const sent: string[] = [];
  const failed: { id: string; reason: string }[] = [];
  for (const e of events) {
    try {
      const res = await one(e);
      if (res.ok) sent.push(e.id);
      else {
        const reason = `${res.status} ${(await res.text().catch(() => '')).slice(0, 200)}`.trim();
        failed.push({ id: e.id, reason });
        log.warn('broker.send.refused', { id: e.id, status: res.status });
      }
    } catch (err) {
      failed.push({ id: e.id, reason: (err as Error).message });
      log.warn('broker.send.failed', { id: e.id, error: (err as Error).message });
    }
  }
  return { sent, failed };
}
