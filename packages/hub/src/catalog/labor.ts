/**
 * Labor cost by program and month as the catalog's `vantage_labor`
 * (ORC-4012, VAN-3097): one entity per program, month, and currency, the
 * sum of the labor cost the time system computed for each project whose
 * charge line at `time` the program names with no task, code, or service
 * item under it, since a project's cost cannot be split by task. It names
 * no person and no rate; who reads it is the catalog's access on the kind.
 * A project no program names that way is left out.
 */
import type { AppContext } from '../context.ts';
import { programOf } from '../time/charge.ts';
import { timeSetting } from '../time/settings.ts';
import { PREFIX } from './kinds.ts';
import type { Entity } from './inventory.ts';

/** The `vantage_labor` entities of one organization, in a stable order. */
export async function laborOf(ctx: AppContext, orgId: string): Promise<Entity[]> {
  const org = (await ctx.dbRead.query<{ slug: string }>('select slug from orgs where id = $1', [orgId]))[0]?.slug;
  if (!org) return [];
  const costs = await ctx.dbRead.query<{ project: string; project_id: string | null; project_name: string | null; month: string; amount: number; currency: string }>(
    'select c.project, l.project_id, l.project_name, c.month, c.amount, c.currency from time_labor c left join lateral (select project_id, project_name from time_lines l where l.source_id = c.source_id and l.project = c.project limit 1) l on true where c.org_id = $1',
    [orgId],
  );
  if (!costs.length) return [];
  const setting = await timeSetting(ctx.dbRead, orgId);
  const names = new Map((await ctx.dbRead.query<{ id: string; name: string }>('select id, name from scopes where org_id = $1', [orgId])).map((s) => [s.id, s.name]));
  const sums = new Map<string, { program: string; month: string; currency: string; amount: number }>();
  for (const c of costs) {
    const program = programOf(setting, { projectId: c.project_id ?? c.project, projectName: c.project_name }, `${c.month}-01`, true);
    if (!program) continue;
    const key = `${program}/${c.month}/${c.currency}`;
    sums.set(key, { program, month: c.month, currency: c.currency, amount: (sums.get(key)?.amount ?? 0) + Number(c.amount) });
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
