/**
 * What a person in a browser meets when a page cannot be shown: never JSON.
 * Not signed in goes through sign-in and comes back to the same address. No
 * access, a missing diagram, or a fault shows a short page they can act on.
 * Scripts, API clients, and agents keep the JSON answer.
 */
import type { Context } from 'hono';
import type { HubEnv } from './env.ts';
import type { Config } from '../config.ts';
import { messageHtml } from './auth-pages.ts';
import { errorWords, signInUrl } from './page-error-words.ts';

export { signInUrl };

/** A browser opening a page, as opposed to a script's fetch, an image, or an API or MCP client. */
export function isPageRequest(c: Context<HubEnv>): boolean {
  if (c.req.method !== 'GET' && c.req.method !== 'HEAD') return false;
  const path = c.req.path;
  if (path.startsWith('/api/') || path.startsWith('/mcp') || path.includes('/api/')) return false;
  const dest = c.req.header('sec-fetch-dest');
  if (dest && dest !== 'document') return false;
  return (c.req.header('accept') ?? '').includes('text/html');
}

/** The page a browser gets for an error status: sign-in for 401 under OIDC, otherwise a message; `said` is the hub's own words when they name what exists and who grants access (VAN-3045). */
export function pageError(c: Context<HubEnv>, config: Pick<Config, 'AUTH_MODE'>, status: number, said?: string): Response {
  if (status === 401 && config.AUTH_MODE === 'oidc') {
    const url = new URL(c.req.url);
    return c.redirect(signInUrl(`${url.pathname}${url.search}`));
  }
  const { title, text } = errorWords(status);
  return c.html(messageHtml(title, said ? `${said.charAt(0).toUpperCase()}${said.slice(1)}.` : text, c.get('nonce')), status as 400);
}
