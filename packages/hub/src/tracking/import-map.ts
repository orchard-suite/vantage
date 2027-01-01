/**
 * The mapping file an import runs by (VAN-3027): a small YAML file the
 * importer writes, which says what each ticket field becomes. One field
 * picks the kind (epics to a roadmap kind, tasks to the work kind), one
 * holds the state, one names the owner; people map by login or email to
 * the hub's, and the other fields map to labels or to a scope. A state
 * mapped to ~ leaves its tickets out: closed work stays in the old
 * tracker, its archive. `defaults` places what a ticket leaves unplaced:
 * an owner when its owner field names no one the hub knows, a scope when
 * its scope field is empty. A field of prose (a rich text field such as
 * acceptance criteria) maps to a section of the item's body under its own
 * heading, after the ticket's description, in the mapping's order. Planning a ticket here is pure: the hub checks the answer against its kinds,
 * people, and scopes in `import-tickets.ts`.
 */
import { parse } from 'yaml';
import { z } from 'zod';
import type { Ticket, TicketPerson, TicketValue } from '@vantage/connectors';
import { badRequest } from '../http.ts';
import type { KindDef } from './kinds.ts';
import { fitLabels } from './labels.ts';
import { LABEL_TEXT_MAX, LIST_SEPARATOR, type LabelValue } from './state.ts';

const LabelMap = z
  .object({
    label: z.string().min(1).describe('The label it fills'),
    values: z.record(z.string(), z.string()).optional().describe('Its values to the label\'s choices'),
    sizes: z.record(z.string(), z.string()).optional().describe('For a period: each choice and the most it holds, as 4h, 1d, or 2w (a day is 8 hours, a week 5 days)'),
    unit: z.enum(['minutes', 'hours', 'days']).optional().describe('For a period into a number label'),
  })
  .strict();
const ScopeMap = z.object({ scope: z.record(z.string(), z.string()).describe('Its values to scopes in the scope tree') }).strict();
const SectionMap = z.object({ section: z.string().trim().min(1).max(200).regex(/^[^\r\n]+$/, 'one line').describe('The heading of the body section it fills, for prose too long or too rich for a label') }).strict();

export const MappingSchema = z
  .object({
    connector: z.string().min(1).optional().describe('The connector, in the kind\'s space, that ticket links back name: ticket:<connector>#<key>'),
    type: z.string().min(1).optional().describe('The field whose value picks the kind'),
    kinds: z.record(z.string(), z.string()).default({}).describe('That field\'s values to kind prefixes; any other value goes to the import\'s kind'),
    state: z.string().min(1).describe('The field that says where a ticket stands'),
    states: z.record(z.string(), z.record(z.string(), z.string().nullable())).describe('Per kind prefix, each value of the state field to a state of that kind, or ~ to leave those tickets out'),
    owner: z.string().min(1).optional().describe('The people field whose first person owns the item'),
    holder: z.string().min(1).optional().describe('A people field whose people hold the item'),
    asker: z.string().min(1).nullable().optional().describe("For a mirror, the field that names whom a ticket was filed for, as people or as an email, who is its asker in place of its reporter; on a service desk without it, the caller field its team keeps, and ~ keeps the reporter"),
    contacts: z.record(z.string(), z.boolean()).default({}).describe("For a mirror, a field that holds a customer's contact details (true), kept on the item in a restricted space and never as a label, or one a service desk's mirror takes for one that is not (false)"),
    people: z.record(z.string(), z.string().nullable()).default({}).describe('A login or an email to a person\'s email in the hub or team:<slug>; ~ leaves them out'),
    labels: z.record(z.string(), z.union([LabelMap, ScopeMap, SectionMap, z.null()])).default({}).describe('Any field, even one that picks the kind or the state: to a label, to a scope, to a section of the body under its own heading, or ~ to leave it out'),
    addons: z.record(z.string(), z.enum(['estate', 'vantage', 'dropped'])).default({}).describe("For a mirror, the answer for an add-on of the tracker by its key, in place of the one the move report works out: estate (the estate rebuilds it), vantage (Vantage takes it on), or dropped"),
    automations: z.record(z.string(), z.enum(['estate', 'vantage', 'dropped'])).default({}).describe("For a mirror, the answer for an automation or a workflow of the tracker by its name, in place of the one the move report works out: estate (the estate rebuilds it), vantage (Vantage does its job), or dropped"),
    dates: z.object({ created: z.string().optional(), closed: z.string().optional() }).strict().default({}).describe('Date labels that keep when the ticket was opened and closed'),
    stale_days: z.record(z.string(), z.number().int().min(1).max(365)).default({}).describe('For a mirror, per kind prefix: the days an open item goes with no activity in its tracker before it is quiet, set on that kind as its stale_days'),
    defaults: z
      .object({
        owner: z.string().min(1).optional().describe('A person\'s email in the hub or team:<slug>, for a ticket whose owner field places no one'),
        scope: z.string().min(1).optional().describe('A scope id, for a ticket whose scope field is empty or places nowhere'),
      })
      .strict()
      .default({})
      .describe('What places a ticket the mapping leaves unplaced; without it, the kind\'s space scope and its steward'),
  })
  .strict();

