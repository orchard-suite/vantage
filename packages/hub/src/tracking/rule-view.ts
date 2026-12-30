/**
 * A kind's rules as a person and an agent read them (VAN-3176): each in one
 * sentence, with how often it ran, when it last ran, and why it stopped.
 * The lifecycle page draws them, and `<space>#rules` lists a space's.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { requireWorkspace } from '../authz.ts';
import { clockOf } from '../day.ts';
import { flowHref } from '../web/flow-page.ts';
import type { KindRow } from './kinds.ts';
import { ruleSentence } from './rules.ts';

export interface RuleView {
  readonly id: string;
  readonly name: string;
  /** What starts it, what must hold, and what it does. */
  readonly says: string;
  readonly runs: number;
  /** When it last ran, as a clock reads it. */
  readonly last?: string;
  /** Why its last run failed. */
  readonly error?: string;
  /** Kept and never run (`off`), or stopped by the hub after failing again and again (`stopped`). */
  readonly state: 'on' | 'off' | 'stopped';
  /** It came from the team's tracker. */
  readonly copied?: true;
}

export async function rulesOf(db: Db, kind: Pick<KindRow, 'id' | 'definition'>): Promise<RuleView[]> {
  const rules = kind.definition.rules ?? [];
  if (!rules.length) return [];
  const rows = new Map((await db.query<{ rule_id: string; runs: number; last_run_at: Date | null; last_error: string | null; stopped_at: Date | null }>('select rule_id, runs, last_run_at, last_error, stopped_at from kind_rules where kind_id = $1', [kind.id])).map((r) => [r.rule_id, r]));
  return rules.map((r) => {
    const s = rows.get(r.id);
    return { id: r.id, name: r.name, says: ruleSentence(r, kind.definition), runs: s?.runs ?? 0, ...(s?.last_run_at ? { last: clockOf(new Date(s.last_run_at)) } : {}), ...(s?.last_error ? { error: s.last_error } : {}), state: r.off ? 'off' : s?.stopped_at ? 'stopped' : 'on', ...(r.from ? { copied: true as const } : {}) };
  });
}

/** How a rule stands, in a few words. */
export function ruleStands(r: RuleView): string {
  const ran = r.runs ? `Ran ${r.runs} time${r.runs === 1 ? '' : 's'}, last ${r.last}` : 'Never ran';
  if (r.state === 'off') return `Off. ${ran}`;
  if (r.state === 'stopped') return `Stopped after failing again and again: ${r.error}. ${ran}`;
  return r.error ? `${ran}. Its last run failed: ${r.error}` : ran;
}

/** A space's rules at `<space>#rules`, by kind, for anyone who may read the space. */
export async function workspaceRules(ctx: AppContext, p: Principal, slug: string): Promise<string> {
  const ws = await requireWorkspace(ctx.db, p, slug, 'viewer');
  const kinds = (await ctx.dbRead.query<KindRow>('select * from item_kinds where org_id = $1 and workspace_id = $2 order by address', [p.orgId, ws.id])).filter((k) => k.definition.rules?.length);
  if (!kinds.length) return `${ws.slug}: no kind here holds a rule. A rule is data in a kind's file: guide#rules`;
  const lines = [`${ws.slug}: the rules its kinds hold, each run by the hub with no model call (guide#rules)`];
  for (const k of kinds) {
    lines.push('', `${k.address}  ${k.name}  ${new URL(`${flowHref(ws.slug, k.address)}#rules`, ctx.config.PUBLIC_URL).toString()}`);
    for (const r of await rulesOf(ctx.dbRead, k)) lines.push(`  ${r.id}  ${r.name}`, `    ${r.says}`, `    ${ruleStands(r)}`);
  }
  return lines.join('\n');
}
