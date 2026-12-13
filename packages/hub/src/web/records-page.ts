/**
 * A space's records as one list (VAN-5017): the records that wait on the
 * reader first, with Accept and Decline in place, then every record under
 * its category, each with its seal, key, title, lead, day, and who decided
 * it. Status is a segmented control, category a menu, and the words a
 * filter that narrows as the reader types; every choice is in the address.
 */
import { toWho, userWho, type Who } from '../auth/address.ts';
import type { AccessibleWorkspace } from '../authz.ts';
import { recordUrl } from '../decisions/read.ts';
import { leadOf } from '../decisions/lead.ts';
import { STATUS_LABEL, type Decision, type DecisionStatus, type Registry, type RulingSuggestion } from '../decisions/types.ts';
import { calendarDay } from '../day.ts';
import { nameOf } from './people.ts';
import { plural } from './library.ts';

export interface RecordsFilter {
  readonly status?: DecisionStatus;
  readonly category?: number;
  readonly q?: string;
}

export interface RecordsModel {
  readonly ws: AccessibleWorkspace;
  readonly registries: readonly Registry[];
  /** The registry shown; absent when the space holds none. */
  readonly current?: Registry;
  /** Every record of the current registry. */
  readonly all: readonly Decision[];
  /** The proposed records the reader may rule, by id. */
  readonly ruleable: ReadonlySet<string>;
  /** Each record in an open clash, with the records it clashes with, by citation. */
  readonly clashes: ReadonlyMap<string, readonly string[]>;
  readonly filter: RecordsFilter;
  /** Who rules the space's records under its ruling policy, and the layer that names them. */
  readonly ruledBy?: { readonly people: readonly string[]; readonly by: string };
}

/**
 * The records in the order the list draws them: those that wait on the
 * reader first, then each category in the registry's order, newest first
 * within it. The record page steps through the same order with J and K.
 */
export function recordOrder(all: readonly Decision[], ruleable: ReadonlySet<string>, categories: readonly { readonly digit: number }[]): Decision[] {
  const waiting = all.filter((d) => ruleable.has(d.id));
  const rest = all.filter((d) => !ruleable.has(d.id));
  return [...waiting, ...categories.flatMap((c) => rest.filter((d) => d.category === c.digit)), ...rest.filter((d) => !categories.some((c) => c.digit === d.category))];
}

/** Who rules, as the header says it: "Ruled by Avery Example and Blake Example". */
export function ruledByText(r: NonNullable<RecordsModel['ruledBy']>): string {
  const names = r.people.map((x) => nameOf(x));
  if (!names.length) return 'Approved by: admins';
  return `Approved by ${names.length < 3 ? names.join(' and ') : `${names.slice(0, 2).join(', ')}, and ${names.length - 2} more`}`;
}

/** A link to the list with these filters, keeping the registry when the space has more than one. */
const href = (m: RecordsModel, f: { readonly [K in keyof RecordsFilter]?: RecordsFilter[K] | undefined } & { registry?: string }): string => {
  const p = new URLSearchParams();
  const reg = f.registry ?? m.current?.prefix;
  if (reg && m.registries.length > 1) p.set('registry', reg);
  if (f.status) p.set('status', f.status);
  if (f.category !== undefined) p.set('category', String(f.category));
  if (f.q) p.set('q', f.q);
  const s = p.toString();
  return `/w/${encodeURIComponent(m.ws.slug)}/records${s ? `?${s}` : ''}`;
};

/** Whether a record's words hold every word of the filter. */
export function matches(d: Decision, q: string | undefined): boolean {
  if (!q) return true;
  const text = `${d.ref} ${d.title} ${d.decision}`.toLowerCase();
  return q.toLowerCase().split(/\s+/).filter(Boolean).every((w) => text.includes(w));
}

/** A key and where it opens. */
export interface KeyLink {
  readonly ref: string;
  readonly href: string;
}

/** Who signed a record into being, as faces and first names, with every name in its title. */
export interface Approver {
  readonly title: string;
  readonly faces: readonly Who[];
  readonly text: string;
}

/**
 * Who signed it into being: who accepted it, else its owner when the hub never saw
 * it accepted (an import, a record written ruled); who it waits on while it is proposed. Never who wrote it.
 */
