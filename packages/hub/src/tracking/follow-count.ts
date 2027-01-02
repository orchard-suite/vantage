/**
 * The requests of a kind that wait on whoever asked (VAN-3163 point 5): its
 * `#waiting-on-asker` part, by type and by how many times each was followed
 * up. There is no state for it: a request waits while a question to whoever
 * asked is open, or while its team said it waits for them.
 */
import { clockOf } from '../day.ts';
import type { Db } from '../db/db.ts';
import { ticketsFor } from './follow-stand.ts';

const times = (n: number): string => (n === 0 ? 'not followed up yet' : n === 1 ? 'followed up once' : n === 2 ? 'followed up twice' : `followed up ${n} times`);

function grouped<T, K>(all: readonly T[], by: (x: T) => K): [K, T[]][] {
  const out = new Map<K, T[]>();
  for (const x of all) out.set(by(x), [...(out.get(by(x)) ?? []), x]);
  return [...out];
}

/** How many of a kind's open requests wait on whoever asked, by type and by tries, and how many of them ran out of time. */
export async function waitingPart(db: Db, orgId: string, at: string, kindId: string, now = Date.now()): Promise<string> {
  const rows = await db.query<{ id: string; workspace_id: string }>("select i.id, i.workspace_id from items i where i.kind_id = $1 and i.asker_id is not null and i.class not in ('done', 'parked') and (jsonb_array_length(coalesce(i.questions, '[]'::jsonb)) > 0 or i.next is not null) order by i.id", [kindId]);
  const waits = (await ticketsFor(db, orgId, rows, now)).filter((t) => t.step.what === 'wait' || t.step.what === 'chase');
  const head = `${at} requests that wait on whoever asked, by type and by how often they were followed up (as of ${clockOf(now)}; guide#follow-ups-on-a-request)`;
  if (!waits.length) return `${head}: none`;
  const types = grouped(waits, (t) => t.type ?? 'no type');
  const line = ([type, of]: readonly [string, readonly (typeof waits)[number][]]): string => {
    const tries = grouped(of, (t) => t.talk?.waits?.again ?? 0).sort(([a], [b]) => a - b);
    const late = of.filter((t) => t.step.what === 'chase').length;
    return `  ${type}: ${of.length} waiting: ${tries.map(([n, x]) => `${x.length} ${times(n)}`).join(', ')}${late ? `; ${late} had their time to answer` : ''}`;
  };
  return [`${head}:`, ...types.sort(([a], [b]) => a.localeCompare(b)).map(line)].join('\n');
}
