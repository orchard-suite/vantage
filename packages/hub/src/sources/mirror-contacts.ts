/**
 * A customer's contact details on a mirrored desk (VAN-3155 point 18): never
 * a label. A field that holds them leaves the mapping's labels before the
 * mirror declares, fills, or writes one, and its values go to the item's own
 * contact details (`tracking/contacts.ts`), which only a restricted space
 * keeps; anywhere else they stay in the tracker. A desk's field is one by
 * its name, or by what it holds: a value that is a whole email or a
 * telephone number never becomes a label there. The mapping's `contacts` has
 * the last word on a field, on a desk or not. A mirror that wrote such a
 * field as a label before is swept once: the label's values go from its
 * items and their history, and the label from its kinds.
 */
import type { Ticket, TicketValue } from '@vantage/connectors';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import type { Contacts } from '../tracking/contacts.ts';
import { fieldText, type Mapping } from '../tracking/import-map.ts';
import type { EventData, LabelValue } from '../tracking/state.ts';
import { reindexMasked } from '../tracking/store.ts';

/** What a mirror keeps of the contact details it found: the fields whose values said so, and the fields it swept from its items. */
export interface KeptContacts {
  readonly fields?: readonly string[];
  readonly swept?: readonly string[];
}

const PERSON = "(?:caller|contact|customer|client|request(?:e|o)r|end user|affected user)(?:'s)?";
/** The words that make a field a contact detail: a way to reach someone, or the name of whoever called. */
const REACHES = /(?:^|\s)(?:e-?mail|phone|telephone|mobile|cell|fax)(?: (?:address|number|no\.?))?$/;
const NAMES = new RegExp(`^(?:${PERSON} (?:(?:full|first|last) )?name|contact person|caller|contact)$`);
const PLACE = /(?:^|\s)address$/;
const NOT_A_PLACE = /\b(?:ip|mac|web|url|site|server|host|network|dns)\b/;

/** Whether a field's name, on the site or as the label it fills, says it holds a customer's contact details. */
export function namesContact(name: string): boolean {
  const n = name.toLowerCase().replace(/\(.*\)\s*$/, '').replace(/[\s_-]+/g, ' ').replace(/\be mail\b/, 'email').trim();
  return REACHES.test(n) || NAMES.test(n) || (PLACE.test(n) && !NOT_A_PLACE.test(n));
}

const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const PHONE = /^(?:\+\d[\d\s().-]{8,18}|\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4})$/;
/** Whether a text is a way to reach someone and nothing else. */
const reaches = (text: string | undefined): boolean => text !== undefined && (EMAIL.test(text.trim()) || PHONE.test(text.trim()));

/** The site's name for each of its fields, by the field's id in lower case. */
export type FieldNames = Readonly<Record<string, string>>;
const nameOf = (names: FieldNames, field: string): string => names[field.toLowerCase()] ?? field;

/** The mapping with each contact field taken from its labels and named in `contacts`: on a desk by what the field is called or was seen to hold, elsewhere by the mapping's own word alone. */
export function contactMapping(m: Mapping, desk: { readonly names: FieldNames; readonly fields: readonly string[] } | undefined): Mapping {
  const says = (field: string, map: Mapping['labels'][string]): boolean =>
    m.contacts[field] ?? (!!desk && !!map && 'label' in map && (desk.fields.includes(field) || [field, nameOf(desk.names, field), map.label].some(namesContact)));
  const gone = Object.entries(m.labels).filter(([field, map]) => map !== null && says(field, map)).map(([field]) => field);
  if (!gone.length) return m;
  return { ...m, labels: Object.fromEntries(Object.entries(m.labels).filter(([field]) => !gone.includes(field))), contacts: { ...m.contacts, ...Object.fromEntries(gone.map((x) => [x, true])) } };
}

/** The fields a mapping keeps as contact details. */
export const contactFields = (m: Mapping): string[] => Object.entries(m.contacts).flatMap(([field, kept]) => (kept ? [field] : []));

/** A ticket with its contact details taken out of its fields and its history, and the details, by the tracker's name for each. `byValue` also takes a text that is only a way to reach someone. */
export function splitContacts<T extends Pick<Ticket, 'fields'> & Partial<Pick<Ticket, 'history' | 'desk'>>>(m: Mapping, names: FieldNames, t: T, byValue: boolean): { readonly ticket: T; readonly contacts: Contacts } {
  const contacts: Record<string, string> = {};
  const fields: Record<string, TicketValue> = {};
  const lower = (kept: boolean): Set<string> => new Set(Object.entries(m.contacts).filter(([, k]) => k === kept).flatMap(([field]) => [field.toLowerCase(), nameOf(names, field).toLowerCase()]));
  const mine = lower(true);
  const not = lower(false);
  for (const [field, v] of Object.entries(t.fields)) {
    const is = m.contacts[field] ?? (byValue && v.type === 'text' && reaches(v.value));
    const text = is ? fieldText(v) : '';
    if (!is) fields[field] = v;
    else if (text) contacts[nameOf(names, field)] = text;
  }
  // Whom staff filed it for, when the hub can hold nobody for them, is a name the item would lose.
  const caller = t.desk?.caller;
  if (caller?.name && !caller.login && !caller.email) contacts['Caller'] ??= caller.name;
  if (!mine.size && !byValue) return { ticket: t, contacts };
  const history = t.history?.map((h) => ({ ...h, changes: h.changes.map((c) => (mine.has(c.field.toLowerCase()) || (byValue && !not.has(c.field.toLowerCase()) && (reaches(c.from) || reaches(c.to))) ? { field: c.field } : c)) }));
  return { ticket: { ...t, fields, ...(history ? { history } : {}) }, contacts };
}

