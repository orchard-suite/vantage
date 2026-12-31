/**
 * The Data lifecycle room (VAN-5048 point 4), as a model the app draws: how
 * long the hub keeps each kind of data and what lets it go; every archived
 * or deleted workspace with its size, its purge date, and Restore; the
 * cleanup and the purge, each with what it would free before its button;
 * and every restore from a backup.
 */
import type { LifecycleFacts, OffSpace } from './lifecycle-data.ts';
import { bytes } from './admin-view.ts';
import { plural } from './library.ts';
import { dayOf } from '../day.ts';

export const DATA_ROOM = '/admin/data';
export const RETENTION_RUN = '/api/v1/admin/retention/run';

export interface KeepLine {
  readonly what: string;
  readonly keep: string;
  /** What lets it go. */
  readonly by: string;
  readonly href?: string;
}

export interface LifecycleAct {
  readonly label: string;
  readonly url: string;
  readonly tone?: 'primary' | 'danger';
  readonly confirm?: string;
}

export interface SpaceRow {
  readonly slug: string;
  readonly name: string;
  readonly href: string;
  readonly state: 'archived' | 'deleted';
  readonly since: string;
  readonly size: string;
  readonly holds: string;
  readonly purge: string;
  readonly tone: 'warn' | 'bad' | '';
  readonly acts: readonly LifecycleAct[];
}

export interface Sweep {
  readonly id: 'cleanup' | 'purge';
  readonly title: string;
  readonly when: string;
  /** What it would let go of if it ran now, a line each. */
  readonly frees: readonly string[];
  readonly label: string;
  readonly body: { readonly what: 'cleanup' | 'purge' };
  readonly confirm: string;
}

export interface RestoreRow {
  readonly id: string;
  readonly at: string;
  readonly source: string;
  readonly line: string;
  readonly ok: boolean;
  readonly mismatches: readonly string[];
}

export interface LifecycleModel {
  readonly sum: string;
  readonly keeps: readonly KeepLine[];
  readonly spaces: { readonly rows: readonly SpaceRow[]; readonly total: string };
  readonly sweeps: readonly Sweep[];
  readonly url: string;
  readonly restores: readonly RestoreRow[];
}

const DAY = 86_400_000;

function keepLines(f: LifecycleFacts): KeepLine[] {
  const own = f.ownVersions.length ? ` ${plural(f.ownVersions.length, 'space')} ${f.ownVersions.length === 1 ? 'keeps' : 'keep'} its own count: ${f.ownVersions.map((o) => `${o.name} ${o.keep}`).join(', ')}.` : '';
  return [
    { what: 'Versions of a document', keep: `The newest ${f.versions} of each, and always the one live.${own}`, by: 'The nightly cleanup' },
    { what: 'Pictures and files of a version', keep: 'As long as a version kept names them.', by: 'The nightly cleanup' },
    { what: 'Finished jobs, connector reads, sends, and notices', keep: `${plural(f.historyDays, 'day')}.`, by: 'The nightly cleanup' },
    { what: 'Words searched for', keep: `${plural(f.historyDays, 'day')}, unless a space sets its own.`, by: 'The nightly cleanup' },
    { what: 'Sprout conversations', keep: `${plural(f.sprout.days, 'day')} after each was last touched${f.sprout.records ? ', and longer where the records rules keep it' : ''}.`, by: 'The nightly cleanup', href: '/admin/sprout?tab=settings' },
    { what: 'Words of a journal turn', keep: `${plural(f.turnHoldDays, 'day')} after the turn is written up.`, by: 'The nightly cleanup' },
    { what: 'Archived spaces', keep: 'Whole, until an admin restores or deletes them.', by: 'Nothing on its own' },
    { what: 'Deleted spaces', keep: `${plural(f.graceDays, 'day')}, then purged with everything in them.`, by: 'The nightly purge' },
    { what: 'The audit log', keep: 'For good.', by: 'Nothing' },
  ];
}

