/**
 * Who counts in the admin area (VAN-5048): everybody who has, or could have,
 * an agent. A name that is here only because an issue tracker's import
 * mentioned it is not one of them (people/counted.ts), unless it holds
 * something the hub's own tables do not: a tool the shed gives it by
 * address, a wave of Sprout that names it, or money its agents spent this
 * month. The page, its text, the API, and Sprout's own pages all ask here,
 * so their numbers agree.
 */
import type { AppContext } from '../../context.ts';
import { dayOf, monthStart } from '../../day.ts';
import { trackerNames } from '../../people/counted.ts';
import { people, type HeldPerson, type People } from '../../shared/facts.ts';
import { sproutSettings, type SproutConfig } from '../../sprout/settings.ts';
import { everybodyHolds } from '../../toolshed/holdings.ts';
import { peopleUse, type PersonUse } from '../sprout-console/facts.ts';
import { spentIn } from './spent.ts';

/** The names an import left here that count as nobody, by id. */
export async function importedNames(ctx: AppContext, orgId: string, now = new Date()): Promise<ReadonlySet<string>> {
  const db = ctx.dbRead;
  const folk = await people(db, orgId);
  const names = await trackerNames(db, orgId, folk);
  if (!names.size) return names;
  const [s, { shed, as }, spent] = await Promise.all([sproutSettings(db, orgId), everybodyHolds(ctx, orgId, folk), spentIn(ctx, orgId, monthStart(now), now)]);
  const waved = new Set(s.waves.flatMap((w) => w.who.flatMap((m) => (m.kind === 'user' ? [m.id] : []))));
  const listed = (id: string): boolean => shed.state === 'read' && !!shed.holds.people.get(as.get(id) ?? '')?.listed;
  return new Set([...names].filter((id) => !waved.has(id) && !listed(id) && !spent.people.get(id)?.spend.some((v) => v > 0)));
}

/** The people who count, and the names that do not, whole. */
export async function whoCounts(ctx: AppContext, orgId: string, now = new Date()): Promise<{ readonly folk: People; readonly names: readonly HeldPerson[] }> {
  const [folk, out] = await Promise.all([people(ctx.dbRead, orgId), importedNames(ctx, orgId, now)]);
  return out.size ? { folk: { ...folk, everyone: folk.everyone.filter((u) => !out.has(u.id)) }, names: folk.everyone.filter((u) => out.has(u.id)) } : { folk, names: [] };
}

/** Each person who counts and how they use Sprout. */
export async function usersOf(ctx: AppContext, orgId: string, s: Pick<SproutConfig, 'waves' | 'rest'>, today = dayOf()): Promise<readonly PersonUse[]> {
  const [all, out] = await Promise.all([peopleUse(ctx.dbRead, orgId, s, today), importedNames(ctx, orgId)]);
  return out.size ? all.filter((u) => !out.has(u.id)) : all;
}
