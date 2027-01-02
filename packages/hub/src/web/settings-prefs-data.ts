/**
 * What the Preferences pages read for the reader: every preference with
 * where it comes from, and what each row offers. General draws most of it;
 * Your Sprout's own pages (your-sprout-routes.ts) draw the parts that are
 * Sprout's.
 */
import { startsAtDesk } from '../service-desk/roster.ts';
import { worked } from '../service-desk/queue.ts';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { memberWorkspaces } from '../authz.ts';
import { dayOf, timeZone } from '../day.ts';
import { defaultPrefs, PREF_NAMES, type PrefName } from '../prefs/model.ts';
import { readLayered, readOrgPrefs, type PrefSource } from '../prefs/repo.ts';
import { can } from '../roles.ts';
import { hostsOf } from '../sprout/hosts.ts';
import { openPersonas } from '../sprout/persona-follow.ts';
import { chatsOn, sproutSettings } from '../sprout/settings.ts';
import { readerTheme } from '../theme.ts';
import { holding } from '../toolshed/packs.ts';
import { find } from '../tracking/read.ts';
import { ownSaved } from '../tracking/saved-query.ts';
import { readDeskCount, type DeskCount } from './rail-badges.ts';
import { prefsModel, type PrefsModel } from './settings-prefs.ts';

export interface PrefsData {
  readonly view: PrefsModel;
  /** Whether this hub runs Sprout. */
  readonly sprout: boolean;
  readonly desk?: DeskCount | undefined;
}

/** The reader's own preferences, or, with `org`, the organization's defaults an admin sets. */
export async function prefsData(ctx: AppContext, p: Principal, org: boolean): Promise<PrefsData> {
  const [workspaces, layered, orgPrefs, sample, saved, deputies, desk] = await Promise.all([
    memberWorkspaces(ctx.db, p),
    readLayered(ctx.dbRead, p.userId),
    org ? readOrgPrefs(ctx.dbRead, p.orgId) : Promise.resolve({}),
    find(ctx, p, { open: true, limit: 2 }),
    org ? Promise.resolve([]) : ownSaved(ctx, p),
    ctx.dbRead.query<{ deputy: string; until: string }>(
      "select coalesce(lower(u.email), u.subject) as deputy, to_char(d.until, 'YYYY-MM-DD') as until from deputies d join users u on u.id = d.deputy_id where d.user_id = $1 and d.until >= current_date order by 1",
      [p.userId],
    ),
    org ? Promise.resolve(undefined) : readDeskCount(ctx, p),
  ]);
  const spaces = workspaces.map((w) => ({ slug: w.slug, name: w.name })).sort((a, b) => a.name.localeCompare(b.name));
  const tier = org
    ? { prefs: { ...defaultPrefs(), ...orgPrefs }, sources: Object.fromEntries(PREF_NAMES.map((n) => [n, n in orgPrefs ? 'organization' : 'default'])) as Record<PrefName, PrefSource> }
    : layered;
  const sprout = await sproutSettings(ctx.db, p.orgId);
  const email = org ? undefined : (await ctx.dbRead.query<{ email: string | null }>('select email from users where id = $1', [p.userId]))[0]?.email?.toLowerCase();
  const set = email ? sprout.people.get(email) : undefined;
  // Where the hub runs Sprout, a page of its own says what a person's agent can do (your-tools.ts).
  const packs = email && !chatsOn(sprout) ? await holding(ctx.config, email) : undefined;
  const machines = org ? [] : (await hostsOf(ctx.db, { orgId: p.orgId, userId: p.userId })).map((h) => h.machine);
  const desks = org ? [] : await worked(ctx, p);
  const view = prefsModel({ worksDesk: desks.length > 0, deskFirst: startsAtDesk(desks), machines, model: { ...(set ? { admin: set.model } : {}), locked: set?.lock ?? false }, ...(packs ? { packs } : {}), org, admin: can(p, 'hub', 'act'), prefs: tier.prefs, sources: tier.sources, hubZone: timeZone(), theme: readerTheme(p), spaces, rows: sample.rows, deputies, today: dayOf(), now: Date.now(), sprout: chatsOn(sprout), deskRead: sprout.deskRead.on, personas: { open: org ? [] : (await openPersonas(ctx, p)).names, org: sprout.persona }, saved, ...(desk ? { desk } : {}) });
  return { view, sprout: chatsOn(sprout), desk };
}
