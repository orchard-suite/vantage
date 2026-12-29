/**
 * Who has Sprout, and who gets a new version of it first (VAN-5021 point
 * 19). An admin rolls it out in waves: teams and people, with a day each
 * wave starts. Nobody loses it by a wave being made: everyone in no wave
 * has it until an admin says when they start. The first wave marked as the
 * pilot tries what is new before everyone.
 */
import type { Db } from '../db/db.ts';
import { dayOf } from '../day.ts';
import { once } from '../load/loader.ts';
import { sproutSettings, type SproutConfig } from './settings.ts';

/** Who a wave holds, or an app is for: a team or a person, by id, so a rename keeps them. */
export interface Member {
  readonly kind: 'team' | 'user';
  readonly id: string;
}

/** One wave as stored. `starts` is the first day its people have Sprout; none is not decided yet. */
export interface Wave {
  readonly name: string;
  readonly starts?: string;
  readonly pilot: boolean;
  readonly who: readonly Member[];
}

/** When everyone in no wave starts: they have it now, never yet, or from a day. */
export type Rest = 'now' | 'never' | string;

/** The teams a person is in. */
async function teamsOf(db: Db, userId: string): Promise<ReadonlySet<string>> {
  return once(`person-teams\n${userId}`, ['team_members'], async () => new Set((await db.query<{ id: string }>('select team_id as id from team_members where user_id = $1', [userId])).map((r) => r.id)));
}

/** The wave that holds a person: one that names them, before one that holds a team of theirs. */
const waveFor = (waves: readonly Wave[], userId: string, teams: ReadonlySet<string>): Wave | undefined => waves.find((w) => w.who.some((m) => m.kind === 'user' && m.id === userId)) ?? waves.find((w) => holds(w.who, userId, teams));

const holds = (who: readonly Member[], userId: string, teams: ReadonlySet<string>): boolean => who.some((m) => (m.kind === 'user' ? m.id === userId : teams.has(m.id)));

/** Whether a person is among those named: themselves, or by a team of theirs. */
export async function among(db: Db, who: readonly Member[], userId: string): Promise<boolean> {
  return who.length > 0 && holds(who, userId, who.some((m) => m.kind === 'team') ? await teamsOf(db, userId) : new Set());
}

/** The wave a person is in: the one that names them, else the first that holds a team of theirs. */
export async function waveOf(db: Db, s: Pick<SproutConfig, 'waves'>, userId: string): Promise<Wave | undefined> {
  if (!s.waves.length) return undefined;
  const teams = await teamsOf(db, userId);
  return waveFor(s.waves, userId, teams);
}

/** Whether a start has come: a day in the hub's zone, on or before today. */
export const begun = (starts: string | undefined, today = dayOf()): boolean => starts !== undefined && starts <= today;

/** Whether a person has Sprout now, and what the screen says while they do not. */
export async function hasSprout(db: Db, orgId: string, userId: string, today = dayOf()): Promise<{ readonly has: true } | { readonly has: false; readonly starts?: string; readonly says: string }> {
  const s = await sproutSettings(db, orgId);
  const wave = await waveOf(db, s, userId);
  const starts = wave ? wave.starts : s.rest === 'now' ? today : s.rest === 'never' ? undefined : s.rest;
  if (begun(starts, today)) return { has: true };
  return { has: false, ...(starts ? { starts } : {}), says: s.rollout.others_see || (starts ? `Sprout starts for you on ${dayWords(starts)}.` : 'Sprout has not started for you yet.') };
}

/** A day as its month and number: January 12. */
export const dayWords = (day: string): string => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' });

/** Whether a person tries what is new first. */
export async function inPilot(db: Db, orgId: string, userId: string): Promise<boolean> {
  return (await waveOf(db, await sproutSettings(db, orgId), userId))?.pilot === true;
}

/** Every active person of an organization and the wave each is in, by its name; no name is everyone else. */
export async function peopleByWave(db: Db, orgId: string, s: Pick<SproutConfig, 'waves'>): Promise<Map<string, string>> {
  const people = await db.query<{ id: string; teams: string[] }>(
    `select u.id, coalesce(array_agg(m.team_id) filter (where m.team_id is not null), '{}') as teams from users u left join team_members m on m.user_id = u.id
      where u.org_id = $1 and u.disabled_at is null group by u.id`,
    [orgId],
  );
  return new Map(people.map((u) => [u.id, waveFor(s.waves, u.id, new Set(u.teams))?.name ?? '']));
}
