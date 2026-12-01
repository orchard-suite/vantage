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
import { displayNames, normalAddress } from '../auth/people.ts';
import { escapeHtml } from './html.ts';
import type { HubEnv } from './env.ts';

const names = new AsyncLocalStorage<ReadonlyMap<string, string>>();

/** What a browser fetches that never names a person: a script, a style, a picture, a font. */
const NO_PEOPLE = new Set(['script', 'style', 'image', 'font', 'audio', 'video']);

/** Loads the organization's names for a signed-in request a page or a pane answers, and keeps them for the request. */
export function peopleNames(ctx: AppContext): MiddlewareHandler<HubEnv> {
  return async (c, next) => {
    const p = c.get('principal');
    const path = c.req.path;
    const page = (c.req.method === 'GET' || c.req.method === 'HEAD') && !path.startsWith('/mcp') && !path.includes('/api/') && !NO_PEOPLE.has(c.req.header('sec-fetch-dest') ?? '');
    if (!p || !page) return next();
    await names.run(await displayNames(ctx.dbRead, p.orgId), next);
  };
}

/** Runs `fn` with these names, as a page request would; for tests. */
export const withNames = <T>(known: ReadonlyMap<string, string>, fn: () => T): T => names.run(known, fn);

/** The name a person goes by, from an address (or `person:<address>`); any other name stays as written. */
export function nameOf(raw: string): string {
  const a = normalAddress(raw);
  if (!a) return raw;
  return names.getStore()?.get(a) ?? raw.replace(/^person:/i, '').split('@')[0]!;
}

/** A person named inline: their name, the address on hover when it was one. */
export function who(raw: string): string {
  const name = nameOf(raw);
  return name === raw ? escapeHtml(raw) : `<span title="${escapeHtml(raw)}">${escapeHtml(name)}</span>`;
}