export type Mapping = z.output<typeof MappingSchema>;

/** A mapping file's text, checked. */
export function parseMapping(text: string): Mapping {
  let raw: unknown;
  try {
    raw = parse(text) ?? {};
  } catch (err) {
    throw badRequest(`the mapping is not YAML: ${(err as Error).message}`);
  }
  return checkMapping(raw);
}

export function checkMapping(raw: unknown): Mapping {
  const m = MappingSchema.safeParse(raw);
  if (!m.success) throw badRequest(`the mapping does not read: ${m.error.issues.map((i) => `${i.path.join('.') || 'the file'}: ${i.message}`).join('; ')}`);
  return m.data;
}

/** Minutes in a period written as 30m, 4h, 1d, or 2w; a day is 8 hours and a week 5 days, as trackers count them. */
export function minutesOf(text: string): number {
  const m = /^\s*(\d+(?:\.\d+)?)\s*([mhdw])\s*$/i.exec(text);
  if (!m) throw badRequest(`${text} is not a period; write 30m, 4h, 1d, or 2w`);
  return Number(m[1]) * { m: 1, h: 60, d: 480, w: 2400 }[m[2]!.toLowerCase() as 'm' | 'h' | 'd' | 'w'];
}

/** What a mapping could not place, counted by what it is and its value: `state SHOP` Rollout 3. */
export type Unmapped = Record<string, Record<string, number>>;

export function addUnmapped(u: Unmapped, what: string, value: string, n = 1): void {
  (u[what] ??= {})[value] = (u[what]![value] ?? 0) + n;
}

/** A ticket as the mapping places it, before the hub checks the kinds, people, and scopes it names. */
export interface Placed {
  readonly kind: string;
  /** The state field's value, and the state it maps to: null when the mapping leaves the ticket out, undefined when it places it nowhere. */
  readonly from: string | undefined;
  readonly state: string | null | undefined;
  readonly owner: TicketPerson | undefined;
  readonly holders: readonly TicketPerson[];
  readonly labels: Readonly<Record<string, LabelValue>>;
  /** The scope a field maps to, and the field and value it came from. */
  readonly scope: { readonly id: string; readonly from: string } | undefined;
  /** The body sections the mapping fills, in its order; a field that holds nothing fills none. */
  readonly sections: readonly Section[];
}

/** One section of an item's body: a heading and the field's text under it, Markdown as the tracker's rich text gives it. */
export interface Section {
  readonly heading: string;
  readonly text: string;
}

/** The text a field gives a body section or a contact detail: prose as it is, a list joined, a person by name. */
export function fieldText(v: TicketValue): string {
  switch (v.type) {
    case 'text':
      return v.value.trim();
    case 'choice':
      return v.values.join(LIST_SEPARATOR).trim();
    case 'people':
      return v.people.map((p) => p.name ?? personKey(p)).join(LIST_SEPARATOR);
    case 'number':
      return String(v.value);
    case 'date':
      return v.date;
    case 'period':
      return `${v.minutes} minutes`;
  }
}