/** The label fields that at least three tickets here fill, most of them with nothing but a way to reach someone: contact fields whatever they are called. */
export function seenContacts(m: Mapping, tickets: readonly Pick<Ticket, 'fields'>[]): string[] {
  return Object.entries(m.labels).flatMap(([field, map]) => {
    if (!map || !('label' in map) || m.contacts[field] === false) return [];
    const said = tickets.flatMap((t) => (t.fields[field]?.type === 'text' ? [t.fields[field].value] : []));
    const reach = said.filter(reaches).length;
    return reach >= 3 && reach * 2 >= said.length ? [field] : [];
  });
}

/** The labels these fields filled that no other field of the mapping still does. */
export function contactLabels(before: Mapping, now: Mapping, fields: readonly string[]): string[] {
  const still = new Set(Object.values(now.labels).flatMap((x) => (x && 'label' in x ? [x.label] : [])));
  return [...new Set(fields.flatMap((x) => {
    const map = before.labels[x];
    return map && 'label' in map && !still.has(map.label) ? [map.label] : [];
  }))];
}

const without = <V>(labels: Readonly<Record<string, V>>, gone: ReadonlySet<string>): Record<string, V> => Object.fromEntries(Object.entries(labels).filter(([name]) => !gone.has(name)));

/** An event with these labels gone and what a change to these fields said; the same event when it held neither. */
export function clearedEvent(d: EventData, labels: ReadonlySet<string>, fields: ReadonlySet<string>): EventData {
  if ((d.type === 'created' || d.type === 'mirrored' || d.type === 'changed' || d.type === 'relabeled') && d.labels && Object.keys(d.labels).some((l) => labels.has(l))) return { ...d, labels: without<LabelValue | null>(d.labels, labels) } as EventData;
  if (d.type === 'tracked' && d.changes.some((c) => fields.has(c.field.toLowerCase()) && (c.from !== undefined || c.to !== undefined))) return { ...d, changes: d.changes.map((c) => (fields.has(c.field.toLowerCase()) ? { field: c.field } : c)) };
  return d;
}

const CHUNK = 200;

/** Takes these labels, and what a change to these fields said, out of every item of the space and its history, in place: a detail kept as a label must not live on in the log. Answers how many items held one. */
export async function sweepContacts(ctx: AppContext, workspaceId: string, labels: readonly string[], fields: readonly string[], names: FieldNames): Promise<number> {
  const gone = new Set(labels);
  const told = new Set(fields.flatMap((x) => [x.toLowerCase(), nameOf(names, x).toLowerCase()]));
  let swept = 0;
  for (let after = ''; ; ) {
    const items = await ctx.db.query<{ id: string; title: string }>('select id, title from item_rows where workspace_id = $1 and id > $2 order by id limit $3', [workspaceId, after, CHUNK]);
    if (!items.length) return swept;
    after = items.at(-1)!.id;
    await ctx.db.transaction(async (tx) => void (swept += await sweepSome(tx, items, gone, told)));
  }
}

async function sweepSome(tx: Db, items: readonly { readonly id: string; readonly title: string }[], gone: ReadonlySet<string>, told: ReadonlySet<string>): Promise<number> {
  const ids = items.map((i) => i.id);
  const held = new Set((await tx.query<{ id: string }>('update item_rows set labels = labels - $2::text[] where id = any($1::text[]) and labels ?| $2::text[] returning id', [ids, [...gone]])).map((r) => r.id));
  for (const i of items) if (held.has(i.id)) await reindexMasked(tx, i.id, i.title);
  const events = await tx.query<{ position: string; item_id: string; data: EventData }>("select position, item_id, data from item_events where item_id = any($1::text[]) and (data -> 'labels' ?| $2::text[] or type = 'tracked')", [ids, [...gone]]);
  for (const e of events) {
    const data = clearedEvent(e.data, gone, told);
    if (data === e.data) continue;
    held.add(e.item_id);
    await tx.query('update item_events set data = $2 where position = $1', [e.position, JSON.stringify(data)]);
  }
  return held.size;
}
