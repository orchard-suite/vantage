/**
 * Labor cost by program and month as the catalog's `vantage_labor`
 * (ORC-4012, VAN-3097): one entity per program, month, and currency, the
 * sum of the labor cost the time system computed for the projects whose
 * charge lines the program lists. It names no person and no rate; who reads
 * it is the catalog's access on the kind. A project no program lists is
 * left out.
 */
import type { AppContext } from '../context.ts';
import { programsOfLines } from '../time/utilization.ts';
import { PREFIX } from './kinds.ts';
import type { Entity } from './inventory.ts';

/** The `vantage_labor` entities of one organization, in a stable order. */
export async function laborOf(ctx: AppContext, orgId: string): Promise<Entity[]> {
  const org = (await ctx.dbRead.query<{ slug: string }>('select slug from orgs where id = $1', [orgId]))[0]?.slug;
  if (!org) return [];
  const costs = await ctx.dbRead.query<{ source_id: string; project: string; month: string; amount: number; currency: string }>('select source_id, project, month, amount, currency from time_labor where org_id = $1', [orgId]);
  if (!costs.length) return [];
  // A project's program is the one that lists its project id; a task code narrows a line, never a project's cost.
  const projects = await ctx.dbRead.query<{ source_id: string; project: string; project_id: string }>('select distinct source_id, project, project_id from time_lines where org_id = $1', [orgId]);
  const programOf = await programsOfLines(ctx, orgId, projects.map((x) => ({ source_id: x.source_id, id: x.project, project_id: x.project_id, task_code: null })));
  const names = new Map((await ctx.dbRead.query<{ id: string; name: string }>('select id, name from scopes where org_id = $1', [orgId])).map((s) => [s.id, s.name]));
  const sums = new Map<string, { program: string; month: string; currency: string; amount: number }>();
  for (const c of costs) {
    const program = programOf.get(`${c.source_id}|${c.project}`);
    if (!program) continue;
    const key = `${program}/${c.month}/${c.currency}`;
    const was = sums.get(key);
    sums.set(key, { program, month: c.month, currency: c.currency, amount: (was?.amount ?? 0) + Number(c.amount) });
  }
  return [...sums.entries()]
    .map(([key, s]): Entity => ({
      blueprint: `${PREFIX}labor`,
      key: `${org}/${key}`,
      title: `${names.get(s.program) ?? s.program}, ${s.month}`,
      fields: { scope: s.program, month: s.month, amount: Math.round(s.amount * 100) / 100, currency: s.currency },
      relations: {},
    }))
    .sort((a, b) => a.key.localeCompare(b.key));
}
