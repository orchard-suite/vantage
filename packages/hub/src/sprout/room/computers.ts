/** How people's own computers are doing, as Tender tells the hub (VANW-7614): kept only for a computer its person named as a host, and shown only while a chat runs on it. */
import { z } from 'zod';
import type { Db } from '../../db/db.ts';
import { HOST_AWAY_MS, SHARED_HOST } from '../hosts.ts';

const Amount = z.number().finite().min(0);
/** What Vantage's reader for Tender tells of a computer (reader/): cores, and bytes. */
export const ComputerReport = z
  .object({
    host: z.string().min(1).max(512),
    cpu: z.object({ cores: Amount, used: Amount }).strict(),
    memory: z.object({ total: Amount, used: Amount }).strict(),
    disk: z.object({ total: Amount, free: Amount }).strict(),
  })
  .strict();
export type ComputerReport = z.infer<typeof ComputerReport>;

/** A computer's name as two programs both say it: without its domain, in small letters. */
export const hostName = (name: string): string => name.trim().toLowerCase().split('.')[0]!;

/** Whether a person named any computer as a host of theirs: Tender tells of no other. */
export const namedHosts = (db: Db, orgId: string, userId: string): Promise<{ machine: string }[]> => db.query<{ machine: string }>('select machine from sprout_hosts where org_id = $1 and user_id = $2', [orgId, userId]);

/** Keeps a report under the name its person gave the computer; answers false where it is no host of theirs. An older report never takes the place of a newer one. */
export async function keepComputer(db: Db, owner: { readonly orgId: string; readonly userId: string }, at: Date, said: ComputerReport): Promise<boolean> {
  const machine = (await namedHosts(db, owner.orgId, owner.userId)).find((h) => hostName(h.machine) === hostName(said.host))?.machine;
  if (machine === undefined) return false;
  await db.query(
    `insert into sprout_computers as c (org_id, user_id, machine, said, told_at, heard_at) values ($1, $2, $3, $4::text::jsonb, $5, now())
     on conflict (org_id, user_id, machine) do update set said = excluded.said, told_at = excluded.told_at, heard_at = excluded.heard_at where c.told_at < excluded.told_at`,
    [owner.orgId, owner.userId, machine, JSON.stringify(said), at],
  );
  return true;
}

export interface OwnComputer {
  readonly machine: string;
  readonly who: string;
  readonly chats: number;
  /** When its line to the hub last carried anything. */
  readonly seenAt: Date;
  readonly said: ComputerReport | null;
  readonly heardAt: Date | null;
}

/** The computers people's chats run on now: those Tender tells of first, then the busiest person's. */
export const computersNow = (db: Db, orgId: string): Promise<OwnComputer[]> =>
  db.query<OwnComputer>(
    `select s.machine, coalesce(u.display_name, u.email, 'Someone who left') as who, n.chats, s.seen_at as "seenAt", r.said, r.heard_at as "heardAt"
       from (select c.user_id, c.host, count(*)::int as chats from sprout_hosted h join sprout_conversation_rows c on c.id = h.conversation_id
              where c.org_id = $1 and c.host <> '${SHARED_HOST}' and h.state = 'open' group by 1, 2) n
       join sprout_hosts s on s.org_id = $1 and s.user_id = n.user_id and s.machine = n.host and s.seen_at >= now() - make_interval(secs => $2::double precision / 1000)
       join users u on u.id = n.user_id
       left join sprout_computers r on r.org_id = $1 and r.user_id = n.user_id and r.machine = n.host
      order by r.said is null, n.chats desc, 2, 1`,
    [orgId, HOST_AWAY_MS],
  );
