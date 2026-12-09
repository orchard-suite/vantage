/**
 * What the admin console says about tracked work (VAN-3059, VAN-2031,
 * VAN-3062): each kind's flow in a line with a link to its flow page, who
 * may approve in this hub, and for each connector that reads a catalog's
 * deployments, how many it read and where they ran.
 */
import type { Db } from '../db/db.ts';
import type { KindRow } from '../tracking/kinds.ts';
import { plural, when } from './library.ts';
import { flowHref, flowSummaryText } from './flow-page.ts';
import { gateText } from '../flow/svg.ts';

/** What a connector read of a catalog's deployments. */
export interface ReadDeployments {
  readonly count: number;
  readonly failed: number;
  readonly environments: readonly string[];
  readonly newest: Date;
}

/** Per source, the deployments it read. */
export async function deploymentsBySource(db: Db, orgId: string): Promise<Map<string, ReadDeployments>> {
  const rows = await db.query<{ source_id: string; count: number; failed: number; environments: string[]; newest: Date }>(
    "select source_id, count(*)::int as count, count(*) filter (where status = 'failed')::int as failed, array_agg(distinct environment order by environment) as environments, max(at) as newest from deployments where org_id = $1 group by source_id",
    [orgId],
  );
  return new Map(rows.map((r) => [r.source_id, { count: Number(r.count), failed: Number(r.failed), environments: r.environments, newest: new Date(r.newest) }]));
}

/** What a connector that reads deployments read, in a sentence. */
export function deploymentsText(d: ReadDeployments, now: number): string {
  return `Reads the catalog's deployments for delivery paths: ${plural(d.count, 'deployment')}${d.failed ? `, ${d.failed} failed` : ''}, to ${d.environments.join(', ')}; newest ${when(d.newest, now).toLowerCase()}. Only a deployment that succeeded is evidence.`;
}

/** The hub's approval rule, as the admin console states it. */
export const APPROVAL_RULE = 'A person approves their own submission and their agents\', and an agent in their session approves for them, unless the step or the workspace turns self approval off. A job, or an agent working alone, never approves.';

/** A kind of work and how it flows, as the admin console lists it. */
export interface KindLine {
  readonly address: string;
  readonly name: string;
  readonly href: string;
  /** Its stages in order, parked ones left out. */
  readonly stages: string;
  readonly summary: string;
  /** A gate has nobody to approve it. */
  readonly nobody: boolean;
  /** Each gate: its stage, who approves, and whether they may approve their own. */
  readonly gates: readonly string[];
}

/** A workspace's kinds of work, each with how it flows; `selfApprove` is whether the workspace allows self approval (VAN-2031). */
export function kindLines(slug: string, kinds: readonly KindRow[], selfApprove: boolean): KindLine[] {
  return kinds.map((k) => {
    const d = k.definition;
    const s = flowSummaryText(d.states, d.moves, d.roles);
    return {
      address: k.address,
      name: k.name,
      href: flowHref(slug, k.address),
      stages: d.states.filter((x) => x.class !== 'parked').map((x) => x.text).join(' → '),
      summary: s.text,
      nobody: s.nobody,
      gates: d.moves.filter((m) => m.approval && m.label !== 'send back').map((m) => `${d.states.find((x) => x.id === m.from)?.text ?? m.from}: ${gateText(m, d.roles, selfApprove).who}, ${gateText(m, d.roles, selfApprove).self}`),
    };
  });
}
