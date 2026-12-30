/**
 * Where preferences are kept: person_prefs, one row per person and name,
 * and org_prefs, the defaults an admin sets for everyone in the
 * organization. A person's own value wins, then the organization's, then
 * the built-in default (model.ts). A personal preference is the person's
 * alone: an organization keeps no default for one.
 */
import { once } from '../load/loader.ts';
import type { Db } from '../db/db.ts';
import { isVersioned, recordVersion, type VersionVia } from './history.ts';
import { defaultPrefs, isPersonal, isPrefName, PREFS, type PrefName, type Prefs, type PrefsPatch } from './model.ts';

/** Which layer a preference's value comes from. */
export type PrefSource = 'yours' | 'organization' | 'default';

interface Layered {
  readonly prefs: Prefs;
  readonly sources: Readonly<Record<PrefName, PrefSource>>;
}

/** The value that fits its schema, or undefined. */
function fit(name: PrefName, value: unknown): unknown {
  const parsed = PREFS[name].schema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

/** A person's preferences and where each comes from, read in one query: their own over the organization's over the built-in default. */
export async function readLayered(db: Db, userId: string): Promise<Layered> {
  const kept = await once(`prefs\n${userId}`, ['person_prefs', 'org_prefs', 'users'], () => layered(db, userId));
  return { prefs: { ...kept.prefs }, sources: { ...kept.sources } };
}

async function layered(db: Db, userId: string): Promise<Layered> {
  const rows = await db.query<{ tier: 'user' | 'org'; name: string; value: unknown }>(
    `select 'user' as tier, name, value from person_prefs where user_id = $1
     union all select 'org' as tier, o.name, o.value from org_prefs o join users u on u.org_id = o.org_id where u.id = $1`,
    [userId],
  );
  const prefs: Record<string, unknown> = { ...defaultPrefs() };
  const sources: Record<string, PrefSource> = Object.fromEntries(Object.keys(prefs).map((n) => [n, 'default']));
  for (const tier of ['org', 'user'] as const) {
    for (const r of rows) {
      if (r.tier !== tier || !isPrefName(r.name) || (tier === 'org' && isPersonal(r.name))) continue;
      const v = fit(r.name, r.value);
      if (v === undefined) continue;
      prefs[r.name] = v;
      sources[r.name] = tier === 'user' ? 'yours' : 'organization';
    }
  }
  return { prefs: prefs as Prefs, sources: sources as Record<PrefName, PrefSource> };
}

/** A person's preferences, each one they never set following the organization's default, else the built-in one. */
export async function readPrefs(db: Db, userId: string): Promise<Prefs> {
  return (await readLayered(db, userId)).prefs;
}

/** One personal preference of many people, read at once; one who never set it has the built-in default. An organization keeps no default for a personal one, so nothing else is read. */
export async function personalPrefs<N extends PrefName>(db: Db, ids: readonly string[], name: N): Promise<(id: string) => Prefs[N]> {
  const rows = await db.query<{ id: string; value: unknown }>('select user_id as id, value from person_prefs where user_id = any($1::text[]) and name = $2', [[...ids], name]);
  const set = new Map(rows.flatMap((r) => (fit(name, r.value) === undefined ? [] : [[r.id, fit(name, r.value) as Prefs[N]] as const])));
  const fallback = defaultPrefs()[name];
  return (id) => set.get(id) ?? fallback;
}

/** Sets the preferences named in a checked patch, and answers them all. A person's own layer keeps the change as a version (history.ts); `via` says what made it. */
export async function writePrefs(db: Db, userId: string, patch: PrefsPatch, via: VersionVia = 'save'): Promise<Prefs> {
  const set = Object.entries(patch).filter(([, v]) => v !== undefined);
  if (set.length)
    await db.transaction(async (tx) => {
      for (const [name, value] of set) {
        await tx.query('insert into person_prefs (user_id, name, value) values ($1, $2, $3::jsonb) on conflict (user_id, name) do update set value = excluded.value, updated_at = now()', [userId, name, JSON.stringify(value)]);
        if (isVersioned(name)) await recordVersion(tx, userId, name, value, via);
      }
    });
  return readPrefs(db, userId);
}

/** The names a person set themselves. */
export async function prefsSet(db: Db, userId: string): Promise<Set<PrefName>> {
  const rows = await db.query<{ name: string }>('select name from person_prefs where user_id = $1', [userId]);
  return new Set(rows.map((r) => r.name).filter(isPrefName));
}

/** Puts one of a person's preferences back on the organization's default (or the built-in one), and answers them all. */
export async function clearPref(db: Db, userId: string, name: PrefName): Promise<Prefs> {
  await db.transaction(async (tx) => {
    await tx.query('delete from person_prefs where user_id = $1 and name = $2', [userId, name]);
    if (isVersioned(name)) await recordVersion(tx, userId, name, PREFS[name].fallback, 'clear');
  });
  return readPrefs(db, userId);
}

/** The organization's defaults: each name an admin set, at its value. */
export async function readOrgPrefs(db: Db, orgId: string): Promise<Partial<Prefs>> {
  const rows = await db.query<{ name: string; value: unknown }>('select name, value from org_prefs where org_id = $1', [orgId]);
  const out: Record<string, unknown> = {};
  for (const r of rows) {
    if (!isPrefName(r.name) || isPersonal(r.name)) continue;
    const v = fit(r.name, r.value);
    if (v !== undefined) out[r.name] = v;
  }
  return out as Partial<Prefs>;
}

/** Sets the organization's defaults a checked patch names, and answers them. */
export async function writeOrgPrefs(db: Db, orgId: string, by: string, patch: PrefsPatch): Promise<Partial<Prefs>> {
  const set = Object.entries(patch).filter(([, v]) => v !== undefined);
  if (set.length)
    await db.transaction(async (tx) => {
      for (const [name, value] of set) await tx.query('insert into org_prefs (org_id, name, value, updated_by) values ($1, $2, $3::jsonb, $4) on conflict (org_id, name) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now()', [orgId, name, JSON.stringify(value), by]);
    });
  return readOrgPrefs(db, orgId);
}

/** Takes one organization default away, so everyone who never set their own follows the built-in default again. */
export async function clearOrgPref(db: Db, orgId: string, name: PrefName): Promise<Partial<Prefs>> {
  await db.query('delete from org_prefs where org_id = $1 and name = $2', [orgId, name]);
  return readOrgPrefs(db, orgId);
}