export function approver(d: Decision): Approver | undefined {
  const by = d.status !== 'proposed' ? d.accepted?.by : undefined;
  const [names, says] =
    d.status === 'proposed'
      ? [d.waitsOn?.rulers.length ? d.waitsOn.rulers : d.owner ? [d.owner] : [], 'Waits on']
      : by
        ? [[by], 'Approved by']
        : [d.owner ? [d.owner] : [], 'Owned by'];
  if (!names.length) return undefined;
  const first = names.slice(0, 2).map((n) => nameOf(n).split(' ')[0]!).join(', ');
  const faces = by ? [userWho(d.accepted?.userId, by)] : names.slice(0, 3).map(toWho);
  return { title: `${says} ${names.map(nameOf).join(', ')}`, faces, text: `${first}${names.length > 2 ? ` and ${names.length - 2} more` : ''}` };
}

/** A mark under a row's title. */
export type RecordTag = { readonly pill: string; readonly tone?: 'warn' } | { readonly superseded: KeyLink } | { readonly clash: readonly KeyLink[] } | { readonly rule: string };

/** One record in the list. `rule` puts Accept and Decline under it. */
export interface RecordRow {
  readonly ref: string;
  readonly href: string;
  readonly title: string;
  readonly status: DecisionStatus;
  readonly statusLabel: string;
  readonly lead?: string;
  /** The words the filter narrows on as the reader types. */
  readonly words: string;
  readonly gone: boolean;
  readonly tags: readonly RecordTag[];
  readonly on: string;
  readonly onTitle: string;
  readonly day: string;
  readonly who?: Approver;
  readonly rule: boolean;
  /** The ruling someone suggested for the reader to press, when the row is theirs to rule (VAN-3158). */
  readonly suggested?: RulingSuggestion;
}

/** A choice in the bar: a link, and whether it is the one in force. */
export interface FilterLink {
  readonly label: string;
  readonly href: string;
  readonly on: boolean;
}

/** The list as the page draws it, when the space holds a registry. */
export interface RecordsList {
  readonly title: string;
  readonly prefix: string;
  readonly prefixHref: string;
  readonly ruledBy?: { readonly text: string; readonly title: string };
  readonly count: string;
  /** Whether the reader may write a new record here. */
  readonly create: boolean;
  /** The registries, when the space has more than one. */
  readonly registries: readonly FilterLink[];
  readonly statuses: readonly FilterLink[];
  /** The categories, when more than one holds records. */
  readonly categories: readonly FilterLink[];
  /** Where the words filter sends Enter, and the filters it keeps. */
  readonly find: { readonly action: string; readonly keep: readonly (readonly [string, string])[]; readonly q: string };
  readonly waiting: readonly RecordRow[];
  readonly groups: readonly { readonly digit: number; readonly name: string; readonly rows: readonly RecordRow[] }[];
  /** Why nothing shows: a filter matched nothing, or there is nothing yet. */
  readonly empty?: 'filtered' | 'none';
}

export interface RecordsView {
  readonly slug: string;
  /** Absent when the space holds no registry. */
  readonly list?: RecordsList;
}

const link = (ws: string, s: { readonly ref: string }): KeyLink => ({ ref: s.ref, href: recordUrl(ws, s.ref) });

function row(m: RecordsModel, d: Decision, waits: boolean): RecordRow {
  const lead = d.status === 'superseded' || d.status === 'declined' ? '' : leadOf(d.decision);
  const clash = m.clashes.get(d.ref);
  const tags: RecordTag[] = [
    ...(waits ? [{ pill: 'Proposed, needs your approval', tone: 'warn' as const }] : d.status === 'proposed' ? [{ pill: 'Proposed' }] : []),
    ...(d.status === 'superseded' && d.supersededBy ? [{ superseded: link(d.workspace, d.supersededBy) }] : []),
    ...(clash?.length ? [{ clash: clash.map((r) => link(d.workspace, { ref: r })) }] : []),
    ...(d.position ? [{ rule: `${d.position.binding.toUpperCase()} rule` }] : []),
  ];
  const on = d.decidedOn ?? d.updatedOn;
  const who = approver(d);
  return {
    ref: d.ref,
    href: recordUrl(d.workspace, d.ref),
    title: d.title,
    status: d.status,
    statusLabel: STATUS_LABEL[d.status],
    ...(lead ? { lead } : {}),
    words: `${d.ref} ${d.title} ${lead}`.toLowerCase(),
    gone: d.status === 'superseded' || d.status === 'deprecated' || d.status === 'declined',
    tags,
    on,
    onTitle: d.decidedOn ? 'Decided' : 'Last updated',
    day: calendarDay(on),
    ...(who ? { who } : {}),
    rule: waits,
    ...(waits && d.waitsOn?.suggested ? { suggested: d.waitsOn.suggested } : {}),
  };
}

