/**
 * Load as text (VAN-3107, VAN-5002): `load` is what the Health room shows,
 * as markdown an admin's agent reads a section at a time (`load#jobs`);
 * `load/7d` and `load/30d` widen the window from a day. `load#checks` is
 * how every check stands, by family, and `load#flame` is the fullest
 * hour's database time split down to the statement. `load/budgets` is the
 * budgets as YAML, written or patched like any setting. Admins only, as
 * the page is.
 */
import { parse, stringify } from 'yaml';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Surface } from '../audit.ts';
import { audit } from '../audit.ts';
import { badRequest, forbidden } from '../http.ts';
import { sha256 } from '../crypto.ts';
import { loadView, type LoadView, type Timed, type Window, AREA_WORDS } from './view.ts';
import { FAMILIES, tally } from './checks.ts';
import { countedSince, flameText, fullestHour, loadFlame, type Flame } from './flame.ts';
import { bytes, count, loadSignals, said, took } from './signals.ts';
import { AREAS, PARTS } from './work.ts';
import { databaseWords } from './db-own.ts';
import { LOAD_BUDGETS, loadAddress } from '../text/address.ts';
import { who } from '../api/common.ts';
import { can } from '../roles.ts';

/** How many rows a section of the text lists; the page lists the rest. */
const ROWS = 15;

function own(p: Principal): void {
  if (!can(p, 'health', 'read')) throw forbidden('load is for whoever reads the Health room');
}

const t = (n: number | null): string => (n === null ? '-' : took(n));
const pct = (part: number, of: number): string => (of ? `${((part / of) * 100).toFixed(1)}%` : '-');

function table(head: readonly string[], rows: readonly (readonly string[])[], more: number): string[] {
  if (!rows.length) return ['none'];
  const esc = (s: string) => s.replace(/\|/g, '\\|').replace(/\t/g, ' ');
  return [`| ${head.join(' | ')} |`, `|${head.map(() => ' --- ').join('|')}|`, ...rows.map((r) => `| ${r.map(esc).join(' | ')} |`), ...(more > 0 ? [`${more} more in the Health room`] : [])];
}

const timedRows = (list: readonly Timed[], size: (x: Timed) => string): string[][] => list.slice(0, ROWS).map((x) => [x.name, count(x.calls), t(x.p50), t(x.p95), t(x.p99), took(x.max), took(x.ms), pct(x.errors, x.calls), size(x)]);
const TIMED = ['name', 'calls', 'p50', 'p95', 'p99', 'max', 'total', 'failed', 'size each'];

/** The fullest hour's database time, down to the statement. */
const fullestFlame = async (ctx: AppContext, v: LoadView): Promise<Flame> => loadFlame(ctx, v, 'db', fullestHour(v, await countedSince(ctx)) ?? new Date(Math.floor(Date.now() / 3_600_000) * 3_600_000).toISOString());

