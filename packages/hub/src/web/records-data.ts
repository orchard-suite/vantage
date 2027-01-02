/**
 * What a list of records reads beside the records (VAN-5017): who may rule
 * each one, how many cite it, what its rule excuses, and what breaks it
 * now. The list's page reads all of it. A record's page reads
 * only what the filter it was opened from needs, to step through the same
 * list.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { SILENT, breakCounts, countOf } from '../catalog/breaks.ts';
import { listDecisions, listRegistries } from '../decisions/read.ts';
import { againstCounts } from '../decisions/items.ts';
import { ruleableIds } from '../decisions/rule.ts';
import { listTies } from '../decisions/ties.ts';
import type { Decision } from '../decisions/types.ts';
import { readableExceptions, standardReader } from '../standards/access.ts';
import { inForceExceptions } from '../standards/exceptions.ts';
import { NO_RECORD_FACTS, isWhole, listed, type RecordFacts, type RecordsFilter, type Show } from './records-page.ts';

/** The records of a list and who may rule each. */
export async function readList(ctx: AppContext, p: Principal, prefix: string): Promise<{ readonly all: Decision[]; readonly ruleable: ReadonlySet<string> }> {
  const all = await listDecisions(ctx, p, prefix);
  return { all, ruleable: await ruleableIds(ctx.dbRead, p, all.filter((d) => d.status === 'proposed').map((d) => d.id)) };
}

/** The records whose rule something is excused from now, where the reader may see the exception. */
async function excusedIn(ctx: AppContext, p: Principal, all: readonly Decision[]): Promise<Set<string>> {
  const ids = new Set(all.map((d) => d.id));
  const rows = (await inForceExceptions(ctx.dbRead, p.orgId)).filter((e) => ids.has(e.line));
  return new Set(rows.length ? (await readableExceptions(ctx.dbRead, p.orgId, await standardReader(ctx.dbRead, p), rows)).map((x) => x.row.line) : []);
}

/** The facts of a list: all of them, or only those one filter reads. `silent` when the catalog did not answer. */
export async function listFacts(ctx: AppContext, p: Principal, all: readonly Decision[], only?: Show): Promise<{ readonly facts: RecordFacts; readonly silent: boolean }> {
  const wants = (s: Show): boolean => !only || only === s;
  const [ties, excused, counts, against] = await Promise.all([
    wants('stale') ? listTies(ctx, p, all) : NO_RECORD_FACTS,
    wants('excused') ? excusedIn(ctx, p, all) : NO_RECORD_FACTS.excused,
    wants('broken') ? breakCounts(ctx, p) : undefined,
    wants('broken') ? againstCounts(ctx, p, all.map((d) => d.id)) : undefined,
  ]);
  const checks = counts && counts !== SILENT ? counts : undefined;
  // What a record's own page counts: the checks that fail, and the open work that goes against a line.
  const breaks = checks || against?.size ? new Map(all.map((d) => [d.id, (checks ? countOf(checks, [d.ref, ...d.aliases]) : 0) + (against?.get(d.id) ?? 0)] as const).filter(([, n]) => n)) : undefined;
  return { facts: { cited: ties.cited, stale: ties.stale, excused, ...(breaks ? { breaks } : {}) }, silent: counts === SILENT };
}

/** A registry's records in the order its list draws them for this reader under a filter, for J and K on a record's page. */
export async function recordListOrder(ctx: AppContext, p: Principal, slug: string, prefix: string, filter: RecordsFilter): Promise<Decision[]> {
  const registry = (await listRegistries(ctx, p, slug)).find((r) => r.prefix === prefix);
  if (!registry) return [];
  const { all, ruleable } = await readList(ctx, p, prefix);
  const facts = !isWhole(filter) && filter.show && filter.show !== 'rule' ? (await listFacts(ctx, p, all, filter.show)).facts : NO_RECORD_FACTS;
  return listed({ all, ruleable, facts, filter }, registry.categories).map((h) => h.record);
}
