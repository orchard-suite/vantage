/**
 * Who a change to the hub's settings touches (VAN-5048 point 4), read before
 * it saves: the connectors and publications that would stop or start
 * sending, the versions the next cleanup would let go, the workspaces a new
 * purge grace reaches, and the people and turns a new Sprout cap reaches.
 * Counts and names only; nothing here changes anything.
 */
import type { Db } from './db/db.ts';
import { inService } from './in-service.ts';
import { monthStart } from './day.ts';
import { money } from './web/spend-words.ts';
import { bytes } from './web/admin-view.ts';
import { versionsPast } from './web/lifecycle-data.ts';
import { POLICY_KEYS, type HubPolicy, type PolicyKey } from './hub-settings.ts';

/** One line of what a change touches, under the setting it comes from. */
export interface Touch {
  readonly what: string;
  readonly line: string;
}

/** The most names a line lists before it counts the rest. */
const NAMED = 3;

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
const usd = (n: number): string => money({ currency: 'USD', amount: n });

function named(names: readonly string[]): string {
  const shown = names.slice(0, NAMED).join(', ');
  return names.length > NAMED ? `${shown}, and ${names.length - NAMED} more` : shown;
}

/** The connectors or publications in a live workspace that no admin approved or stopped: the ones an approval rule turns on or off. */
async function unapproved(db: Db, orgId: string, table: 'sources' | 'publications'): Promise<string[]> {
  const enabled = table === 'sources' ? ' and t.enabled' : '';
  const rows = await db.query<{ name: string }>(`select t.name from ${table} t where t.org_id = $1 and t.approval = 'pending' and ${inService('t.workspace_id')}${enabled} order by t.name`, [orgId]);
  return rows.map((r) => r.name);
}

async function approvals(db: Db, orgId: string, on: boolean, table: 'sources' | 'publications'): Promise<string> {
  const [one, many] = table === 'sources' ? ['connector', 'connectors'] : ['publication', 'publications'];
  const names = await unapproved(db, orgId, table);
  if (!names.length) return on ? `Every ${one} is approved already; none stops.` : `No ${one} waits for an admin; nothing new starts.`;
  return on ? `${plural(names.length, one, many)} no admin approved stop sending until one does: ${named(names)}.` : `${plural(names.length, one, many)} waiting for an admin start at their next run: ${named(names)}.`;
}

async function keeping(db: Db, orgId: string, before: number, after: number): Promise<string> {
  if (after > before) return `Each document keeps up to ${after} versions; nothing more goes.`;
  const past = await versionsPast(db, orgId, after);
  return past.n ? `The next cleanup lets go of ${plural(past.n, 'version')} (${bytes(past.bytes)}), keeping the newest ${after} of each document.` : `No document holds more than ${after} versions; nothing goes.`;
}

async function grace(db: Db, orgId: string, after: number): Promise<string> {
  const rows = await db.query<{ n: number }>('select count(*)::int as n from workspaces where org_id = $1 and purge_after is not null', [orgId]);
  const waiting = Number(rows[0]?.n ?? 0);
  return `A workspace deleted from now waits ${plural(after, 'day')} before the purge.${waiting ? ` The ${plural(waiting, 'deleted workspace')} waiting now ${waiting === 1 ? 'keeps its' : 'keep their'} date.` : ''}`;
}

/** This month's Sprout turns that cost more than the new cap, and the people who used Sprout. */
async function sprout(db: Db, orgId: string, before: HubPolicy, after: HubPolicy): Promise<string[]> {
  const rows = await db.query<{ people: number; over: number }>(
    'select count(distinct user_id)::int as people, count(*) filter (where cost_usd > $3)::int as over from sprout_turns where org_id = $1 and created_at >= $2',
    [orgId, monthStart(), after.SPROUT_TURN_USD],
  );
  const people = Number(rows[0]?.people ?? 0);
  const over = Number(rows[0]?.over ?? 0);
  const lines = [people ? `${plural(people, 'person', 'people')} used Sprout this month; every turn they start follows the new caps.` : 'Nobody used Sprout this month.'];
  if (after.SPROUT_TURN_USD < before.SPROUT_TURN_USD) lines.push(over ? `${plural(over, 'turn')} this month cost more than ${usd(after.SPROUT_TURN_USD)}; at the new cap each would have stopped there.` : `No turn this month cost more than ${usd(after.SPROUT_TURN_USD)}.`);
  if (after.SPROUT_TURN_USD > before.SPROUT_TURN_USD || after.SPROUT_BACKGROUND_USD > before.SPROUT_BACKGROUND_USD) lines.push('A turn may spend more than it could; the money room shows what it spends.');
  return lines;
}

const SPROUT_KEYS: readonly PolicyKey[] = ['SPROUT_TURN_USD', 'SPROUT_TURN_STEPS', 'SPROUT_BACKGROUND_USD', 'SPROUT_BACKGROUND_STEPS'];

/** What saving `after` over `before` would touch, a line for each setting that moves; none when nothing moves. */
export async function hubSettingsTouches(db: Db, orgId: string, before: HubPolicy, after: HubPolicy): Promise<readonly Touch[]> {
  const moved = new Set(POLICY_KEYS.filter((k) => before[k] !== after[k]));
  const out: Touch[] = [];
  if (moved.has('CONNECTOR_APPROVAL')) out.push({ what: 'Connectors', line: await approvals(db, orgId, after.CONNECTOR_APPROVAL, 'sources') });
  if (moved.has('PUBLICATION_APPROVAL')) out.push({ what: 'Publications', line: await approvals(db, orgId, after.PUBLICATION_APPROVAL, 'publications') });
  if (moved.has('RETENTION_VERSIONS')) out.push({ what: 'Versions', line: await keeping(db, orgId, before.RETENTION_VERSIONS, after.RETENTION_VERSIONS) });
  if (moved.has('PURGE_GRACE_DAYS')) out.push({ what: 'Deleted workspaces', line: await grace(db, orgId, after.PURGE_GRACE_DAYS) });
  if (SPROUT_KEYS.some((k) => moved.has(k))) for (const line of await sprout(db, orgId, before, after)) out.push({ what: 'Sprout', line });
  return out;
}
