/**
 * Which model a person's conversation runs on (ORC-0080 point 6), in one
 * order: the model an admin locked for them; else the one picked in the
 * conversation; else their own default (`sprout.model`); else the one an
 * admin set for them; else, on an agent template its person picked, the
 * template's own, which the runtime fills where the hub names none; else
 * the hub's own Sprout model, which an admin sets and is Opus until they
 * do (VAN-5088). The template an estate runs every conversation on when
 * its person picks none is the hub's seat, not a pick, so it takes the
 * hub's model. A model an admin turned off is nobody's pick: what was set
 * to it falls to the next in the order.
 */
import type { AppContext } from '../context.ts';
import { maybe } from '../db/db.ts';
import { readPrefs } from '../prefs/repo.ts';
import type { Effort } from './contract.ts';
import { effortOn } from './levels.ts';
import { sproutSettings, type PersonModel, type SproutConfig } from './settings.ts';
import { trialsOf } from './watch/trials.ts';

/** The model a conversation takes, whether an admin locked it, and the level it thinks at. */
export interface ModelPick {
  readonly model: string;
  readonly locked: boolean;
  /** The level it thinks at, of those an admin left on; none for the model's own. */
  readonly effort?: Effort;
}

/** The model set for a team the person is in, the first by the settings' order. */
async function teamModel(db: AppContext['db'], s: Pick<SproutConfig, 'people'>, userId: string): Promise<PersonModel | undefined> {
  const teams = [...s.people.values()].filter((m) => m.person.startsWith('team:'));
  if (!teams.length) return undefined;
  const mine = new Set((await db.query<{ slug: string }>('select t.slug from team_members m join teams t on t.id = m.team_id where m.user_id = $1', [userId])).map((t) => `team:${t.slug}`));
  return teams.find((t) => mine.has(t.person));
}

/** The model a conversation of p's takes: `pick` and `effort` are what was picked in it, and `template` names the agent template it runs on. */
export async function pickModel(ctx: Pick<AppContext, 'db'>, p: { readonly orgId: string; readonly userId: string }, o: { readonly pick?: string | undefined; readonly effort?: Effort | null | undefined; readonly template?: string | undefined } = {}): Promise<ModelPick> {
  const [settings, prefs, who] = await Promise.all([sproutSettings(ctx.db, p.orgId), readPrefs(ctx.db, p.userId), maybe<{ email: string | null }>(ctx.db, 'select email from users where id = $1', [p.userId])]);
  const admin = (who?.email ? settings.people.get(who.email.toLowerCase()) : undefined) ?? (await teamModel(ctx.db, settings, p.userId));
  const on = effortOn(settings.levels, o.effort ?? undefined);
  const effort = on ? { effort: on } : {};
  if (admin?.lock) return { model: admin.model, locked: true, ...effort };
  // The pilot tries a new default before everyone has it.
  const start = (await trialsOf(ctx.db, p.orgId, p.userId)).find((t) => t.kind === 'model')?.new.model ?? settings.model;
  const allowed = (m: string | undefined): string | undefined => (m && !settings.modelsOff.has(m) ? m : undefined);
  const model = allowed(o.pick) || allowed(prefs['sprout.model']) || admin?.model || (o.template !== undefined && o.template !== settings.hostTemplate ? '' : start);
  return { model, locked: false, ...effort };
}
