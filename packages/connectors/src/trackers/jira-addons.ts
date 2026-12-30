/**
 * The add-ons on a Jira site, each with the signs that the project's team
 * uses it (VAN-3175 point 6): a field of its own that tickets hold, a tile
 * on a dashboard, a step of a workflow, a ticket its account changed in the
 * last year, and a ticket of the last year that names it. Some add-ons keep
 * nothing in Jira at all, so what tickets say is the only sign of them. An
 * add-on with no sign is listed with none: the signs are what was looked
 * for, never proof that nobody uses it.
 */
import { HttpError } from '../connector.ts';
import { ask, countOf, eachOf, type Held, type UsesRead } from './jira-ask.ts';
import { USE_THINGS_MAX, type UseSign, type UseThing } from './uses.ts';

export interface JiraField {
  readonly id: string;
  readonly name: string;
  readonly schema?: { readonly custom?: string };
}

export interface JiraWorkflow {
  readonly id: string;
  readonly name: string;
  readonly statuses?: readonly { readonly statusReference: string; readonly approvalConfiguration?: { readonly active?: string | boolean } | null }[];
  readonly transitions?: readonly unknown[];
}

/** The project's workflows, and each status's name by its reference. */
export interface Workflows {
  readonly names: ReadonlyMap<string, string>;
  readonly list: readonly JiraWorkflow[];
}

interface Plugin {
  readonly key: string;
  readonly name?: string;
  readonly enabled?: boolean;
  readonly userInstalled?: boolean;
  readonly vendor?: { readonly name?: string };
}

/** Where a team's use of an add-on would show. */
export interface AddonPlaces {
  readonly fields: readonly JiraField[];
  /** How many tickets hold each field, by its id. */
  readonly counts: ReadonlyMap<string, number>;
  /** The module of each tile on the project. */
  readonly tiles: readonly string[];
  readonly workflows: Workflows['list'];
}

/** Words an add-on's key holds that name no add-on. */
const PLAIN = new Set(['addon', 'addons', 'plugin', 'plugins', 'atlassian', 'connect', 'cloud', 'software', 'server', 'confluence', 'issue', 'issues', 'project', 'projects', 'integration', 'application', 'marketplace', 'production', 'report', 'reports', 'ticket', 'tickets', 'service', 'google', 'microsoft', 'github', 'gitlab', 'slack', 'teams']);

/** What a ticket would call the add-on: its whole name, and each telling word of its key. */
export function addonWords(p: { readonly key: string; readonly name?: string | undefined }): string[] {
  const words = p.key.replace(/([a-z])([A-Z])/g, '$1 $2').split(/[^A-Za-z]+/).map((w) => w.toLowerCase()).filter((w) => w.length >= 5 && !PLAIN.has(w));
  const name = p.name?.replace(/["\\]/g, ' ').replace(/\s+/g, ' ').trim();
  return [...new Set([...(name ? [name.toLowerCase()] : []), ...words])].slice(0, 6);
}

/** Whether a key a field, tile, or step names is the add-on's own: the key itself, never another that only starts with it. */
const names = (text: string, key: string): boolean => new RegExp(`(^|[^A-Za-z0-9._-])${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z0-9-]|\\.[A-Za-z0-9])`).test(text);

async function changedBy(r: UsesRead, name: string): Promise<number> {
  const found = await ask<readonly { readonly accountId: string; readonly accountType?: string; readonly displayName?: string }[]>(r, `/rest/api/3/user/search?query=${encodeURIComponent(name)}&maxResults=20`).catch((err: unknown) => {
    // A sign-in that may not look people up still reads the rest of the signs.
    if (err instanceof HttpError && err.status < 500) return [];
    throw err;
  });
  const app = found.find((u) => u.accountType === 'app' && u.displayName?.trim().toLowerCase() === name.toLowerCase());
  return app ? ((await countOf(r, `project = ${r.project.id} AND issuekey IN updatedBy("${app.accountId}", "-365d")`)) ?? 0) : 0;
}

async function signsOf(r: UsesRead, p: Plugin, at: AddonPlaces): Promise<UseSign[]> {
  const fields = at.fields.filter((f) => names(f.schema?.custom ?? '', p.key) && (at.counts.get(f.id) ?? 0) > 0).length;
  const tiles = at.tiles.filter((t) => names(t, p.key)).length;
  const steps = at.workflows.reduce((n, w) => n + (w.transitions ?? []).filter((t) => names(JSON.stringify(t), p.key)).length, 0);
  const tickets = p.name ? await changedBy(r, p.name.trim()) : 0;
  const words = addonWords(p);
  const said = words.length ? ((await countOf(r, `project = ${r.project.id} AND updated >= -365d AND (${words.map((w) => `text ~ "\\"${w}\\""`).join(' OR ')})`)) ?? 0) : 0;
  return ([['field', fields], ['tile', tiles], ['step', steps], ['ticket', tickets], ['words', said]] as const).flatMap(([where, count]) => (count > 0 ? [{ where, count }] : []));
}

/** The add-ons somebody installed on the site, each with its signs of use on the project. */
export async function addonsPart(r: UsesRead, at: AddonPlaces): Promise<Held> {
  const { plugins = [] } = await ask<{ readonly plugins?: readonly Plugin[] }>(r, '/rest/plugins/1.0/', 'application/vnd.atl.plugins.installed+json');
  const mine = plugins.filter((p) => p.userInstalled);
  const things = await eachOf(mine.slice(0, USE_THINGS_MAX), async (p): Promise<UseThing> => {
    const off = p.enabled === false;
    const signs = off ? [] : await signsOf(r, p, at);
    return { id: p.key.slice(0, 300), name: (p.name?.trim() || p.key).slice(0, 300), ...(p.vendor?.name ? { about: `By ${p.vendor.name}`.slice(0, 500) } : {}), ...(off ? { off: true } : {}), signs };
  });
  return { things, ...(mine.length > things.length ? { more: mine.length - things.length } : {}), unread: { why: "Jira's list leaves out apps built on Atlassian Forge.", reach: "A Jira admin looks under Apps, Manage apps" } };
}
