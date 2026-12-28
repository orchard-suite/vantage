/**
 * What a call that waits for its person's Send would put in front of
 * people (VAN-5097): a mail or a chat message, with who it names, or a
 * page published for many. Read from the call's own inputs, the people
 * fields alone: an address in the words of a message is not a reader.
 */
import { toolsCall } from '../live/held.ts';
import type { Reader } from './model.ts';

export type Goes = { readonly kind: 'message'; readonly channel: 'email' | 'teams'; readonly readers: readonly Reader[] } | { readonly kind: 'page' };

const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const TO = /^(to|recipients?|to_?recipients|to_?addresses)$/i;
const CC = /^b?cc(_?(recipients|addresses))?$/i;

/** The people a value names: an address, a list of them, or Graph's recipients. */
function peopleOf(v: unknown, copied: boolean): Reader[] {
  if (typeof v === 'string') {
    return v.split(/[;,]/).flatMap((one) => {
      const m = /^\s*(?:"?([^"<]*?)"?\s*<([^>]+)>|(\S+))\s*$/.exec(one);
      const address = (m?.[2] ?? m?.[3] ?? '').trim().toLowerCase();
      return EMAIL.test(address) ? [{ address, ...(m?.[1]?.trim() ? { name: m[1].trim() } : {}), ...(copied ? { copied } : {}) }] : [];
    });
  }
  if (Array.isArray(v)) return v.flatMap((x) => peopleOf(x, copied));
  if (v === null || typeof v !== 'object') return [];
  const o = v as Record<string, unknown>;
  if (o['emailAddress']) return peopleOf(o['emailAddress'], copied);
  const address = [o['address'], o['email'], o['mail']].find((x): x is string => typeof x === 'string');
  return address ? peopleOf(address, copied).map((r) => ({ ...r, ...(typeof o['name'] === 'string' && o['name'].trim() ? { name: o['name'].trim() } : {}) })) : [];
}

/** Every reader a call's people fields name, each once, copied only when nothing also sends to them. */
function readersIn(v: unknown): Reader[] {
  if (v === null || typeof v !== 'object') return [];
  if (Array.isArray(v)) return v.flatMap(readersIn);
  return Object.entries(v).flatMap(([k, x]) => (TO.test(k) ? peopleOf(x, false) : CC.test(k) ? peopleOf(x, true) : readersIn(x)));
}

export function eachOnce(readers: readonly Reader[]): Reader[] {
  const by = new Map<string, Reader>();
  for (const r of readers) {
    const had = by.get(r.address);
    if (!had || (had.copied && !r.copied)) by.set(r.address, { ...had, ...r, ...(r.copied ? {} : { copied: undefined }) });
  }
  return [...by.values()];
}

/** What a held call sends, or nothing when it is neither a message nor a page. */
export function goesOut(tool: string, args: Readonly<Record<string, unknown>>): Goes | undefined {
  // An MCP server's act is the tool it calls and what it hands it; the path that carries the call says nothing of what goes.
  const rpc = toolsCall(args['body']);
  const path = !rpc && typeof args['path'] === 'string' ? args['path'].split('?')[0]! : '';
  const method = typeof args['method'] === 'string' ? args['method'].toUpperCase() : 'POST';
  if (method === 'DELETE' || method === 'GET') return undefined;
  const readers = eachOnce(readersIn(rpc ? rpc.arguments : args));
  if (/\/(sendMail|reply|replyAll|forward)$/i.test(path) || /\/messages\/[^/]+\/send$/i.test(path)) return { kind: 'message', channel: 'email', readers };
  if (/\/(chats|channels)\/[^/]+\/messages(\/[^/]+\/replies)?$/i.test(path)) return { kind: 'message', channel: 'teams', readers };
  if (/\/sites\/.+\/pages(\/|$)/i.test(path)) return { kind: 'page' };
  if (path) return undefined;
  if (/(delete|remove)/i.test(rpc?.name ?? '')) return undefined;
  const name = `${tool} ${rpc?.name ?? ''}`;
  if (/(teams|chat|channel)/i.test(name) && /(send|post|reply|message)/i.test(name)) return { kind: 'message', channel: 'teams', readers };
  if (/(mail|email|outlook)/i.test(name) && /(send|reply|forward)/i.test(name)) return { kind: 'message', channel: 'email', readers };
  if (/sharepoint/i.test(name) && /(page|news|publish)/i.test(name)) return { kind: 'page' };
  return undefined;
}
