/**
 * People as a page names them. Records, items, and sentences name a person
 * by an address, which stays the identity everywhere it is stored and in
 * every answer to an agent. A page shows the name that person goes by:
 * each signed-in page request loads the organization's names once, and
 * every mark that draws a person reads them here. An address with no name
 * behind it shows its name part, the whole address on hover.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import type { MiddlewareHandler } from 'hono';
import type { AppContext } from '../context.ts';
import { orgPeople, type OrgPeople } from '../auth/people.ts';
import { normalAddress } from '../auth/address.ts';
import { escapeHtml } from './html.ts';
import type { HubEnv } from './env.ts';
import { readPrefs } from '../prefs/repo.ts';
import type { Prefs } from '../prefs/model.ts';

/** How the reader asked people to read in rows: full name, first name, or face alone. */
export type NameShow = Prefs['names.show'];

const names = new AsyncLocalStorage<{ readonly known: ReadonlyMap<string, string>; readonly photos: ReadonlyMap<string, string>; readonly show: NameShow }>();

/** What a browser fetches that never names a person: a script, a style, a picture, a font. */
const NO_PEOPLE = new Set(['script', 'style', 'image', 'font', 'audio', 'video']);

/** Loads the organization's names for a signed-in request a page or a pane answers, and keeps them for the request. */
export function peopleNames(ctx: AppContext): MiddlewareHandler<HubEnv> {
  return async (c, next) => {
    const p = c.get('principal');
    const path = c.req.path;
    const page = (c.req.method === 'GET' || c.req.method === 'HEAD') && !path.startsWith('/mcp') && !path.includes('/api/') && !NO_PEOPLE.has(c.req.header('sec-fetch-dest') ?? '');
    if (!p || !page) return next();
    const [people, prefs] = await Promise.all([orgPeople(ctx.dbRead, p.orgId), readPrefs(ctx.dbRead, p.userId)]);
    await names.run({ known: people.names, photos: people.photos, show: prefs['names.show'] }, next);
  };
}

/** Runs `fn` with these names, as a page request would; for tests. */
export const withNames = <T>(known: ReadonlyMap<string, string>, fn: () => T, show: NameShow = 'full'): T => names.run({ known, photos: new Map(), show }, fn);

/** The names this page request loaded already, so a model that lists them asks nothing again; undefined outside one. */
export const requestNames = (): ReadonlyMap<string, string> | undefined => names.getStore()?.known;

/** The names and photos this page request loaded already; undefined outside one. */
export function requestPeople(): OrgPeople | undefined {
  const s = names.getStore();
  return s ? { names: s.known, photos: s.photos } : undefined;
}

/** How this request's reader reads people in rows; full outside a page request. */
export const nameShow = (): NameShow => names.getStore()?.show ?? 'full';

/** The name a person goes by, from an address (or `person:<address>`); any other name stays as written. */
export function nameOf(raw: string): string {
  const a = normalAddress(raw);
  if (!a) return raw;
  return names.getStore()?.known.get(a) ?? raw.replace(/^person:/i, '').split('@')[0]!;
}

/** A person named inline: their name, the address on hover when it was one. */
export function who(raw: string): string {
  const name = nameOf(raw);
  return name === raw ? escapeHtml(raw) : `<span title="${escapeHtml(raw)}">${escapeHtml(name)}</span>`;
}