function spaceRow(w: OffSpace, graceDays: number, now: number): SpaceRow {
  const slug = encodeURIComponent(w.slug);
  const restore: LifecycleAct = { label: 'Restore', url: `/api/v1/admin/workspaces/${slug}/restore` };
  const holds = `${plural(w.items, 'item')}, ${plural(w.documents, 'document')}`;
  if (!w.purgeAfter) {
    const on = dayOf(new Date(now + graceDays * DAY));
    return {
      slug: w.slug, name: w.name, href: `/admin/workspaces/${slug}`, state: 'archived', since: w.disabledAt.toISOString(), size: bytes(w.bytes), holds,
      purge: 'None: kept until someone deletes it', tone: 'warn',
      acts: [restore, { label: 'Delete', url: `/api/v1/admin/workspaces/${slug}/disable`, tone: 'danger', confirm: `Delete ${w.name}? It is purged on ${on} with ${holds} and ${bytes(w.bytes)}, unless an admin restores it before then.` }],
    };
  }
  const due = w.purgeAfter.getTime() <= now;
  return { slug: w.slug, name: w.name, href: `/admin/workspaces/${slug}`, state: 'deleted', since: w.disabledAt.toISOString(), size: bytes(w.bytes), holds, purge: due ? `${dayOf(w.purgeAfter)}, past: the next purge lets it go` : dayOf(w.purgeAfter), tone: due ? 'bad' : '', acts: [restore] };
}

function sweeps(f: LifecycleFacts, now: number): Sweep[] {
  const c = f.cleanup;
  const due = f.spaces.filter((w) => w.purgeAfter && w.purgeAfter.getTime() <= now);
  const cleanup = [
    c.versions ? `${plural(c.versions, 'old version')}, ${bytes(c.versionBytes)} of text, and the pictures only they name` : '',
    c.jobs ? plural(c.jobs, 'finished job') : '',
    c.runs ? plural(c.runs, 'connector read or send', 'connector reads and sends') : '',
    c.notifications ? plural(c.notifications, 'notice') : '',
    c.conversations ? plural(c.conversations, 'Sprout conversation') : '',
  ].filter(Boolean);
  const purge = due.map((w) => `${w.name}: ${plural(w.items, 'item')}, ${bytes(w.bytes)}`);
  return [
    { id: 'cleanup', title: 'Cleanup', when: 'Each night, on its own.', frees: cleanup.length ? cleanup : ['Nothing is past its time now.'], label: 'Clean up now', body: { what: 'cleanup' }, confirm: `Clean up now? It lets go of ${cleanup.length ? cleanup.join('; ') : 'nothing past its time'}. This cannot be undone.` },
    { id: 'purge', title: 'Purge', when: 'Each night, on its own.', frees: purge.length ? purge : ['No deleted space is past its purge date.'], label: 'Purge now', body: { what: 'purge' }, confirm: `Purge now? It lets go of ${purge.length ? purge.join('; ') : 'no space'}, for good.` },
  ];
}

export function lifecycleModel(f: LifecycleFacts, now = Date.now()): LifecycleModel {
  const archived = f.spaces.filter((w) => !w.purgeAfter);
  const deleted = f.spaces.filter((w) => w.purgeAfter);
  const kept = f.spaces.reduce((s, w) => s + w.bytes, 0);
  const rows = [...f.spaces].sort((a, b) => b.bytes - a.bytes || a.name.localeCompare(b.name)).map((w) => spaceRow(w, f.graceDays, now));
  const out = [archived.length ? plural(archived.length, 'archived space') : '', deleted.length ? plural(deleted.length, 'deleted space') : ''].filter(Boolean).join(' and ');
  return {
    sum: out ? `${out} ${f.spaces.length === 1 ? 'keeps' : 'keep'} ${bytes(kept)}${archived.length ? `; ${archived.length === 1 ? 'the archived one has' : 'the archived ones have'} no purge date` : ''}.` : 'No space is archived or deleted.',
    keeps: keepLines(f),
    spaces: { rows, total: bytes(kept) },
    sweeps: sweeps(f, now),
    url: RETENTION_RUN,
    restores: f.restores.map((r) => ({
      id: r.id,
      at: r.at,
      source: r.source,
      line: `${plural(r.tables, 'table')} and ${plural(r.rows, 'row')} in ${Math.round(r.seconds)} s; ${r.matched ? 'the database held the same rows once loaded' : 'some rows did not match once loaded'}`,
      ok: r.matched,
      mismatches: r.mismatches.map((m) => `${m.table}: ${m.dump} rows in the backup, ${m.database} in the database`),
    })),
  };
}
