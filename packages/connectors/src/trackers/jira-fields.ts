/**
 * The Jira fields a mapping names beyond the ones the reader always reads:
 * custom fields above all, named by their display name (`Project Number`)
 * or their id (`customfield_10042`). A run resolves the names to ids once,
 * from the site's field list, and asks its search for exactly those ids, so
 * no ticket is read twice. A name the site does not know, or one several
 * fields share, is said back as a warning and read as nothing. Each value
 * takes the ticket shape by what it holds: options give their value, users
 * give people, numbers stay numbers, dates stay dates, and a list gives
 * every value in Jira's order.
 */
import { fetchJson, type ConnectorContext } from '../connector.ts';
import type { JiraDesk } from './jira-desk.ts';
import type { TicketPerson, TicketValue } from './ticket.ts';

/**
 * Each field a Jira ticket carries, by the name the mapping knows it by, and
 * the shape of its value. A field with several values (Labels, Components,
 * the versions) is a choice with every value, in Jira's order; a time field
 * is a period, read from Jira's seconds.
 */
export const JIRA_FIELDS = {
  Status: 'choice',
  'Issue Type': 'choice',
  Priority: 'choice',
  Assignee: 'people',
  Labels: 'choice',
  Components: 'choice',
  'Fix Versions': 'choice',
  'Affects Versions': 'choice',
  'Due Date': 'date',
  'Original Estimate': 'period',
  'Remaining Estimate': 'period',
  'Time Spent': 'period',
} as const satisfies Readonly<Record<string, TicketValue['type']>>;

/** Jira's own id of each field it always carries, as a read that asks for only some of them names it. */
export const JIRA_FIELD_IDS: Readonly<Record<keyof typeof JIRA_FIELDS, string>> = {
  Status: 'status',
  'Issue Type': 'issuetype',
  Priority: 'priority',
  Assignee: 'assignee',
  Labels: 'labels',
  Components: 'components',
  'Fix Versions': 'fixVersions',
  'Affects Versions': 'versions',
  'Due Date': 'duedate',
  'Original Estimate': 'timeoriginalestimate',
  'Remaining Estimate': 'timeestimate',
  'Time Spent': 'timespent',
};

/** One field the site has, as its field list gives it. */
interface SiteField {
  readonly id: string;
  readonly name: string;
  readonly custom?: boolean;
  readonly schema?: { readonly type?: string; readonly items?: string; readonly custom?: string };
}

/** A field a run reads beyond the usual ones: its Jira id, its name on the site, the name its tickets carry it under, and its type. */
export interface ExtraField {
  readonly id: string;
  readonly name: string;
  readonly as: string;
  readonly type: string | undefined;
}

/** What the run reads beyond the usual fields, and why each name it does not read was dropped. */
export interface ExtraFields {
  readonly read: readonly ExtraField[];
  readonly missing: readonly string[];
  /** The project's service desk, when it is one: its own facts are read with every ticket. */
  readonly desk?: JiraDesk;
}

export const NO_EXTRA: ExtraFields = { read: [], missing: [] };

const CUSTOM_ID = /^customfield_\d+$/;

/**
 * The fields to read for these names, from the site's field list. `custom`
 * reads every custom field the site has, each under its name (or its id,
 * when several share the name), so a starter can list those that hold values.
 */
export function resolveFields(site: readonly SiteField[], wanted: readonly string[] | 'custom'): ExtraFields {
  if (wanted === 'custom') {
    const custom = site.filter((f) => f.custom === true);
    const count = new Map<string, number>();
    for (const f of custom) count.set(f.name, (count.get(f.name) ?? 0) + 1);
    return { read: custom.map((f) => ({ id: f.id, name: f.name, as: count.get(f.name)! > 1 ? f.id : f.name, type: f.schema?.type })), missing: [] };
  }
  const read: ExtraField[] = [];
  const missing: string[] = [];
  for (const name of new Set(wanted)) {
    const byId = CUSTOM_ID.test(name) ? site.filter((f) => f.id === name) : [];
    const exact = byId.length ? byId : site.filter((f) => f.name === name);
    const found = exact.length ? exact : site.filter((f) => f.name.toLowerCase() === name.toLowerCase());
    if (found.length === 1) read.push({ id: found[0]!.id, name: found[0]!.name, as: name, type: found[0]!.schema?.type });
    else if (!found.length) missing.push(`${name}: the site has no such field`);
    else missing.push(`${name}: ${found.length} fields share this name (${found.map((f) => f.id).join(', ')}); name one by its id`);
  }
  return { read, missing };
}

/** The site's field list, read once per run. */
export async function siteFields(ctx: Pick<ConnectorContext, 'fetch' | 'signal' | 'log'>, base: string, headers: Record<string, string>): Promise<SiteField[]> {
  return fetchJson<SiteField[]>(ctx, `${base.replace(/\/$/, '')}/rest/api/3/field`, { headers });
}

const record = (v: unknown): Record<string, unknown> | undefined => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined);
const text = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v : undefined);

/** A person, when the value is a Jira user. */
export function personOf(v: unknown): TicketPerson | undefined {
  const r = record(v);
  if (!r || (typeof r['accountId'] !== 'string' && typeof r['emailAddress'] !== 'string')) return undefined;
  return { ...(text(r['accountId']) ? { login: String(r['accountId']) } : {}), ...(text(r['emailAddress']) ? { email: String(r['emailAddress']) } : {}), ...(text(r['displayName']) ? { name: String(r['displayName']) } : {}) };
}

/** The words one element of a value says: an option's value (with its child's), a named thing's name, an issue's key, or the text itself. */
function wordOf(v: unknown, adf: (doc: unknown) => string): string | undefined {
  if (typeof v === 'string') return text(v);
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  const r = record(v);
  if (!r) return undefined;
  if (r['type'] === 'doc') return text(adf(r));
  const value = text(r['value']);
  if (value) {
    const child = text(record(r['child'])?.['value']);
    return child ? `${value} / ${child}` : value;
  }
  return text(r['name']) ?? text(r['displayName']) ?? text(r['key']);
}

/** One field's value in the ticket shape, or undefined when it holds nothing. `adf` turns rich text into Markdown. */
export function extraValue(raw: unknown, type: string | undefined, adf: (doc: unknown) => string): TicketValue | undefined {
  if (raw === null || raw === undefined) return undefined;
  if (typeof raw === 'number') return { type: 'number', value: raw };
  if (typeof raw === 'string' && (type === 'date' || type === 'datetime') && /^\d{4}-\d{2}-\d{2}/.test(raw)) return { type: 'date', date: raw.slice(0, 10) };
  const list = Array.isArray(raw) ? raw : [raw];
  const people = list.map(personOf);
  if (list.length && people.every((p) => p !== undefined)) return { type: 'people', people: people as TicketPerson[] };
  const words = list.flatMap((v) => wordOf(v, adf) ?? []);
  if (!words.length) return undefined;
  if (!Array.isArray(raw) && typeof raw === 'string') return { type: 'text', value: words[0]! };
  if (!Array.isArray(raw) && record(raw)?.['type'] === 'doc') return { type: 'text', value: words[0]! };
  return { type: 'choice', values: words };
}