/** The body sections a ticket fills, in the mapping's order. */
function sectionsOf(m: Mapping, t: Ticket): Section[] {
  return Object.entries(m.labels).flatMap(([field, map]) => {
    const v = map && 'section' in map ? t.fields[field] : undefined;
    const text = v ? fieldText(v) : '';
    return text ? [{ heading: (map as { section: string }).section, text }] : [];
  });
}

/**
 * The text a field's value is looked up by in a map: its first choice, its
 * text, or a number as its decimal text, since a map's keys are text
 * (`727` and `"727"` in YAML are the same key).
 */
function first(v: TicketValue | undefined): string | undefined {
  if (v?.type === 'choice') return v.values[0];
  if (v?.type === 'text') return v.value;
  if (v?.type === 'number') return String(v.value);
  return undefined;
}

/**
 * The label value a field gives, the reason it gives none, or undefined when
 * it holds no one the mapping keeps. People map as an owner does, through
 * `people`, and fill the label with each one's hub name, joined; one the
 * mapping cannot place is counted in `u`.
 */
function labelValue(m: Mapping, map: z.output<typeof LabelMap>, v: TicketValue, u: Unmapped): LabelValue | { unmapped: string } | undefined {
  if (v.type === 'period') {
    if (map.sizes) {
      const sizes = Object.entries(map.sizes).map(([choice, most]) => ({ choice, most: minutesOf(most) })).sort((a, b) => a.most - b.most);
      return (sizes.find((s) => v.minutes <= s.most) ?? sizes[sizes.length - 1])?.choice ?? { unmapped: `${v.minutes}m` };
    }
    return v.minutes / { minutes: 1, hours: 60, days: 480 }[map.unit ?? 'hours'];
  }
  if (v.type === 'date') return v.date;
  if (v.type === 'number') {
    if (!map.values) return v.value;
    const text = String(v.value);
    return map.values[text] ?? { unmapped: text };
  }
  if (v.type === 'people') {
    const names = v.people.flatMap((who) => {
      const name = mappedPerson(m, who);
      if (name === undefined) addUnmapped(u, 'people', personKey(who));
      return name ?? [];
    });
    return names.length ? names.join(LIST_SEPARATOR) : undefined;
  }
  const text = v.type === 'choice' ? v.values.join(LIST_SEPARATOR) : v.value;
  if (!map.values) return text;
  const choice = v.type === 'choice' ? v.values.map((x) => map.values![x]).find((x) => x !== undefined) : map.values[text];
  return choice ?? { unmapped: text };
}

/** Puts the label one field fills into `labels`; a value the mapping cannot place is counted in `u` instead. */
function putLabel(labels: Record<string, LabelValue>, m: Mapping, field: string, map: z.output<typeof LabelMap>, v: TicketValue, u: Unmapped): void {
  const got = labelValue(m, map, v, u);
  if (got === undefined) return;
  if (typeof got === 'object') addUnmapped(u, field, got.unmapped);
  else labels[map.label] = got;
}

/** The labels these fields of a ticket fill by the mapping, and nothing else of it: a field it maps to a scope, a section, or nothing fills none. */
export function fieldLabels(m: Mapping, fields: Readonly<Record<string, TicketValue>>, u: Unmapped): Record<string, LabelValue> {
  const labels: Record<string, LabelValue> = {};
  for (const [field, v] of Object.entries(fields)) {
    const map = m.labels[field];
    if (map && !('scope' in map) && !('section' in map)) putLabel(labels, m, field, map, v, u);
  }
  return labels;
}

/**
 * Places one ticket by the mapping, counting each value it cannot place in
 * `u`, and in `resolved` each unplaced state a closed ticket holds, so a
 * starter can suggest ~ for it. A ticket left out by its state is placed
 * no further. `closed` says where a closed ticket the mapping brings in
 * lands on its kind, given the state it maps to.
 */
