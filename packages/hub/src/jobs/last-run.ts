/**
 * Each install's last fire, as a job's row shows it (VAN-3112): when it
 * fired, how it went, the run's page when the run reached the hub, and
 * the items the run made. A personal job's is one person's own last fire:
 * the reader's, or each person's for a Platform admin who reads them all.
 */
import type { AppContext } from '../context.ts';
import type { Install } from './install.ts';
import { jobRuns } from './meter.ts';
import { eventOf, keyed, runKeys } from '../models/event-keys.ts';

export interface LastRun {
  readonly run: string;
  readonly at: string;
  /** What the runtime says of it, or `sent` while it says nothing. */
  readonly state: string;
  readonly held: string | null;
  readonly refused: string | null;
  /** The run reached the hub, so /runs/<run> opens it. */
  readonly page: boolean;
  /** The items it made, oldest first, and how many past those. */
  readonly made: readonly { readonly key: string; readonly workspace: string }[];
  readonly more: number;
}

/** Items a row names before it says "and N more". */
const MADE_SHOWN = 3;

/** Where a job's last run sits in the map: a workspace job by its id, a personal job by its id and its person's address. */
export const lastKey = (install: string, person?: string): string => (person === undefined ? install : `${install} ${person}`);

/** Each install's last fire: a personal job's for the reader by user id, or for every person it serves with null. */
export async function lastRuns(ctx: AppContext, orgId: string, installs: readonly Install[], reader: string | null): Promise<Map<string, LastRun>> {
  if (!installs.length) return new Map();
  const fires = await ctx.dbRead.query<{ install_id: string; person: string | null; run: string; at: Date; held: string | null; refused: string | null; page: boolean }>(
    `select distinct on (f.install_id, f.person) f.install_id, coalesce(lower(u.email), f.person) as person, f.run, f.at, f.held, f.refused, exists (select 1 from runs r where r.org_id = $1 and r.id = f.run) as page
       from job_fires f join job_installs i on i.id = f.install_id left join users u on u.id = f.person
      where f.org_id = $1 and f.install_id = any($2::text[]) and (case when i.mode = 'personal' then ($3::text is null or f.person = $3) else f.person is null end)
      order by f.install_id, f.person, f.at desc`,
    [orgId, installs.map((i) => i.id), reader],
  );
  if (!fires.length) return new Map();
  const [made, catalog] = await Promise.all([
    ctx.dbRead.query<{ run: string; key: string; workspace: string }>(
      `select e.run, i.key, w.slug as workspace from ${keyed('$1', runKeys('$2'), true)} k ${eventOf('k', 'e')} join items i on i.id = e.item_id join workspaces w on w.id = i.workspace_id
        where e.type = 'created' order by e.at`,
      [orgId, fires.map((f) => f.run)],
    ),
    jobRuns(ctx, orgId),
  ]);
  const stateOf = new Map((catalog?.rows ?? []).filter((r) => r.run).map((r) => [r.run!, r.state]));
  return new Map(
    fires.map((f) => {
      const mine = made.filter((m) => m.run === f.run);
      return [lastKey(f.install_id, f.person ?? undefined), { run: f.run, at: new Date(f.at).toISOString(), state: stateOf.get(f.run) ?? 'sent', held: f.held, refused: f.refused, page: f.page, made: mine.slice(0, MADE_SHOWN).map((m) => ({ key: m.key, workspace: m.workspace })), more: Math.max(0, mine.length - MADE_SHOWN) }];
    }),
  );
}
