/** Browser sessions: a sealed cookie (AES-GCM over SESSION_SECRET). The hub keeps none of them, only the mark of each one its person signed out of, until it would have ended by itself. */
import type { Db } from '../db/db.ts';
import { open, seal, randomId, sha256 } from '../crypto.ts';

export const SESSION_COOKIE = 'vantage_session';
export const FLOW_COOKIE = 'vantage_flow';
const SESSION_DAYS = 7;

export interface Session {
  readonly userId: string;
  readonly csrf: string;
  readonly exp: number;
}

/**
 * A pane inside another maker's app (VAN-5030 point 3) never sees the
 * browser's cookie, so it carries the same sealed session in this header
 * scheme: `Authorization: Session <sealed>`. A page cannot set a header on
 * another site's request, so it is as safe from forgery as the cookie with
 * its CSRF token.
 */
export const SESSION_SCHEME = 'Session';

/** A new session for a person: the sealed value and its CSRF token. */
export async function newSession(secret: string, userId: string): Promise<{ readonly sealed: string; readonly csrf: string }> {
  const s: Session = { userId, csrf: randomId(), exp: Date.now() + SESSION_DAYS * 86_400_000 };
  return { sealed: await seal(secret, JSON.stringify(s)), csrf: s.csrf };
}

export async function sealSession(secret: string, userId: string): Promise<string> {
  return (await newSession(secret, userId)).sealed;
}

/** The session a request carries in its Authorization header, if it names the session scheme. */
export function carriedSession(header: string | null | undefined): string | undefined {
  const prefix = `${SESSION_SCHEME.toLowerCase()} `;
  return header?.toLowerCase().startsWith(prefix) ? header.slice(prefix.length).trim() || undefined : undefined;
}

export async function openSession(secret: string, cookie: string | undefined): Promise<Session | undefined> {
  if (!cookie) return undefined;
  const plain = await open(secret, cookie);
  if (!plain) return undefined;
  const s = JSON.parse(plain) as Session;
  return s.exp > Date.now() ? s : undefined;
}

/** What the hub keeps of a session that ended early: nothing it could be opened with. */
export const sessionMark = (csrf: string): Promise<string> => sha256(`session:${csrf}`);

/** Ends a session everywhere it was copied to, not only in the browser that signed out. */
export async function endSession(db: Db, csrf: string): Promise<void> {
  await db.query('insert into ended_sessions (mark) values ($1) on conflict do nothing', [await sessionMark(csrf)]);
}

/** Forgets the ended sessions that have ended by themselves since. */
export async function pruneSessions(db: Db): Promise<number> {
  return (await db.query("delete from ended_sessions where ended_at < now() - ($1 || ' days')::interval returning mark", [String(SESSION_DAYS)])).length;
}

/** With no maxAge the cookie lasts until the browser closes. */
export function cookieHeader(name: string, value: string, opts: { maxAge?: number; secure: boolean; path?: string }): string {
  return `${name}=${value}; Path=${opts.path ?? '/'}; HttpOnly; SameSite=Lax${opts.maxAge === undefined ? '' : `; Max-Age=${opts.maxAge}`}${opts.secure ? '; Secure' : ''}`;
}

export function readCookie(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const [k, ...rest] = part.trim().split('=');
    if (k === name) return rest.join('=');
  }
  return undefined;
}
