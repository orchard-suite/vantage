/**
 * Who a message goes to, as the organization's directory knows them
 * (VAN-5097): the title that puts a reader in a group by rule, and each
 * address they are known by, since a message may go to any of them. It is read
 * live as the person who writes, and kept in memory for the day. A title
 * the directory will not give leaves its reader with everyone else, and
 * the agent is told it was not read.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { withTools } from '../day/read.ts';
import { GRAPH } from '../day/sources/microsoft.ts';
import type { ProductCall } from '../day/activity.ts';
import type { PersonVoice, Reader } from './model.ts';
import { placeOf } from './model.ts';

const KEEP_MS = 12 * 3_600_000;
interface Known {
  readonly at: number;
  readonly name?: string | undefined;
  readonly title?: string | undefined;
  readonly mail?: string | undefined;
  readonly also?: readonly string[] | undefined;
}
const known = new Map<string, Known>();
export const forgetReaders = (): void => known.clear();

interface GraphUser {
  readonly displayName?: string;
  readonly jobTitle?: string | null;
  readonly mail?: string | null;
  readonly userPrincipalName?: string;
  readonly proxyAddresses?: readonly string[];
}
const FIELDS = 'displayName,jobTitle,mail,userPrincipalName,proxyAddresses';
const quoted = (s: string): string => s.replace(/'/g, "''");
const usersIn = (body: unknown): readonly GraphUser[] => (body as { value?: readonly GraphUser[] })?.value ?? [];

export type Person = Omit<Known, 'at'>;
function personOf(u: GraphUser): Person {
  const proxies = (u.proxyAddresses ?? []).flatMap((x) => (/^smtp:/i.test(x) ? [x.slice(5)] : []));
  return { name: u.displayName, title: u.jobTitle ?? undefined, mail: u.mail?.toLowerCase(), also: [...new Set([u.mail, u.userPrincipalName, ...proxies].flatMap((x) => (x ? [x.toLowerCase()] : [])))] };
}

/** How many addresses one question to the directory may name. */
const EACH = 15;

/** Who holds each address, by whichever of a person's addresses it is. Nothing when the directory would not answer the first question. */
export async function peopleAt(call: ProductCall, addresses: readonly string[]): Promise<ReadonlyMap<string, Person> | undefined> {
  const out = new Map<string, Person>();
  for (let i = 0; i < addresses.length; i += EACH) {
    const some = addresses.slice(i, i + EACH);
    const got = await call('/v1.0/users', { $select: FIELDS, $top: String(EACH), $filter: some.map((a) => `proxyAddresses/any(x:x eq 'smtp:${quoted(a)}')`).join(' or ') });
    if (got.status >= 300) return i ? out : undefined;
    for (const u of usersIn(got.body)) { const who = personOf(u); for (const a of who.also ?? []) out.set(a, who); }
  }
  return out;
}

/** A person by name, only when one person has it. */
async function named(call: ProductCall, name: string): Promise<Person | undefined> {
  const got = await call('/v1.0/users', { $select: FIELDS, $top: '2', $filter: `displayName eq '${quoted(name)}'` });
  const all = got.status === 200 ? usersIn(got.body) : [];
  return all.length === 1 ? personOf(all[0]!) : undefined;
}

/** The readers with the names and titles the directory gives, and whether it was read. */
export async function withTitles(ctx: AppContext, p: Principal, voice: PersonVoice, readers: readonly Reader[]): Promise<{ readonly readers: readonly Reader[]; readonly read: boolean }> {
  const key = (r: Reader): string => `${p.userId}\n${r.address}`;
  const fresh = (r: Reader): Known | undefined => { const k = known.get(key(r)); return k && Date.now() - k.at < KEEP_MS ? k : undefined; };
  const unknown = readers.filter((r) => placeOf(voice, r).by !== 'name' && !fresh(r));
  const keep = (r: Reader, who: Person | undefined): void => void known.set(key(r), { at: Date.now(), ...who });
  let read = true;
  if (unknown.length) {
    try {
      read = await withTools(ctx, p, async (tools) => {
        const at = tools('voice');
        const call = at.gap ? undefined : at.reads(GRAPH);
        if (!call) return false;
        const mailed = unknown.filter((r) => r.address.includes('@'));
        const held = await peopleAt(call, mailed.map((r) => r.address));
        if (!held) return false;
        for (const r of mailed) keep(r, held.get(r.address));
        await Promise.all(unknown.filter((r) => !r.address.includes('@')).slice(0, 25).map(async (r) => keep(r, await named(call, r.address))));
        return true;
      });
    } catch (err) {
      ctx.log.warn('voice.titles.failed', { userId: p.userId, error: (err as Error).message });
      read = false;
    }
  }
  return { read, readers: readers.map((r) => { const k = fresh(r); return k ? { ...r, name: r.name ?? k.name, title: r.title ?? k.title, also: k.also, address: r.address.includes('@') ? r.address : (k.mail ?? r.address) } : r; }) };
}
