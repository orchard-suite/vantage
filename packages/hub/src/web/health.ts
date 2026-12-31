/**
 * The Health room's own parts (VAN-5048 point 4), above the load it grew
 * from: the workers and their lanes, leases lost, the jobs that failed
 * with their last error, the search index against the database with
 * Reindex, and the database and the file store with their growth. Each
 * part says its state in a tone, and stands in the room as a check of its
 * own beside the ledger's (admin-load-checks.ts).
 */
import type { CensusView } from '../load/view-census.ts';
import { bytes, count, took } from '../load/signals.ts';
import { whenSaid } from './admin-load-lists.ts';
import type { HealthFacts } from './health-data.ts';

export type Tone = 'ok' | 'warn' | 'bad';

export interface HealthModel {
  /** What the whole hub searched for most, for who may read the whole estate (VAN-3127); absent for anyone else. */
  readonly searches?: { readonly since: string; readonly rows: readonly { readonly words: string; readonly pattern: boolean; readonly times: number; readonly missed: number; readonly days: number; readonly last: string }[] };
  /** The four parts as checks, in the room's order: each with its state and what it says. */
  readonly parts: readonly { readonly id: string; readonly title: string; readonly tone: Tone; readonly says: string }[];
  readonly lanes: readonly { readonly name: string; readonly kinds: string; readonly slots: number; readonly due: number; readonly wait: string; readonly tone: Tone }[];
  readonly workers: readonly { readonly id: string; readonly running: number; readonly since: string }[];
  readonly lost: readonly { readonly worker: string; readonly n: number; readonly at: string }[];
  readonly failed: readonly { readonly kind: string; readonly n: number; readonly at: string; readonly error: string }[];
  readonly retrying: number;
  readonly index?: {
    readonly target: string;
    readonly tone: Tone;
    readonly rows: readonly { readonly collection: string; readonly vantage: number; readonly ledger: number; readonly held: number; readonly says: string; readonly tone: Tone }[];
    readonly feed: string;
    readonly last: string;
  };
  readonly stores?: {
    readonly database: { readonly size: string; readonly growth: string };
    readonly files?: { readonly used: string; readonly size: string; readonly share: number; readonly tone: Tone };
    readonly named: string;
    readonly day: string;
  };
}

/** A lane's oldest due job past this has waited too long. */
const WAIT_WARN_S = 60;
const WAIT_BAD_S = 300;
/** More failed jobs than this in a window is a fix, not a look. */
const FAILED_BAD = 10;

function growth(now: number, before: number | null): string {
  if (before === null) return 'No count a week ago to compare';
  const d = now - before;
  if (!d) return 'The same as a week ago';
  const pct = before ? ` (${d > 0 ? '+' : ''}${Math.round((d / before) * 100)}%)` : '';
  return `${d > 0 ? '+' : '-'}${bytes(Math.abs(d))} since a week ago${pct}`;
}

/** How the index's three counts agree, in words, and how bad the gap is. */
function parity(r: { readonly vantage: number; readonly ledger: number; readonly held: number }): { says: string; tone: Tone } {
  const missing = Math.max(0, r.vantage - r.held);
  const extra = Math.max(0, r.held - r.vantage);
  if (!missing && !extra) return { says: 'In step', tone: 'ok' };
  const share = r.vantage ? missing / r.vantage : 1;
  const parts = [missing ? `${count(missing)} missing` : '', extra ? `${count(extra)} gone from Vantage` : ''].filter(Boolean);
  return { says: parts.join(', '), tone: share > 0.01 || extra > 100 ? 'bad' : 'warn' };
}

