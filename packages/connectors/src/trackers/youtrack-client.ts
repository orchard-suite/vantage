/** Asks YouTrack's REST API (`<url>/api/`), signed with the source's token, and says who its accounts are. */
import { z } from 'zod';
import { fetchJson, HttpError, type ConnectorContext } from '../connector.ts';
import type { TicketPerson } from './ticket.ts';

export const YoutrackSourceSchema = z
  .object({
    url: z.string().url().describe('The instance, for example https://tracker.example.com'),
    project: z.string().min(1).describe("The project's short name (SHOP) or its database id (0-12)"),
    token: z.string().min(1).describe('Secret reference for a permanent token; on a laptop, the path of the file that holds it'),
    pageSize: z.number().int().min(1).max(500).default(100),
  })
  .strict();

export type YoutrackSource = z.output<typeof YoutrackSourceSchema>;
export type YtCtx = ConnectorContext<YoutrackSource>;

export interface YtUser {
  login?: string;
  email?: string;
  fullName?: string;
  name?: string;
}

export const USER = 'login,email,fullName,name';

/** Accounts YouTrack makes its own changes as; history by them is the system's. */
const SYSTEM = /^(login_change_handler_|custom_fields_user_|system_user@)/;

export function ytPerson(u: YtUser | null | undefined): TicketPerson | undefined {
  if (!u) return undefined;
  const login = u.login ?? undefined;
  if (login !== undefined && SYSTEM.test(login)) return { login, name: 'system', system: true };
  return { ...(login !== undefined ? { login } : {}), ...(u.email ? { email: u.email } : {}), ...((u.fullName ?? u.name) ? { name: (u.fullName ?? u.name)! } : {}) };
}

export const site = (ctx: YtCtx): string => ctx.config.url.replace(/\/$/, '');

async function headers(ctx: YtCtx): Promise<Record<string, string>> {
  return { authorization: `Bearer ${await ctx.secrets(ctx.config.token)}`, accept: 'application/json' };
}

/** What an address answers; a status in `expected` is thrown with no word in the log. */
export async function ask<T>(ctx: YtCtx, path: string, expected: readonly number[] = []): Promise<T> {
  return fetchJson<T>(ctx, `${site(ctx)}/api${path}`, { headers: await headers(ctx), expected });
}

/** One thing by its address; undefined when YouTrack holds none there. */
export async function askOne<T>(ctx: YtCtx, path: string): Promise<T | undefined> {
  try {
    return await ask<T>(ctx, path, [404]);
  } catch (err) {
    if (err instanceof HttpError && err.status === 404) return undefined;
    throw err;
  }
}

/** Every row of a list, asked for a page at a time with $top and $skip. */
export async function* pages<T>(ctx: YtCtx, path: string, expected: readonly number[] = []): AsyncIterable<T> {
  const size = ctx.config.pageSize;
  for (let skip = 0; ; skip += size) {
    const rows = await ask<T[]>(ctx, `${path}${path.includes('?') ? '&' : '?'}$top=${size}&$skip=${skip}`, expected);
    yield* rows;
    if (rows.length < size) return;
  }
}

/** A whole list, or its first `max` rows. */
export async function all<T>(ctx: YtCtx, path: string, { max = Infinity, expected = [] }: { max?: number; expected?: readonly number[] } = {}): Promise<T[]> {
  const out: T[] = [];
  for await (const r of pages<T>(ctx, path, expected)) {
    if (out.length >= max) break;
    out.push(r);
  }
  return out;
}

/** A file's bytes as a stream, signed as every read is. */
export async function download(ctx: YtCtx, url: string): Promise<ReadableStream<Uint8Array>> {
  const res = await ctx.fetch(url, { headers: await headers(ctx), signal: ctx.signal });
  if (!res.ok) throw new HttpError(res.status, url, await res.text());
  return res.body ?? new Blob([]).stream();
}

/** The project a source reads. */
export interface YtProject {
  readonly id: string;
  readonly shortName: string;
  readonly name: string;
  /** Whether it is a help desk project, whose tickets people outside the team write in on. */
  readonly desk: boolean;
  /** The address its own mail goes out from, whose account is no person. */
  readonly mailbox?: string;
}

export async function projectOf(ctx: YtCtx): Promise<YtProject> {
  const p = ctx.config.project;
  const found = (await all<{ id: string; shortName: string; name?: string; fromEmail?: string | null; projectType?: { id?: string } }>(ctx, '/admin/projects?fields=id,shortName,name,fromEmail,projectType(id)')).find((x) => x.id === p || x.shortName.toLowerCase() === p.toLowerCase());
  if (!found) throw new Error(`YouTrack has no project ${p} that this token can read`);
  return { id: found.id, shortName: found.shortName, name: found.name ?? found.shortName, desk: found.projectType?.id === 'HELPDESK', ...(found.fromEmail ? { mailbox: found.fromEmail } : {}) };
}
