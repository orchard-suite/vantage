/**
 * What Sprout may do in each app for one person (VAN-5021 point 19). Who
 * holds an app at all, and at which level, is the estate's Toolshed's to
 * say, for laptops and Sprout alike (ORC-0080 point 3); an admin holds
 * Sprout back from it here, and gives nothing. The runtime reads this with
 * the conversation and narrows what its session holds, so its gate refuses
 * the rest.
 */
import { maybe, type Db } from '../db/db.ts';
import type { AppRule } from './rollout-settings.ts';
import { among, waveOf, type Member } from './rollout.ts';
import { sproutSettings } from './settings.ts';

export type AppMay = 'none' | AppRule['may'];
/** The apps an admin holds one person's Sprout back in, by name, and the most it may do in each. */
export type AppLimits = Readonly<Record<string, AppMay>>;

/** Each app an admin holds Sprout back in for a person, by its name, and the most it may do there; one left out has no limit. */
export async function appLimits(db: Db, orgId: string, userId: string): Promise<AppLimits> {
  const s = await sproutSettings(db, orgId);
  const rules = Object.entries(s.apps);
  if (!rules.length) return {};
  const wave = rules.some(([, r]) => r.for.some((m) => m.kind === 'wave')) ? (await waveOf(db, s, userId))?.name : undefined;
  const out: Record<string, AppMay> = {};
  for (const [app, r] of rules) {
    const theirs = !r.for.length || r.for.some((m) => m.kind === 'wave' && m.id === wave) || (await among(db, r.for.filter((m): m is Member => m.kind !== 'wave'), userId));
    const may = r.on && theirs ? r.may : 'none';
    if (may !== 'reach') out[app] = may;
  }
  return out;
}

/** The limits on what opens in a conversation: a person's chat is held to theirs, a job's and a page the person works in to none. */
export async function limitsIn(db: Db, orgId: string, userId: string, conversationId: string | null | undefined): Promise<AppLimits> {
  if (!conversationId || !(await maybe(db, 'select 1 as ok from sprout_conversations where id = $1 and job_run is null', [conversationId]))) return {};
  return appLimits(db, orgId, userId);
}