export function healthModel(f: HealthFacts, census: CensusView | null, zone: string): HealthModel {
  const at = (d: Date): string => whenSaid(d.toISOString(), zone, 'minute');
  const rows = f.index?.parity.map((r) => ({ collection: r.collection, vantage: r.vantage, ledger: r.ledger, held: r.held, ...parity(r) })) ?? [];
  const store = census?.store;
  const share = store && store.size ? store.used / store.size : 0;
  const lanes = f.lanes.map((l): Tone => (l.waitSeconds >= WAIT_BAD_S ? 'bad' : l.waitSeconds >= WAIT_WARN_S ? 'warn' : 'ok'));
  const lost = f.lost.reduce((s, l) => s + l.n, 0);
  const failed = f.failed.reduce((s, x) => s + x.n, 0);
  const indexTone: Tone = rows.some((r) => r.tone === 'bad') ? 'bad' : rows.some((r) => r.tone === 'warn') || f.index?.failing ? 'warn' : 'ok';
  const filesTone: Tone = share >= 0.9 ? 'bad' : share >= 0.8 ? 'warn' : 'ok';
  const many = (n: number, one: string, more: string): string => (n === 1 ? `1 ${one}` : `${count(n)} ${more}`);
  return {
    parts: [
      { id: 'hl-workers', title: 'Workers', tone: lanes.includes('bad') ? 'bad' : lanes.includes('warn') || lost ? 'warn' : 'ok', says: `${f.workers.length ? many(f.workers.length, 'worker', 'workers') : 'No worker'} at work, ${many(f.lanes.reduce((s, l) => s + l.due, 0), 'job', 'jobs')} due${lost ? `, ${many(lost, 'lease', 'leases')} lost` : ''}.` },
      { id: 'hl-failed', title: 'Failed jobs', tone: failed ? (failed > FAILED_BAD ? 'bad' : 'warn') : 'ok', says: failed ? `${count(failed)} in this window, across ${many(f.failed.length, 'kind', 'kinds')}.` : 'None in this window.' },
      { id: 'hl-index', title: 'Search index', tone: f.index ? indexTone : 'ok', says: f.index ? (rows.every((r) => r.tone === 'ok') ? 'In step with the database.' : 'Out of step with the database.') : 'This hub keeps none.' },
      { id: 'hl-stores', title: 'Stores', tone: store ? filesTone : 'ok', says: census ? `The database holds ${bytes(census.database)}${store ? `; files use ${Math.round(share * 100)}% of their disk` : ''}.` : 'Not counted yet.' },
    ],
    lanes: f.lanes.map((l, i) => ({
      name: l.name,
      kinds: l.kinds.includes('*') ? (l.kinds.length > 1 ? `${l.kinds.filter((k) => k !== '*').join(', ')}, and every other kind` : 'every kind') : l.kinds.join(', '),
      slots: l.slots,
      due: l.due,
      wait: l.waitSeconds ? `the oldest waited ${took(l.waitSeconds * 1000)}` : 'nothing waits',
      tone: lanes[i]!,
    })),
    workers: f.workers.map((w) => ({ id: w.id, running: w.running, since: at(w.since) })),
    lost: f.lost.map((l) => ({ worker: l.worker, n: l.n, at: at(l.at) })),
    failed: f.failed.map((x) => ({ kind: x.kind, n: x.n, at: at(x.at), error: x.error ?? 'It kept no error.' })),
    retrying: f.retrying,
    ...(f.index
      ? {
          index: {
            target: f.index.target,
            tone: indexTone,
            rows,
            feed: f.index.waiting ? `${count(f.index.waiting)} changes wait to be pushed${f.index.failing ? `, ${count(f.index.failing)} after a failed push` : ''}` : 'No change waits to be pushed',
            last: f.index.last ? `The last pass ${f.index.last.state === 'failed' ? 'failed' : f.index.last.state === 'done' ? 'ended' : f.index.last.state === 'running' ? 'is under way, from' : 'waits, since'} ${at(f.index.last.at)}${f.index.last.error ? `: ${f.index.last.error}` : ''}.` : 'No pass has counted yet.',
          },
        }
      : {}),
    ...(census
      ? {
          stores: {
            database: { size: bytes(census.database), growth: growth(census.database, census.databaseWeekAgo) },
            ...(store ? { files: { used: bytes(store.used), size: bytes(store.size), share: Math.round(share * 100), tone: filesTone } } : {}),
            named: `${bytes(census.named)} named by the hub`,
            day: census.day,
          },
        }
      : {}),
  };
}
