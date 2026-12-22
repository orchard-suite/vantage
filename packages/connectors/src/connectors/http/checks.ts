/**
 * Named checks (VAN-3063): each call the hub asks for goes to the
 * connector's own service, under its URL and with its headers, secrets and
 * all, and passes when the value it reads is one the check names. A call
 * that fails, runs past its time, or reads no value fails the check, and
 * says why.
 */
import type { CheckAnswer, CheckCall } from '../../batch.ts';
import type { ConnectorContext } from '../../connector.ts';
import { select } from './http.ts';

/** The URL a check calls: its path under the connector's URL. */
export function checkUrl(base: string, path: string | undefined): string {
  if (!path) return base;
  return `${base.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`;
}

/** The value read, as the event keeps it: a string as it is, anything else as JSON. */
const shown = (v: unknown): string => (typeof v === 'string' ? v : JSON.stringify(v) ?? 'nothing').slice(0, 200);

/** Calls one check and says whether it passed. */
export async function callCheck(ctx: Pick<ConnectorContext, 'fetch' | 'signal' | 'log'>, base: string, headers: Readonly<Record<string, string>>, c: CheckCall): Promise<CheckAnswer> {
  const url = checkUrl(base, c.path);
  const body = c.method === 'POST' ? JSON.stringify(c.body ?? {}) : undefined;
  const at = { item: c.item, check: c.check };
  try {
    const res = await ctx.fetch(url, {
      method: c.method,
      headers: { accept: 'application/json', ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...headers },
      ...(body !== undefined ? { body } : {}),
      signal: AbortSignal.any([ctx.signal, AbortSignal.timeout(c.timeout * 1000)]),
    });
    if (!res.ok) return { ...at, pass: false, error: `the service answered ${res.status}`, ...(res.status === 404 ? { missing: true as const } : {}) };
    const value = select((await res.json()) as unknown, c.read)[0];
    if (value === undefined || value === null) return { ...at, pass: false, error: `the answer has nothing at ${c.read}`, missing: true };
    const pass = c.pass.some((p) => p === value || String(p) === String(value));
    return { ...at, pass, read: shown(value) };
  } catch (e) {
    const why = e instanceof Error && e.name === 'TimeoutError' ? `no answer in ${c.timeout} seconds` : e instanceof Error ? e.message : String(e);
    ctx.log.warn('http check failed', { item: c.item, check: c.check, url, why });
    return { ...at, pass: false, error: why.slice(0, 500) };
  }
}