export function placeTicket(m: Mapping, t: Ticket, kind: string, u: Unmapped, resolved: Unmapped = {}, closed: (kind: string, state: string | undefined) => string | undefined = (_, state) => state): Placed {
  const type = m.type ? first(t.fields[m.type]) : undefined;
  const k = type !== undefined && m.kinds[type] !== undefined ? m.kinds[type]! : kind;
  // A type kept as a label is lost nowhere, so it is no gap in the mapping.
  if (m.type && type !== undefined && m.kinds[type] === undefined && !(m.type in m.labels)) addUnmapped(u, `${m.type} (went to ${kind})`, type);
  const from = first(t.fields[m.state]);
  const mapped = from !== undefined ? m.states[k]?.[from] : undefined;
  // A starter leaves "" where a state is still to choose: it places nothing yet.
  const chosen = mapped === '' ? undefined : mapped;
  const state = chosen !== null && t.resolved ? closed(k, chosen) : chosen;
  if (state === null) return { kind: k, from, state, owner: undefined, holders: [], labels: {}, scope: undefined, sections: [] };
  if (state === undefined) {
    addUnmapped(u, `state ${k}`, from ?? '(no value)');
    if (t.resolved && from !== undefined) addUnmapped(resolved, k, from);
  }
  const people = (field: string | undefined): TicketPerson[] => {
    const v = field ? t.fields[field] : undefined;
    return v?.type === 'people' ? v.people : [];
  };
  const labels: Record<string, LabelValue> = {};
  let scope: Placed['scope'];
  const named = new Set([m.type, m.state, m.owner, m.holder].filter((x): x is string => x !== undefined));
  for (const [field, v] of Object.entries(t.fields)) {
    // A field that picks the kind, the state, the owner, or the holder is a label as well when the mapping names it under labels too.
    if (named.has(field) && !(field in m.labels)) continue;
    if (!(field in m.labels)) {
      addUnmapped(u, 'fields with no mapping', field);
      continue;
    }
    const map = m.labels[field];
    if (map === null || map === undefined || 'section' in map) continue;
    if ('scope' in map) {
      const value = first(v);
      const id = value !== undefined ? map.scope[value] : undefined;
      if (id === undefined) addUnmapped(u, `${field} (scope)`, value ?? v.type);
      else scope = { id, from: `${field} ${value}` };
      continue;
    }
    putLabel(labels, m, field, map, v, u);
  }
  if (m.dates.created) labels[m.dates.created] = t.created.slice(0, 10);
  if (m.dates.closed && t.resolved) labels[m.dates.closed] = t.resolved.slice(0, 10);
  return { kind: k, from, state, owner: people(m.owner)[0], holders: people(m.holder), labels, scope, sections: sectionsOf(m, t) };
}

/** The name a person goes by in the mapping's people: their login, else their email. */
export const personKey = (p: TicketPerson): string => p.login ?? p.email ?? p.name ?? 'someone';

/** The hub person or team a ticket person maps to: by login, then by email, then their own email; null when the mapping leaves them out. */
export function mappedPerson(m: Mapping, p: TicketPerson): string | null | undefined {
  if (p.system) return null;
  for (const k of [p.login, p.email]) if (k !== undefined && k in m.people) return m.people[k] ?? null;
  return p.email;
}


/** A refused value as the unmapped count names it: short enough to read in a warning. */
const shown = (v: LabelValue): string => {
  const text = String(v);
  return text.length > 80 ? `${text.slice(0, 80)}…` : text;
};

/**
 * The labels a placed ticket keeps on its kind, for a writer that must never
 * fail for one value (an import, a mirror): a text over the limit is cut to
 * fit, counted by ticket, and a value the kind refuses is left out, counted
 * by value. The item is written either way.
 */
export function keepLabels(def: KindDef, labels: Readonly<Record<string, LabelValue>>, ticket: string, u: Unmapped): Record<string, LabelValue> {
  const fit = fitLabels(def, labels);
  for (const name of fit.cut) addUnmapped(u, `${def.name} label ${name} (cut to ${LABEL_TEXT_MAX} characters; map the field as a section to keep it whole)`, ticket);
  for (const r of fit.refused) addUnmapped(u, `${def.name} label ${r.name}`, shown(r.value));
  return fit.labels;
}
