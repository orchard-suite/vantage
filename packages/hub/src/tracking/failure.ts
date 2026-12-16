/**
 * Failed delivery is evidence (VAN-3064). An item that waits at a state a
 * proof move leaves for a stage, where a deployment to the stage's tier in
 * one of its repositories failed, or a check the stage names failed, since
 * it came to wait there, goes back to the state it came from. The item
 * keeps the failure (the stage, what failed, and its link) until newer
 * evidence for that stage succeeds.
 */
import type { Db } from '../db/db.ts';
import type { CheckResult } from './evidence.ts';
import type { Failed } from './failed-shape.ts';
import type { KindDef } from './kinds.ts';
import type { ItemState } from './state.ts';

/** Where a failure sends an item back to, what failed, and when. */
export interface SendBack {
  readonly to: string;
  readonly failed: Omit<Failed, 'at'>;
  readonly at: string;
}

/** The stages an item waits for where it stands: each one a proof move leads into from its state. */
export function awaited(def: Pick<KindDef, 'states' | 'moves'>, state: string): KindDef['states'] {
  const into = new Set(def.moves.filter((m) => m.from === state && (m.who ?? []).includes('proof')).map((m) => m.to));
  return def.states.filter((s) => into.has(s.id) && s.evidence?.length);
}

/** The failure, if any, that sends the item back now; the newest when several do. */
export async function sendBack(db: Db, orgId: string, def: Pick<KindDef, 'states' | 'moves'>, s: Pick<ItemState, 'state' | 'class' | 'enteredFrom' | 'stateSince'>, repositories: readonly string[], checks: readonly CheckResult[]): Promise<SendBack | undefined> {
  const back = s.enteredFrom;
  if (s.class !== 'in-progress' || !back || back === s.state || !def.states.some((x) => x.id === back)) return undefined;
  const found: SendBack[] = [];
  for (const stage of awaited(def, s.state)) {
    for (const e of stage.evidence ?? []) {
      const c = e.check ? checks.find((x) => x.name === e.check) : undefined;
      if (c && !c.pass && c.at > s.stateSince) found.push({ to: back, at: c.at, failed: { stage: stage.id, what: `check ${c.name} failed${c.error ? `: ${c.error}` : ''}`, check: c.name } });
      if (e.deployment === undefined || !repositories.length) continue;
      const tier = e.deployment.toLowerCase();
      // The newest deployment to the tier in one of its repositories since it came to wait, when it failed.
      const row = (
        await db.query<{ status: string; at: Date; url: string | null; repository: string }>(
          'select status, at, url, repository from deployments where org_id = $1 and repository = any($2::text[]) and coalesce(tier, environment) = $3 and at > $4 order by at desc limit 1',
          [orgId, [...repositories], tier, s.stateSince],
        )
      )[0];
      if (row?.status === 'failed') found.push({ to: back, at: new Date(row.at).toISOString(), failed: { stage: stage.id, what: `the deployment of ${row.repository} to ${tier} failed`, ...(row.url ? { link: row.url } : {}) } });
    }
  }
  return found.sort((a, b) => b.at.localeCompare(a.at))[0];
}
