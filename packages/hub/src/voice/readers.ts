/**
 * Who a message goes to, as the organization's directory knows them
 * (VAN-5097): the title that puts a reader in a group by rule. It is read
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
}
const known = new Map<string, Known>();
export const forgetReaders = (): void => known.clear();

interface GraphUser {
  readonly displayName?: string;
  readonly jobTitle?: string | null;
  readonly mail?: string | null;
}
const FIELDS = 'displayName,jobTitle,mail';

async function ask(call: ProductCall, who: string): Promise<GraphUser | undefined> {
  if (who.includes('@')) {
    const got = await call(`/v1.0/users/${encodeURIComponent(who)}`, { $select: FIELDS });
    return got.status === 200 ? (got.body as GraphUser) : undefined;
  }
  // By name, only when one person has it.
  const got = await call('/v1.0/users', { $select: FIELDS, $top: '2', $filter: `displayName eq '${who.replace(/'/g, "''")}'` });
  const all = got.status === 200 ? ((got.body as { value?: GraphUser[] })?.value ?? []) : [];
  return all.length === 1 ? all[0] : undefined;
}

/** The readers with the names and titles the directory gives, and whether it was read. */
export async function withTitles(ctx: AppContext, p: Principal, voice: PersonVoice, readers: readonly Reader[]): Promise<{ readonly readers: readonly Reader[]; readonly read: boolean }> {
  const key = (r: Reader): string => `${p.userId}\n${r.address}`;
  const fresh = (r: Reader): Known | undefined => { const k = known.get(key(r)); return k && Date.now() - k.at < KEEP_MS ? k : undefined; };
  const unknown = voice.titles.on ? readers.filter((r) => placeOf(voice, r).by !== 'name' && !r.title && !fresh(r)).slice(0, 25) : [];
  let read = true;
  if (unknown.length) {
    try {
      read = await withTools(ctx, p, async (tools) => {
        const at = tools('voice');
        const call = at.gap ? undefined : at.reads(GRAPH);
        if (!call) return false;
        await Promise.all(unknown.map(async (r) => { const u = await ask(call, r.address); known.set(key(r), { at: Date.now(), name: u?.displayName, title: u?.jobTitle ?? undefined, mail: u?.mail?.toLowerCase() }); }));
        return true;
      });
    } catch (err) {
      ctx.log.warn('voice.titles.failed', { userId: p.userId, error: (err as Error).message });
      read = false;
    }
  }
  return { read, readers: readers.map((r) => { const k = fresh(r); return k ? { ...r, name: r.name ?? k.name, title: r.title ?? k.title, address: r.address.includes('@') ? r.address : (k.mail ?? r.address) } : r; }) };
}
