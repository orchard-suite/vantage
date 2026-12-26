/**
 * The sweep's hand-out (VAN-3072): every accepted record of a registry,
 * oldest first, which an agent walks as a fold, asking of each record which
 * earlier passage it makes untrue, then searches for what a fold misses.
 * Each record comes with what it decides and the records it supersedes or
 * names as related; what it means for the code is left out, as the code
 * itself is checked afterwards.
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
export function paged(head: string, blocks: readonly string[], address: string, page: number, after?: { readonly more: string; readonly last: string }): string {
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
  const more =
    page < pages.length
      ? [`--- page ${page} of ${pages.length}. ${after ? `${after.more} Then: ` : 'more: '}vantage_read ${address}.${page + 1} ---`]
      : pages.length > 1 || after
        ? [`--- page ${page} of ${pages.length}, the last${after ? `. ${after.last}` : ''} ---`]
        : [];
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
function recordBlock(r: PlacedRow, refs: ReadonlyMap<string, string>): string {
  const named = (label: string, ids: readonly (string | null)[]): string[] => {
    const xs = ids.filter((x): x is string => !!x).map((id) => refs.get(id) ?? id);
    return xs.length ? [`${label}: ${xs.join(', ')}`] : [];
  };
  const links = [...named('supersedes', [r.supersedes_id]), ...named('related', r.related)].join('; ');
  return [`### ${refOf(r)} ${r.title}`, `decided ${r.decided_on ?? 'on no recorded day'}${links ? `; ${links}` : ''}`, '', decides(r.decision)].join('\n');
}

/** The registry's accepted records as the sweep's blocks, oldest first. */
async function blocks(ctx: AppContext, p: Principal, registryId: string): Promise<string[]> {
  const own = await registryRecords(ctx, registryId);
  const all = await placedByIds(ctx.dbRead, p.orgId, [...new Set(own.flatMap((r) => [...r.related, ...(r.supersedes_id ? [r.supersedes_id] : [])]))]);
  const refs = new Map([...all, ...own].map((r) => [r.id, refOf(r)]));
  return own.map((r) => recordBlock(r, refs));
}

/**
 * What each page says after its records, so the agent reads each step
 * where it acts on it: fold this page now, before the next read. An agent
 * told to read the whole registry first judges it in one answer and stops
 * early; one asked again for pages it holds skips them.
 */
const fold = (prefix: string) =>
  ({
    more: 'Fold this page now: for each record on it, which passage of an earlier record, on this page or before, it makes untrue, one line per candidate through every lens, naming every record that breaks the same passage; file its clashes.',
    last: `Fold this page now and file its clashes. Then cast the nets the decide skill names over ${prefix}, and finish.`,
  }) as const;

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
  if (as === 'read') return paged(head, bs, address, Number(/^sweep\.(\d+)$/.exec(part)?.[1] ?? 1), fold(registry.prefix));
  const pages = pageCount(head, bs, address);
  const conflicts = await ctx.dbRead.query<{ number: number; state: string; lines: string[] }>("select number, state, lines from standard_conflicts where org_id = $1 and kind = 'records' and state in ('open', 'dismissed') order by number", [p.orgId]);
  const ids = [...new Set(conflicts.flatMap((c) => c.lines))];
  const refs = new Map((await placedByIds(ctx.dbRead, p.orgId, ids)).map((r) => [r.id, refOf(r)]));
  const named = (lines: readonly string[]): string => lines.map((id) => refs.get(id) ?? id).join(' and ');
  return [
    `${head}, in ${pages} page${pages === 1 ? '' : 's'}: vantage_read ${address}${pages > 1 ? ` to ${address}.${pages}` : ''}.`,
    "Fold each page as you read it, one answer per page, oldest first: which passage of an earlier record does each record on it make untrue, through every lens of guide#conflicts-between-records? File that page's clashes at conflicts with your pick before the next read; each page says its step at its foot. After the last page, cast the nets the decide skill names.",
    '',
    `Open conflicts: ${conflicts.filter((c) => c.state === 'open').map((c) => `conflicts/${c.number} ${named(c.lines)}`).join('; ') || 'none'}`,
    `Ruled not a conflict, never raised again: ${conflicts.filter((c) => c.state === 'dismissed').map((c) => `conflicts/${c.number} ${named(c.lines)}`).join('; ') || 'none'}`,
  ].join('\n');
}