export function loadText(v: LoadView, flame?: Flame): string {
  const signals = loadSignals(v);
  const sum = AREAS.reduce((s, a) => s + v.areas[a], 0);
  const L: string[] = [`# Load, the last ${v.hours} hours`, '', `${took(sum)} of hub time: ${AREAS.map((a) => `${AREA_WORDS[a].title.toLowerCase()} ${took(v.areas[a])}`).join(', ')}.${v.peak?.ms ? ` Fullest hour ${v.peak.hour.slice(0, 13)}:00 UTC, ${took(v.peak.ms)}: ${v.peak.top.map((x) => `${x.name} ${took(x.ms)}`).join(', ')}.` : ''}`, ''];
  L.push('## Needs a look', '');
  for (const s of signals)
    L.push(`- ${s.level === 'over' ? 'over budget' : 'outside its normal'}: ${s.title}, ${s.kind.toLowerCase()} ${s.subject} (${s.measure.toLowerCase()} ${said(s.value, s.unit)}${s.at !== undefined ? `, held to ${said(s.at, s.unit)}` : ''}${s.budget ? ` by budget ${s.budget.kind} ${s.budget.name}` : ''}${s.normal ? `; its normal ${said(s.normal[0], s.unit)} to ${said(s.normal[1], s.unit)}` : ''}). Seen: ${s.seen} Why: ${s.why} Do: ${s.fixes.join(' ')}`);
  if (!signals.length) L.push('nothing');
  const all = tally(v.checks);
  L.push('', '## Checks', '', `${count(all.ok)} of ${count(v.checks.length)} checks are normal; ${count(all.over)} over budget, ${count(all.off)} outside their normal. Each one not normal is under Needs a look; every row is in the Health room.`, '');
  L.push(...table(['family', 'checks', 'over budget', 'outside normal'], FAMILIES.map((f) => { const n = tally(v.checks.filter((c) => c.family === f.id)); return [f.title, count(n.ok + n.off + n.over), count(n.over), count(n.off)]; }), 0));
  if (flame) L.push('', '## Flame', '', `${flame.total} of database time in the hour from ${flame.hour.slice(0, 13)}:00 UTC, the fullest, by area, then by work, then by statement.`, '', ...flameText(flame));
  L.push('', '## Routes', '', ...table(TIMED, timedRows(v.routes, (x) => (x.calls ? bytes(x.bytes / x.calls) : '-')), v.routes.length - ROWS));
  L.push('', '## Agent tools', '', ...table(TIMED, timedRows(v.tools, (x) => (x.calls ? `${count(x.bytes / x.calls)} chars` : '-')), v.tools.length - ROWS));
  L.push('', '## Refusals', '', ...table(['tool', 'reason', 'refused', 'of its calls'], v.refusals.slice(0, ROWS).map((r) => [r.tool, r.reason, count(r.calls), pct(r.calls, r.toolCalls)]), v.refusals.length - ROWS));
  L.push('', '## Callers', '', ...table(['caller', 'id', 'calls', 'time', 'failed', 'refused', 'top routes'], v.callers.slice(0, ROWS).map((c) => [c.label, c.id, count(c.calls), took(c.ms), pct(c.errors, c.calls), count(c.refused), c.routes.map((r) => `${r.route} ${count(r.calls)}`).join(', ')]), v.callers.length - ROWS));
  L.push('', '## Where the time goes', '', `Each piece of work on average, by part. ${databaseWords(v)}`, '', ...table(['work', 'pieces', 'each', ...PARTS, 'own', 'statements', 'trips', 'db itself', 'rest'], v.split.slice(0, ROWS).map((s) => [s.work, count(s.count), took(s.ms / (s.count || 1)), ...[...PARTS, 'own' as const].map((k) => (s.parts[k] ? took(s.parts[k] / (s.count || 1)) : '-')), s.statements ? count(s.statements / (s.count || 1)) : '-', s.trips ? count(s.trips / (s.count || 1)) : '-', s.dbOwn === null ? '-' : took(s.dbOwn / (s.count || 1)), s.rest === null ? '-' : took(s.rest / (s.count || 1))]), v.split.length - ROWS));
  L.push('', '## Slowest calls', '', ...table(['at (UTC)', 'kind', 'name', 'caller', 'took', 'status', 'parts'], v.slow.slice(0, ROWS).map((s) => [s.at.slice(0, 16), s.kind, s.name, s.caller, took(s.ms), s.status === null ? '-' : String(s.status), Object.entries(s.parts).filter(([, n]) => n > 0).map(([k, n]) => `${k} ${took(n)}`).join(', ')]), v.slow.length - ROWS));
  L.push('', '## Jobs', '', ...table(['kind', 'ran', 'failed', 'retries', 'p50', 'p95', 'max', 'wait p95', 'wait max', 'due now', 'oldest due', 'leases lost'], v.jobs.slice(0, ROWS).map((j) => [j.name, count(j.calls), count(j.errors), count(j.extra), t(j.p50), t(j.p95), took(j.max), t(j.wait.p95), took(j.wait.max), count(j.due), j.oldestDue === null ? '-' : took(j.oldestDue * 1000), count(j.lost)]), v.jobs.length - ROWS));
  if (v.running.length) L.push('', `Running now: ${v.running.map((r) => `${r.kind} ${took(r.seconds * 1000)}`).join(', ')}.`);
  L.push('', '## Calls out', '', ...table(['host', 'calls', 'p50', 'p95', 'max', 'failed', 'throttled'], v.outbound.slice(0, ROWS).map((x) => [x.name, count(x.calls), t(x.p50), t(x.p95), took(x.max), count(x.errors), count(x.extra)]), v.outbound.length - ROWS));
  L.push('', '## File store', '', ...table(['operation', 'calls', 'p50', 'p95', 'p99', 'max', 'failed', 'moved'], v.files.map((x) => [x.name, count(x.calls), t(x.p50), t(x.p95), t(x.p99), took(x.max), count(x.errors), bytes(x.bytes)]), 0));
  L.push('', '## Item changes by source', '', ...table(['source', 'id', 'events', 'items made'], v.writes.slice(0, ROWS).map((w) => [w.label, w.source, count(w.events), count(w.created)]), v.writes.length - ROWS));
  L.push('', '## Processes', '', ...table(['role', 'instance', 'cpu of a core', 'memory mean', 'memory most', 'limit'], v.processes.slice(0, ROWS).map((x) => [x.role, x.instance, x.samples ? `${Math.round((x.cpuMs / (x.samples * 60_000)) * 100)}%` : '-', bytes(x.meanRss), bytes(x.peakRss), x.limit ? bytes(x.limit) : '-']), v.processes.length - ROWS));
  for (const [role, days] of Object.entries(v.memoryByDay)) L.push(`- ${role} most memory by day: ${days.map((d) => `${d.day.slice(5)} ${bytes(d.peak)}`).join(', ')}`);
  const c = v.census;
  L.push('', '## Database', '');
  if (!c) L.push('Not counted yet: the census runs each night, or POST /api/v1/admin/load/census.');
  else L.push(`${bytes(c.database)} as counted ${c.day}${c.databaseWeekAgo ? `; ${bytes(c.databaseWeekAgo)} on ${c.weekAgoDay}` : ''}.`, '', ...table(['table', 'rows', 'size', 'a week before', 'dead rows'], c.tables.slice(0, ROWS).map((x) => [x.name, count(x.rows), bytes(x.bytes), x.weekAgo === null ? '-' : bytes(x.weekAgo), count(x.dead)]), c.tables.length - ROWS));
  if (c) {
    L.push('', '## Data', '', ...table(['source', 'workspaces', 'items', 'events', 'files', 'disk'], c.sources.map((s) => [s.source, count(s.workspaces), count(s.items), count(s.events), count(s.files), bytes(s.disk)]), 0), '');
    const spaces = [...c.spaces].sort((a, b) => b.events + b.items - (a.events + a.items));
    L.push(...table(['workspace', 'source', 'items', 'events', 'events in a week', 'documents', 'files', 'disk'], spaces.slice(0, ROWS).map((s) => [s.slug, s.source, count(s.items), count(s.events), s.weekAgo ? count(s.events - s.weekAgo.events) : '-', count(s.documents), bytes(s.fileBytes), bytes(s.disk)]), spaces.length - ROWS));
    L.push('', `Item events a day: ${c.eventsPerDay.map((d) => `${d.day.slice(5)} ${count(d.count)}`).join(', ') || 'none'}.`);
    L.push(`File store: the hub names ${bytes(c.named)}${c.store ? `; its disk uses ${bytes(c.store.used)} of ${bytes(c.store.size)}` : ''}.`);
    L.push('', '## Cleanup', '', ...table(['what', 'how many', 'would free', 'seen', 'do'], c.cleanup.map((x) => [x.what, count(x.count), x.bytes === null ? 'unknown' : bytes(x.bytes), x.seen, x.fix]), 0));
  }
  L.push('', '## Budgets', '', `Read and change them at ${LOAD_BUDGETS}.`, '', stringify(v.budgets, { lineWidth: 0 }).trim());
  return `${L.join('\n')}\n`;
}

