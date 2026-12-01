/**
 * The sweep's hand-out (VAN-3072): a registry's records seam by seam, so
 * an agent reading for clashes in meaning reads the records that decide
 * one seam together. `<PREFIX>#seams` lists the seams of the registry's
 * spine with the records on each, the records on no seam, the open
 * conflicts, and the pairs ruled not a conflict, which a sweep never
 * raises again. `<PREFIX>#seam-<n>` hands one seam's records with what
 * each decides; `<PREFIX>#seam-off-<digit>` the records of one category
 * on no seam. Each comes in pages that fit one read (`seam-off-3.2`). The hub judges nothing here.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { badRequest } from '../http.ts';
import { requireRegistry } from '../decisions/read.ts';
import { categoryOf } from '../decisions/numbering.ts';
import { placedByIds, refOf, type PlacedRow } from '../decisions/repo.ts';
import { BUDGET } from '@vantage/mcp';
import { SPINE, spineSeams } from './seams.ts';

/** The most characters one page of a seam holds, under one read's limit with room for its header. */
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

/** Whether a registry part names the sweep's hand-out. */
export const isSeamPart = (part: string | undefined): boolean => part !== undefined && /^seams?(-|$)/.test(part);

const head = (r: PlacedRow): string => `${refOf(r)}  ${r.status}  ${r.title}`;

async function registryRecords(ctx: AppContext, registryId: string): Promise<PlacedRow[]> {
  return ctx.dbRead.query<PlacedRow>("select d.*, r.prefix, r.workspace_id from decisions d join decision_registries r on r.id = d.registry_id where d.registry_id = $1 and d.status = 'accepted' order by d.number", [registryId]);
}

/** One record as a sweep reads it: what it is, what it names, and its prose. */
function recordBlock(r: PlacedRow, refs: ReadonlyMap<string, string>): string {
  const named = (label: string, ids: readonly (string | null)[]): string[] => {
    const xs = ids.filter((x): x is string => !!x).map((id) => refs.get(id) ?? id);
    return xs.length ? [`${label}: ${xs.join(', ')}`] : [];
  };
  const links = [...named('amends', r.amends), ...named('supersedes', [r.supersedes_id]), ...named('related', r.related)].join('; ');
  // A clash can sit in any part of a record, so a sweep reads what it decides, why, and what follows.
  const part = (name: string, text: string): string[] => (text.trim() ? ['', `#### ${name}`, '', text.trim()] : []);
  return [`### ${refOf(r)} ${r.title}`, `${r.status}, decided ${r.decided_on ?? 'on no recorded day'}${links ? `; ${links}` : ''}`, ...part('Context', r.context), ...part('Decision', r.decision), ...part('Consequences', r.consequences)].join('\n');
}

/** The text of a sweep part: the seams, one seam, or one category of the records on no seam. */
export async function seamText(ctx: AppContext, p: Principal, prefix: string, part: string): Promise<string> {
  const { row: registry, workspace } = await requireRegistry(ctx, p, prefix, 'viewer');
  const seams = await spineSeams(ctx, ctx.dbRead, p.orgId, registry.workspace_id);
  if (!seams.length) return `${registry.prefix} has no spine: its workspace keeps no document ${workspace}/${SPINE} whose pages cite records on bullets that start with a bold name or on table rows. Sweep it by category instead: vantage_outline ${registry.prefix}#<digit>.`;
  const own = await registryRecords(ctx, registry.id);
  const all = await placedByIds(ctx.dbRead, p.orgId, [...new Set([...seams.flatMap((s) => s.ids), ...own.flatMap((r) => [...r.related, ...r.amends, ...(r.supersedes_id ? [r.supersedes_id] : [])])])]);
  const refs = new Map([...all, ...own].map((r) => [r.id, refOf(r)]));
  const onSpine = new Set(seams.flatMap((s) => s.ids));
  const off = own.filter((r) => !onSpine.has(r.id));
  if (part === 'seams' || part === 'seam') {
    const conflicts = await ctx.dbRead.query<{ number: number; state: string; lines: string[]; note: string | null }>("select number, state, lines, note from standard_conflicts where org_id = $1 and kind = 'records' and state in ('open', 'dismissed') order by number", [p.orgId]);
    const named = (ids: readonly string[]): string => ids.map((id) => refs.get(id) ?? id).join(' and ');
    return [
      `${registry.prefix}: ${seams.length} seams on ${workspace}/${SPINE}, ${own.length} accepted records, ${off.length} on no seam.`,
      'Read each seam whole (vantage_read <PREFIX>#seam-<n>), compare what its records decide with each other and with what you read on earlier seams, and file each clash at conflicts with your pick (guide#conflicts-between-records).',
      '',
      ...seams.map((s) => `seam-${s.n}  ${s.name}  ${s.ids.map((id) => refs.get(id) ?? id).join(', ')}`),
      '',
      `On no seam, by category (vantage_read ${registry.prefix}#seam-off-<digit>): ${[...new Set(off.map((r) => categoryOf(r.number)))].map((d) => `${d} (${off.filter((r) => categoryOf(r.number) === d).length})`).join(', ') || 'none'}`,
      '',
      `Open conflicts: ${conflicts.filter((c) => c.state === 'open').map((c) => `conflicts/${c.number} ${named(c.lines)}`).join('; ') || 'none'}`,
      `Ruled not a conflict, never raised again: ${conflicts.filter((c) => c.state === 'dismissed').map((c) => `conflicts/${c.number} ${named(c.lines)}`).join('; ') || 'none'}`,
    ].join('\n');
  }
  const offDigit = /^seam-off-(\d)(?:\.(\d+))?$/.exec(part);
  if (offDigit) {
    const rows = off.filter((r) => categoryOf(r.number) === Number(offDigit[1]));
    return paged(`${registry.prefix} category ${offDigit[1]}, on no seam: ${rows.length} accepted records`, rows.map((r) => recordBlock(r, refs)), `${registry.prefix}#seam-off-${offDigit[1]}`, Number(offDigit[2] ?? 1));
  }
  const n = /^seam-(\d+)(?:\.(\d+))?$/.exec(part);
  const seam = n ? seams.find((s) => s.n === Number(n[1])) : undefined;
  if (!seam) throw badRequest(`${registry.prefix}#${part} is not a seam; ${registry.prefix}#seams lists them (seam-1 to seam-${seams.length}, and seam-off-<digit>)`);
  const rows = new Map((await placedByIds(ctx.dbRead, p.orgId, seam.ids)).map((r) => [r.id, r]));
  const records = seam.ids.flatMap((id) => (rows.has(id) ? [rows.get(id)!] : []));
  return paged(`seam-${seam.n}  ${seam.name}  (${seam.page})\n${records.map(head).join('\n')}`, records.map((r) => recordBlock(r, refs)), `${registry.prefix}#seam-${seam.n}`, Number(n![2] ?? 1));
}
