/**
 * What a person still lacks before Sprout can help them (VAN-5021 point
 * 19): they never opened the hub, or an app of theirs wants a sign-in. An
 * admin reads how many, and one person's on that person's help page.
 */
import type { Db } from '../../db/db.ts';
import { dayOf } from '../../day.ts';
import { dayFrom, type PersonUse } from './facts.ts';

/** A person's own tools as one: they share a sign-in, so a day that could not be read for the want of it names no app. */
export const OWN_TOOLS = 'tools';

/** The apps that want a person's sign-in, by the person: what their own day last read says, and what a call of theirs answered this week. */
export async function wantSignIn(db: Db, orgId: string, today = dayOf()): Promise<Map<string, ReadonlySet<string>>> {
  const rows = await db.query<{ id: string; app: string }>(
    `select distinct f.user_id as id, f.app from sprout_tool_fails f join users u on u.id = f.user_id
      where f.org_id = $1 and f.kind = 'signin' and f.at >= $2::date and u.disabled_at is null
        and not exists (select 1 from sprout_turn_rows t, jsonb_each(t.acts) a where t.org_id = $1 and t.user_id = f.user_id and t.created_at > f.at and split_part(a.key, '/', 1) = f.app and (a.value->>'calls')::int > (a.value->>'errors')::int)
     union
     select d.user_id, '${OWN_TOOLS}' from (select distinct on (user_id) user_id, reads from day_copies where org_id = $1 order by user_id, day desc) d join users u on u.id = d.user_id
      where u.disabled_at is null and d.reads @> '[{"gap": "sign-in"}]'`,
    [orgId, dayFrom(today, -14)],
  );
  const out = new Map<string, Set<string>>();
  for (const r of rows) out.set(r.id, (out.get(r.id) ?? new Set()).add(r.app));
  return out;
}

export interface Readiness {
  readonly people: number;
  readonly ready: number;
  /** People who never opened the hub. */
  readonly never: number;
  /** How many want a sign-in, by app; one who never opened the hub counts there alone. */
  readonly signIn: readonly { readonly app: string; readonly n: number }[];
  /** Everyone who lacks something. */
  readonly lacking: readonly { readonly id: string; readonly never: boolean; readonly apps: readonly string[] }[];
}

export function readiness(who: readonly PersonUse[], want: ReadonlyMap<string, ReadonlySet<string>>): Readiness {
  const lacking = who.flatMap((u) => (!u.signed ? [{ id: u.id, never: true, apps: [] }] : want.has(u.id) ? [{ id: u.id, never: false, apps: [...want.get(u.id)!] }] : []));
  const by = new Map<string, number>();
  for (const l of lacking) for (const app of l.apps) by.set(app, (by.get(app) ?? 0) + 1);
  return { people: who.length, ready: who.length - lacking.length, never: lacking.filter((l) => l.never).length, signIn: [...by].map(([app, n]) => ({ app, n })).sort((a, b) => b.n - a.n), lacking };
}
