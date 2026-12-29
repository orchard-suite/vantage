/**
 * A host's line, as the hub keeps it: which rows are a machine's or the
 * shared host's, the channel its commands are told on, a command's id on
 * the wire, and the commands the line has yet to carry.
 */
import type { Command } from '@vantage/host/contract';
import { channelName, type Db } from '../db/db.ts';
import { SHARED_HOST, sharedLine, type Line } from './hosts.ts';
import { homeOf, servedBy, serves } from '../proving/org.ts';

/** Where a conversation runs, and for whom. */
interface Runs {
  readonly org_id: string;
  readonly user_id: string;
  readonly host: string;
}

/** Where a machine's line hears that a command waits for it. */
export const HOST_CHANNEL_PREFIX = 'vantage_sprout_host';
/** A host's line, as its channel names it: a person's machine, or the organization's shared host. */
export const hostLine = (key: Line): string => channelName(HOST_CHANNEL_PREFIX, key.userId === undefined ? `${key.orgId}_${SHARED_HOST}` : `${key.userId}_${key.machine}`);

/** The line a conversation's host holds. The shared host's serves the proving spaces opened from its organization too. */
export const lineOf = (at: Runs): Line => (at.host === SHARED_HOST ? sharedLine(homeOf(at.org_id)) : { orgId: at.org_id, userId: at.user_id, machine: at.host });

/**
 * Which rows are a line's, as SQL from parameter `at` on: its person's on a
 * machine, or every person's on the shared host. Commands by default, or the
 * conversations of `c`, which name their host in `host`.
 */
export const whose = (key: Line, at: number, c?: 'c'): string => `${key.userId === undefined ? servedBy(c ? 'c.org_id' : 'org_id', `$${at}`) : `${c ? 'c.' : ''}user_id = $${at}`} and ${c ? 'c.host' : 'machine'} = $${at + 1}`;
export const whoseArgs = (key: Line): [string, string] => [key.userId ?? key.orgId, key.machine];

/** Whether a conversation runs on the line. */
export const onLine = (key: Line, at: Runs): boolean => at.host === key.machine && (key.userId === undefined ? serves(key.orgId, at.org_id) : at.org_id === key.orgId && at.user_id === key.userId);

/** A command before it has its id: the outbox row's number makes it. */
export type Order = Command extends infer C ? (C extends Command ? Omit<C, 'id'> : never) : never;

/** A command's id on the wire, from its row. */
export const commandId = (row: number | string): string => `hc_${row}`;

/** The labels a start time is kept under: the kind of host, and the agent template that runs the conversation. */
export const startOf = (key: Line, template: string | null): { host: 'machine' | 'shared'; template: string } => ({ host: key.userId === undefined ? 'shared' : 'machine', template: template ?? 'none' });

/**
 * A line's commands not yet written to it, oldest first, each as the frame its line carries. Rows commit
 * out of the order of their ids, so a cursor on the id would pass a row whose transaction ended after a
 * later row's: the line remembers what it wrote instead, and forgets a row once it is answered.
 */
export async function commandsUnsent(db: Db, key: Line, sent: Set<number>): Promise<{ readonly row: number; readonly frame: string }[]> {
  const waiting = await db.query<{ id: string | number }>(`select id from sprout_host_commands where ${whose(key, 1)} order by id`, whoseArgs(key));
  const now = new Set(waiting.map((r) => Number(r.id)));
  for (const id of sent) if (!now.has(id)) sent.delete(id);
  const fresh = [...now].filter((id) => !sent.has(id)).slice(0, 500);
  if (fresh.length === 0) return [];
  const rows = await db.query<{ id: string | number; command: Order }>('select id, command from sprout_host_commands where id = any($1::bigint[]) order by id', [fresh]);
  for (const r of rows) sent.add(Number(r.id));
  return rows.map((r) => ({ row: Number(r.id), frame: JSON.stringify({ ...r.command, id: commandId(r.id) }) }));
}
