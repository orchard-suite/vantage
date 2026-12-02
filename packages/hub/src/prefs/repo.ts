/** Where a person's preferences are kept: person_prefs, one row per person and name. */
import type { Db } from '../db/db.ts';
import { defaultPrefs, isPrefName, PREFS, type Prefs, type PrefsPatch } from './model.ts';

/** A person's preferences, each one they never set (or that no longer fits its schema) at its default. */
export async function readPrefs(db: Db, userId: string): Promise<Prefs> {
  const rows = await db.query<{ name: string; value: unknown }>('select name, value from person_prefs where user_id = $1', [userId]);
  const out: Record<string, unknown> = { ...defaultPrefs() };
  for (const r of rows) {
    if (!isPrefName(r.name)) continue;
    const parsed = PREFS[r.name].schema.safeParse(r.value);
    if (parsed.success) out[r.name] = parsed.data;
  }
  return out as Prefs;
}

/** Sets the preferences named in a checked patch, and answers them all. */
export async function writePrefs(db: Db, userId: string, patch: PrefsPatch): Promise<Prefs> {
  const set = Object.entries(patch).filter(([, v]) => v !== undefined);
  if (set.length)
    await db.transaction(async (tx) => {
      for (const [name, value] of set) await tx.query('insert into person_prefs (user_id, name, value) values ($1, $2, $3::jsonb) on conflict (user_id, name) do update set value = excluded.value, updated_at = now()', [userId, name, JSON.stringify(value)]);
    });
  return readPrefs(db, userId);
}
