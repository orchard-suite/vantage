/**
 * The parts every admin console page shares, as models the app draws
 * (VAN-5026): a pill, bytes as a person reads them, the disk bar and its
 * key, a treemap tile, and the ranked lists of workspaces and people.
 * Every number a page shows is worked out here, so the app only draws.
 */
import { whoOf, type Who } from '../auth/address.ts';
import { ROLE_WORDS } from '../roles.ts';
import type { AdminPerson, AdminWorkspace, Disk, DiskPart } from './admin-data.ts';
import { DISK_PARTS } from './admin-data.ts';
import { plural, when } from './library.ts';
import { dayOf } from '../day.ts';

/** A small labeled mark: its words, its tone (ok, warn, bad, info, or none), and a title on hover. */
export interface Pill {
  readonly text: string;
  readonly tone?: string;
  readonly title?: string;
}

export const PART_LABEL: Readonly<Record<DiskPart, string>> = {
  renders: 'Rendered pictures',
  history: 'Versions',
  observed: 'Connector data',
  audio: 'Voice walkthroughs',
  icons: 'Icons',
  work: 'Work items',
  files: 'Item files',
};

export function bytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${Math.round(n / 1024)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}

/** A bar of bytes by kind: each kind's share of `of`, so bars in one list compare; a label makes it an image a reader hears. */
export interface DiskBar {
  readonly parts: readonly { readonly part: DiskPart; readonly pct: number }[];
  readonly label?: string;
}

export function diskBar(d: Partial<Disk>, of: number, label?: string): DiskBar {
  return { parts: DISK_PARTS.filter((k) => (d[k] ?? 0) > 0).map((k) => ({ part: k, pct: Number((((d[k] ?? 0) / Math.max(of, 1)) * 100).toFixed(2)) })), ...(label ? { label } : {}) };
}

/** The key under a disk bar: each kind it holds with its bytes; empty when nothing is on disk. */
export type DiskKey = readonly { readonly part: DiskPart; readonly label: string; readonly bytes: string }[];

export function diskKey(d: Partial<Disk>): DiskKey {
  return DISK_PARTS.filter((k) => (d[k] ?? 0) > 0).map((k) => ({ part: k, label: PART_LABEL[k], bytes: bytes(d[k] ?? 0) }));
}

/** A disk bar over the whole of what it shows, with its key. */
export interface DiskWhole {
  readonly bar: DiskBar;
  readonly key: DiskKey;
}

export const diskWhole = (d: Partial<Disk>, all: number): DiskWhole => ({ bar: diskBar(d, all, `${bytes(all)} on disk by kind`), key: diskKey(d) });

/** One tile of a treemap: its link, its look, and the lines it shows while they fit. A line's first part is a number. */
export interface MapTile {
  readonly href: string;
  readonly bytes: number;
  readonly tone: string;
  readonly name: string;
  readonly lines: readonly (readonly [string, string])[];
  readonly tags?: readonly Pill[];
  readonly title: string;
}

export const wsAdminHref = (slug: string): string => `/admin/w/${encodeURIComponent(slug)}`;
export const personHref = (id: string): string => `/admin/people/${encodeURIComponent(id)}`;

/** The look of a workspace on the map and in lists: its kind, or out of service. */
export function wsTone(w: Pick<AdminWorkspace, 'kind' | 'disabledAt'>): string {
  return w.disabledAt ? 'off' : w.kind;
}

/** Where a workspace out of service stands (VAN-3077): archived and kept, or deleted and waiting for its purge. */
export function purgePill(w: Pick<AdminWorkspace, 'disabledAt' | 'purgeAfter'>): Pill | undefined {
  if (!w.disabledAt) return undefined;
  return w.purgeAfter ? { text: `Deleted, purges ${dayOf(w.purgeAfter)}`, tone: 'bad' } : { text: 'Archived' };
}

/** The small marks a workspace carries: connectors in, publications out, what waits, and where it stands out of service. */
export function wsMarks(w: AdminWorkspace): Pill[] {
  const purge = purgePill(w);
  return [...(w.connectors ? [{ text: `${w.connectors} in` }] : []), ...(w.publications ? [{ text: `${w.publications} out` }] : []), ...(w.waiting ? [{ text: `${w.waiting} waiting`, tone: 'warn' }] : []), ...(purge ? [purge] : [])];
}

/** A workspace as the ranked list shows it. */
export interface WsRow {
  readonly slug: string;
  readonly name: string;
  readonly tone: string;
  readonly sub: string;
  readonly marks: readonly Pill[];
  readonly disk: DiskBar;
  readonly bytes: string;
  readonly diagrams: number;
  readonly views: number;
  readonly people: number;
  readonly changed: string;
}

/** Workspaces ranked by bytes; `owner: false` leaves out who owns them, for a list of one person's own. */
export function wsRows(list: readonly AdminWorkspace[], now: number, opts: { readonly owner?: boolean } = {}): WsRow[] {
  const top = Math.max(...list.map((w) => w.bytes), 1);
  return list.map((w) => {
    const who = opts.owner === false ? '' : w.kind === 'personal' ? `Personal space of ${w.owner ?? 'someone no longer here'}` : `Team, owned by ${w.owner ?? 'nobody'}`;
    return {
      slug: w.slug,
      name: w.name,
      tone: wsTone(w),
      sub: [who || (w.kind === 'personal' ? 'Personal' : 'Team'), w.grants ? plural(w.grants, 'grant') : 'not shared'].join(' · '),
      marks: wsMarks(w),
      disk: diskBar(w.disk, top),
      bytes: bytes(w.bytes),
      diagrams: w.diagrams,
      views: w.views,
      people: w.reach,
      changed: w.changedAt ? when(w.changedAt, now) : 'Never',
    };
  });
}

/** A person as the ranked list shows them. */
export interface PersonRow {
  readonly id: string;
  readonly name: string;
  readonly email: string;
  /** Who their face draws. */
  readonly who: Who;
  readonly pills: readonly Pill[];
  readonly disk: DiskBar;
  readonly bytes: string;
  readonly owns: number;
  readonly diagrams: number;
  readonly made: number;
  readonly alsoOpens: number;
}

/** A person's rights on the hub, as pills; `granted` is whether only some people make team workspaces. */
export function personPills(p: AdminPerson, granted: boolean): Pill[] {
  return [
    ...(p.system ? [{ text: ROLE_WORDS[p.system], tone: 'info' }] : []),
    ...(p.reader && p.system !== 'platform' ? [{ text: 'Org reader', tone: 'info' }] : []),
    ...(granted && p.workspaceCreator && p.system !== 'platform' ? [{ text: 'Makes team spaces' }] : []),
    ...(p.listenerOff ? [{ text: 'Listener off' }] : []),
    ...(p.disabled ? [{ text: 'Disabled', tone: 'bad' }] : []),
  ];
}

/** People ranked by what they own on disk, those disabled last. */
export function personRows(list: readonly AdminPerson[], granted: boolean): PersonRow[] {
  const top = Math.max(...list.map((p) => p.bytes), 1);
  return [...list]
    .sort((a, b) => Number(a.disabled) - Number(b.disabled) || b.bytes - a.bytes || a.name.localeCompare(b.name))
    .map((p) => ({ id: p.id, name: p.name, email: p.email ?? '', who: whoOf(p.email, p.name), pills: personPills(p, granted), disk: diskBar(p.disk, top), bytes: bytes(p.bytes), owns: p.owns, diagrams: p.diagrams, made: p.made, alsoOpens: p.memberOf }));
}
