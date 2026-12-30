/**
 * What the hub fetches for somebody who may not choose any address: only
 * https, only a public name, and only an address anybody on the internet
 * reaches. Every name is looked up and held to that before it is fetched,
 * and a name that changes its address in between still has to prove itself
 * with a certificate of its own, which nothing inside a network holds.
 */
import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';

/** The addresses of a name. */
export type Resolve = (host: string) => Promise<readonly string[]>;
export const resolved: Resolve = async (host) => (await lookup(host, { all: true })).map((a) => a.address);

/** A name shaped like one of the internet's. */
export const HOST = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/;
const INSIDE = /\.(?:local|localhost|internal|intranet|lan|home|corp|test|invalid|example|arpa|svc)$/;

const closed = new BlockList();
for (const [net, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3], ['168.63.129.16', 32]] as const) closed.addSubnet(net, bits, 'ipv4');
const open6 = new BlockList();
open6.addSubnet('2000::', 3, 'ipv6');
const closed6 = new BlockList();
// Addresses that carry an address of the other kind inside them, and those kept for documents.
for (const [net, bits] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16]] as const) closed6.addSubnet(net, bits, 'ipv6');

/** Whether an address is one anybody on the internet reaches. */
export function isPublic(address: string): boolean {
  if (isIP(address) === 4) return !closed.check(address, 'ipv4');
  return isIP(address) === 6 && open6.check(address, 'ipv6') && !closed6.check(address, 'ipv6');
}

/** Whether an address may be fetched: https, a public name, no name or password in it, and no address of it inside a network. */
export async function mayFetch(url: URL, resolve: Resolve = resolved): Promise<boolean> {
  if (url.protocol !== 'https:' || url.username || url.password || !HOST.test(url.hostname) || INSIDE.test(url.hostname)) return false;
  const all = await resolve(url.hostname);
  return all.length > 0 && all.every(isPublic);
}

/** A fetch that reaches public addresses alone. A redirect is answered, never followed: where it leads was not looked up. */
export function publicFetch(inner: typeof fetch, resolve: Resolve = resolved): typeof fetch {
  const call = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    if (!(await mayFetch(url, resolve))) throw new Error(`${url.host} is not a public https address; an admin's approval is needed to reach it`);
    return inner(input, { ...init, redirect: 'manual' });
  };
  return Object.assign(call, { preconnect: () => undefined }) as typeof fetch;
}
