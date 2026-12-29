/** Whether badges keep up and are looked at, for each organization that has them on (VAN-5101): counts of people, and never who. */
import type { Db } from '../db/db.ts';
import { HERE } from './people.ts';

export const LOOKS = ['here', 'holding', 'looked'] as const;

export interface BadgeMeasures extends Record<(typeof LOOKS)[number], number> {
  readonly org: string;
  /** How long the person who waited longest has waited to be worked out. */
  readonly waitSeconds: number;
}

export async function badgeMeasures(db: Db): Promise<BadgeMeasures[]> {
  const rows = await db.query<{ org: string; wait: number; here: number; holding: number; looked: number }>(
    `select o.org_id as org, coalesce(extract(epoch from now() - min(b.wanted_at) filter (where u.disabled_at is null)), 0)::float8 as wait, count(*) filter (where ${HERE})::int as here,
        count(*) filter (where ${HERE} and exists (select 1 from badge_awards a where a.user_id = b.user_id))::int as holding, count(*) filter (where ${HERE} and b.looked_at is not null)::int as looked
       from badge_orgs o join badge_people b on b.org_id = o.org_id join users u on u.id = b.user_id where o.state <> 'off' group by 1`,
  );
  return rows.map(({ wait, ...m }) => ({ ...m, waitSeconds: Math.max(0, wait) }));
}
