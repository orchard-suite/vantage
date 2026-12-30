/**
 * Where a request came from. A caller can write any X-Forwarded-For it
 * likes; each proxy in front of the hub adds the address it saw on the
 * right. So the address is read from the right, past as many proxies as the
 * hub is told stand in front of it (TRUSTED_HOPS), and what a caller wrote
 * itself is never read. An edge that sets the caller's address in a header
 * of its own, over anything the caller sent, may be named instead
 * (TRUSTED_ADDRESS_HEADER): a proxy between it and the hub may drop the list.
 */
import { isIP } from 'node:net';

export const NO_ADDRESS = 'unknown';

/** An address alone: some proxies add the port, or write IPv6 in brackets. */
function bare(raw: string | undefined): string | undefined {
  const s = raw?.trim() ?? '';
  const inner = /^\[([^\]]+)\](?::\d+)?$/.exec(s)?.[1] ?? /^(\d+\.\d+\.\d+\.\d+):\d+$/.exec(s)?.[1] ?? s;
  const v4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(inner)?.[1] ?? inner;
  return isIP(v4) ? v4.toLowerCase() : undefined;
}

/** The caller's address: what the edge's own header says when the hub trusts one, else what the farthest trusted proxy saw, or the connection's own when no proxy is trusted or the header is short. */
export function callerAddress(req: Request, hops: number, peer?: string, header?: string): string {
  const named = header ? bare(req.headers.get(header) ?? undefined) : undefined;
  if (named) return named;
  const seen = (req.headers.get('x-forwarded-for') ?? '').split(',');
  return (hops > 0 && seen.length >= hops ? bare(seen[seen.length - hops]) : undefined) ?? bare(peer) ?? NO_ADDRESS;
}

/** What a limit counts an address by: itself, or an IPv6 address's /64, which one caller holds whole. */
export function addressKey(address: string): string {
  if (isIP(address) !== 6) return address;
  const [head = '', tail] = address.split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const groups = tail === undefined ? left : [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  return `${groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, '')).join(':')}::/64`;
}