export async function loadThing(ctx: AppContext, p: Principal, w: Window | undefined): Promise<{ address: string; version: string; text: string }> {
  own(p);
  const v = await loadView(ctx, p.orgId, w ?? 24);
  const text = loadText(v, await fullestFlame(ctx, v));
  return { address: loadAddress(w), version: (await sha256(text)).slice(0, 16), text };
}

/** The sections of `load`, each with how much it holds. */
export async function loadOutline(ctx: AppContext, p: Principal, w: Window | undefined): Promise<string[]> {
  own(p);
  const v = await loadView(ctx, p.orgId, w ?? 24);
  const at = loadAddress(w);
  const n = (k: string, x: number) => `${at}#${k}  ${x}`;
  return [
    `${at}  the hub's load over the last ${v.hours} hours, as the Health room shows it; vantage_read ${at}#<section>; load/7d and load/30d widen it`,
    n('needs-a-look', loadSignals(v).length),
    n('checks', v.checks.length),
    `${at}#flame  the fullest hour's database time by area, work, and statement`,
    n('routes', v.routes.length),
    n('agent-tools', v.tools.length),
    n('refusals', v.refusals.length),
    n('callers', v.callers.length),
    n('where-the-time-goes', v.split.length),
    n('slowest-calls', v.slow.length),
    n('jobs', v.jobs.length),
    n('calls-out', v.outbound.length),
    n('file-store', v.files.length),
    n('item-changes-by-source', v.writes.length),
    n('processes', v.processes.length),
    `${at}#database  ${v.census ? `counted ${v.census.day}` : 'not counted yet'}`,
    `${at}#data  ${v.census?.spaces.length ?? 0} workspaces`,
    n('cleanup', v.census?.cleanup.length ?? 0),
    `${LOAD_BUDGETS}  the budgets, YAML: calls, changes, items, each by name or * with warn and limit; p99 (ms), statements, share (percent), each with warn`,
  ];
}

export async function loadBudgetsThing(ctx: AppContext, p: Principal): Promise<{ address: string; version: string; text: string }> {
  own(p);
  const text = stringify(await ctx.load.budgets.load(p.orgId), { lineWidth: 0 });
  return { address: LOAD_BUDGETS, version: (await sha256(text)).slice(0, 16), text };
}

export async function writeLoadBudgetsText(ctx: AppContext, p: Principal, text: string, surface: Surface): Promise<{ version: string; message: string }> {
  own(p);
  let raw: unknown;
  try {
    raw = parse(text) ?? {};
  } catch (err) {
    throw badRequest(`the budgets are not YAML: ${(err as Error).message}`);
  }
  const set = await ctx.load.budgets.save(p.orgId, raw);
  await audit(ctx.db, ctx.log, { orgId: p.orgId, who: who(p), what: 'load.budgets', surface, target: `org:${p.orgId}`, details: { budgets: set } });
  const saved = stringify(set, { lineWidth: 0 });
  const n = Object.values(set).reduce((s, k) => s + Object.keys(k).length, 0);
  return { version: (await sha256(saved)).slice(0, 16), message: `saved ${LOAD_BUDGETS}: ${n} budget${n === 1 ? '' : 's'} held` };
}
