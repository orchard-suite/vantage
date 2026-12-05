/**
 * What the admin console says about tracked work (VAN-3059, VAN-2013,
 * VAN-3062): each kind's flow in a line with a link to its flow page, who
 * may approve in this hub, and for each connector that reads a catalog's
 * deployments, how many it read and where they ran.
 */
import type { Db } from '../db/db.ts';
import type { KindRow } from '../tracking/kinds.ts';
import { escapeHtml } from './html.ts';
import { plural, when } from './library.ts';
import { flowHref, flowSummary } from './flow-page.ts';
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

/** One line under a connector that reads deployments. */
export function deploymentsLine(d: ReadDeployments | undefined, now: number): string {
  return d ? `<span>${escapeHtml(deploymentsText(d, now))}</span>` : '';
}

/** The hub's approval rule, as the admin console states it. */
export const APPROVAL_RULE = 'The agent that asked for an item never approves it. The person who asked approves an agent\'s submission. A person approves their own submission only where a gate or the workspace allows it.';

/** A workspace's kinds of work, each with how it flows. */
export function kindsSection(slug: string, kinds: readonly KindRow[], selfApprove: boolean): string {
  const rows = kinds.map((k) => {
    const d = k.definition;
    const gates = d.moves.filter((m) => m.approval && m.label !== 'send back').map((m) => `${d.states.find((s) => s.id === m.from)?.text ?? m.from}: ${gateText(m, d.roles, selfApprove).who}, ${gateText(m, d.roles, selfApprove).self}`);
    const stages = d.states.filter((s) => s.class !== 'parked').map((s) => s.text).join(' → ');
    return `<li class="flow"><div class="flow-what"><b><a class="link" href="${escapeHtml(flowHref(slug, k.prefix))}">${escapeHtml(k.prefix)} ${escapeHtml(k.name)}</a></b><span>${escapeHtml(stages)}</span><span>${flowSummary(d.states, d.moves, d.roles)}</span>${gates.length ? `<span>Gates: ${escapeHtml(gates.join('; '))}</span>` : ''}</div></li>`;
  });
  const none = '<p class="none-line">No kinds of work here.</p>';
  return `<section class="adm-sec" aria-labelledby="s-work"><h2 class="sec" id="s-work">How work flows <span class="tally">${kinds.length}</span></h2><p class="sec-note">${escapeHtml(APPROVAL_RULE)} ${selfApprove ? 'This workspace allows self approval at every gate.' : 'This workspace does not allow self approval; a gate may.'}</p>${rows.length ? `<ul class="flows">${rows.join('')}</ul>` : none}</section>`;
}