export function recordsView(m: RecordsModel): RecordsView {
  const cur = m.current;
  if (!cur) return { slug: m.ws.slug };
  const f = m.filter;
  const cats = cur.categories.filter((c) => m.all.some((d) => d.category === c.digit));
  const statuses = (['proposed', 'accepted', 'superseded', 'declined', 'deprecated'] as const).filter((s) => s === f.status || m.all.some((d) => d.status === s));
  const shown = m.all.filter((d) => (!f.status || d.status === f.status) && (f.category === undefined || d.category === f.category) && matches(d, f.q));
  const rest = shown.filter((d) => !m.ruleable.has(d.id));
  return {
    slug: m.ws.slug,
    list: {
      title: m.registries.length > 1 ? cur.name : 'Decision records',
      prefix: cur.prefix,
      prefixHref: href(m, {}),
      ...(m.ruledBy ? { ruledBy: { text: ruledByText(m.ruledBy), title: `By ${m.ruledBy.by}` } } : {}),
      count: `${plural(m.all.length, 'record')} in ${plural(cats.length, 'category', 'categories')}`,
      create: m.ws.role === 'author',
      registries: m.registries.length > 1 ? m.registries.map((r) => ({ label: `${r.prefix} ${r.name}`, href: href(m, { registry: r.prefix }), on: r.prefix === cur.prefix })) : [],
      statuses: [{ label: `All ${m.all.length}`, href: href(m, { ...f, status: undefined }), on: !f.status }, ...statuses.map((s) => ({ label: `${STATUS_LABEL[s]} ${m.all.filter((d) => d.status === s).length}`, href: href(m, { ...f, status: s }), on: f.status === s }))],
      categories: cats.length > 1 ? [{ label: 'Category: All', href: href(m, { ...f, category: undefined }), on: f.category === undefined }, ...cats.map((c) => ({ label: `Category: ${c.name}`, href: href(m, { ...f, category: c.digit }), on: f.category === c.digit }))] : [],
      find: { action: `/w/${encodeURIComponent(m.ws.slug)}/records`, keep: [...(m.registries.length > 1 ? [['registry', cur.prefix] as const] : []), ...(f.status ? [['status', f.status] as const] : []), ...(f.category !== undefined ? [['category', String(f.category)] as const] : [])], q: f.q ?? '' },
      waiting: shown.filter((d) => m.ruleable.has(d.id)).map((d) => row(m, d, true)),
      groups: cur.categories.map((c) => ({ digit: c.digit, name: c.name, rows: rest.filter((d) => d.category === c.digit).map((d) => row(m, d, false)) })).filter((g) => g.rows.length),
      ...(shown.length ? {} : { empty: m.all.length ? ('filtered' as const) : ('none' as const) }),
    },
  };
}

/** Where a record sits in its list, and the records before and after it, for J and K on its page. */
export interface RecordSteps {
  readonly at: number;
  readonly total: number;
  readonly prev?: string;
  readonly next?: string;
}

export function recordSteps(order: readonly Decision[], ref: string): RecordSteps | undefined {
  const i = order.findIndex((d) => d.ref === ref);
  if (i < 0 || order.length < 2) return undefined;
  const prev = order[i - 1];
  const next = order[i + 1];
  return { at: i + 1, total: order.length, ...(prev ? { prev: recordUrl(prev.workspace, prev.ref) } : {}), ...(next ? { next: recordUrl(next.workspace, next.ref) } : {}) };
}
