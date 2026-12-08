/**
 * The sweep's hand-out (VAN-3072): every accepted record of a registry,
 * oldest first, so an agent reads the whole registry before it compares
 * and then walks it as a fold, asking of each record which earlier passage
 * it makes untrue. Each record comes with what it decides and the records
 * it amends, is amended by, supersedes, or names as related; what it means
 * for the code is left out, as the code itself is checked afterwards.
 * `<PREFIX>#sweep` in an outline names the pages, the open conflicts, and
 * the pairs ruled not a conflict, which a sweep never raises again;
 * `vantage_read <PREFIX>#sweep` is the first page and `#sweep.2` the next.
 * Grouping records by seam, by category, by the boxes they govern, or by
 * the words they share each kept the two sides of most known clashes
 * apart, so the hub hands the registry whole and judges nothing here.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { badRequest } from '../http.ts';
import { requireRegistry } from '../decisions/read.ts';
import { placedByIds, refOf, type PlacedRow } from '../decisions/repo.ts';
import { BUDGET } from '@vantage/mcp';

/** The most characters one page of the hand-out holds, under one read's limit with room for its header. */
const PAGE_CHARS = BUDGET.readChars - 1_000;

/**
 * A run of records in pages that each fit one read: `part` is page one,
 * `part.2` the next, and each page but the last names the read that goes
 * on. A record longer than a page has a page to itself.
 */
export function paged(head: string, blocks: readonly string[], address: string, page: number): string {
  const pages: string[][] = [[]];
  let used = head.length;
  for (const b of blocks) {
    if (pages[pages.length - 1]!.length && used + b.length + 2 > PAGE_CHARS) {
      pages.push([]);
      used = head.length;
    }
    pages[pages.length - 1]!.push(b);
    used += b.length + 2;
  }
  const at = pages[page - 1];
  if (!at) throw badRequest(`${address} has ${pages.length} page${pages.length === 1 ? '' : 's'}; read ${address}${pages.length > 1 ? ` to ${address}.${pages.length}` : ''}`);
  const more = page < pages.length ? [`--- page ${page} of ${pages.length}. more: vantage_read ${address}.${page + 1} ---`] : pages.length > 1 ? [`--- page ${page} of ${pages.length}, the last ---`] : [];
  return [`${head}${pages.length > 1 ? `  (page ${page} of ${pages.length})` : ''}`, ...at, ...more].join('\n\n');
}

/** Whether a registry part names the sweep's hand-out: `sweep`, or one of its pages, `sweep.2`. */
export const isSweepPart = (part: string | undefined): boolean => part !== undefined && /^sweep(\.\d+)?$/.test(part);

async function registryRecords(ctx: AppContext, registryId: string): Promise<PlacedRow[]> {
  return ctx.dbRead.query<PlacedRow>("select d.*, r.prefix, r.workspace_id from decisions d join decision_registries r on r.id = d.registry_id where d.registry_id = $1 and d.status = 'accepted' order by d.decided_on nulls first, d.number", [registryId]);
}

/** A record's Decision up to what it means for the code. */
const decides = (decision: string): string => decision.split(/^#+\s*what this means for the code\b.*$/im)[0]!.trim();

/** One record as a sweep reads it: its title, its day, the records it names, and what it decides. */
function recordBlock(r: PlacedRow, refs: ReadonlyMap<string, string>, amendedBy: readonly string[]): string {
  const named = (label: string, ids: readonly (string | null)[]): string[] => {
    const xs = ids.filter((x): x is string => !!x).map((id) => refs.get(id) ?? id);
    return xs.length ? [`${label}: ${xs.join(', ')}`] : [];
  };
  const links = [...named('amends', r.amends), ...named('amended by', amendedBy), ...named('supersedes', [r.supersedes_id]), ...named('related', r.related)].join('; ');
  return [`### ${refOf(r)} ${r.title}`, `decided ${r.decided_on ?? 'on no recorded day'}${links ? `; ${links}` : ''}`, '', decides(r.decision)].join('\n');
}

/** The registry's accepted records as the sweep's blocks, oldest first. */
async function blocks(ctx: AppContext, p: Principal, registryId: string): Promise<string[]> {
  const own = await registryRecords(ctx, registryId);
  const all = await placedByIds(ctx.dbRead, p.orgId, [...new Set(own.flatMap((r) => [...r.related, ...r.amends, ...(r.supersedes_id ? [r.supersedes_id] : [])]))]);
  const refs = new Map([...all, ...own].map((r) => [r.id, refOf(r)]));
  const amendedBy = new Map<string, string[]>();
  for (const r of own) for (const a of r.amends) amendedBy.set(a, [...(amendedBy.get(a) ?? []), r.id]);
  return own.map((r) => recordBlock(r, refs, amendedBy.get(r.id) ?? []));
}

/** How many pages a run of blocks takes. */
const pageCount = (head: string, bs: readonly string[], address: string): number => {
  const last = paged(head, bs, address, 1);
  const m = /page 1 of (\d+)/.exec(last);
  return m ? Number(m[1]) : 1;
};

/** The sweep's hand-out: its outline (`sweep`, as an outline asks it), or one page of the records (`sweep`, `sweep.<n>`, as a read asks it). */
export async function sweepText(ctx: AppContext, p: Principal, prefix: string, part: string, as: 'outline' | 'read'): Promise<string> {
  const { row: registry } = await requireRegistry(ctx, p, prefix, 'viewer');
  const bs = await blocks(ctx, p, registry.id);
  const address = `${registry.prefix}#sweep`;
  const head = `${registry.prefix} sweep: ${bs.length} accepted records, oldest first, each with what it decides and the records it names`;
  if (as === 'read') return paged(head, bs, address, Number(/^sweep\.(\d+)$/.exec(part)?.[1] ?? 1));
  const pages = pageCount(head, bs, address);
  const conflicts = await ctx.dbRead.query<{ number: number; state: string; lines: string[] }>("select number, state, lines from standard_conflicts where org_id = $1 and kind = 'records' and state in ('open', 'dismissed') order by number", [p.orgId]);
  const ids = [...new Set(conflicts.flatMap((c) => c.lines))];
  const refs = new Map((await placedByIds(ctx.dbRead, p.orgId, ids)).map((r) => [r.id, refOf(r)]));
  const named = (lines: readonly string[]): string => lines.map((id) => refs.get(id) ?? id).join(' and ');
  return [
    `${head}, in ${pages} page${pages === 1 ? '' : 's'}: vantage_read ${address}${pages > 1 ? ` to ${address}.${pages}` : ''}.`,
    'Read every page before you compare. Then fold one page at a time, oldest first, one answer per page: which passage of an earlier record does each record on it make untrue, through every lens of guide#conflicts-between-records? File that page\'s clashes at conflicts with your pick before the next page.',
    '',
    `Open conflicts: ${conflicts.filter((c) => c.state === 'open').map((c) => `conflicts/${c.number} ${named(c.lines)}`).join('; ') || 'none'}`,
    `Ruled not a conflict, never raised again: ${conflicts.filter((c) => c.state === 'dismissed').map((c) => `conflicts/${c.number} ${named(c.lines)}`).join('; ') || 'none'}`,
  ].join('\n');
}
