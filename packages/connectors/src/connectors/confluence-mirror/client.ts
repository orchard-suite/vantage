/**
 * The Confluence Cloud reads a mirror makes (VAN-3202), all through the v2
 * REST API with an email and an API token, and all through the site's gate
 * (`siteFetch`), so a busy site is waited out. A list follows the
 * `_links.next` each answer names.
 */
import { siteFetch } from '../../backoff.ts';
import { fetchJson, HttpError, type ConnectorContext } from '../../connector.ts';

export interface ConfluenceSignIn {
  readonly url: string;
  readonly email: string;
  readonly token: string;
}

export interface ConfluenceSpace {
  readonly id: string;
  readonly key: string;
  readonly name: string;
  readonly homepageId?: string;
}

export interface ConfluenceVersion {
  readonly number: number;
  readonly createdAt?: string;
  readonly authorId?: string;
}

export interface ConfluencePage {
  readonly id: string;
  readonly status?: string;
  readonly title: string;
  readonly parentId?: string | null;
  readonly parentType?: string | null;
  readonly position?: number | null;
  /** Who made the page. */
  readonly authorId?: string;
  readonly createdAt?: string;
  readonly version?: ConfluenceVersion;
  readonly body?: { readonly atlas_doc_format?: { readonly value?: string } };
  readonly _links?: { readonly webui?: string };
}

export interface ConfluenceFolder {
  readonly id: string;
  readonly title: string;
  readonly parentId?: string | null;
  readonly parentType?: string | null;
  readonly position?: number | null;
  /** ISO time it was made. */
  readonly createdAt?: string;
  readonly _links?: { readonly webui?: string };
}

/** A folder as Confluence answers it: its time is milliseconds since the epoch, where a page's is ISO text. */
interface FolderAnswer extends Omit<ConfluenceFolder, 'createdAt'> {
  readonly createdAt?: string | number | null;
}

/** A time Confluence gave, in either of its shapes, as ISO text; undefined when it is neither. */
function isoTime(at: string | number | null | undefined): string | undefined {
  const ms = typeof at === 'number' ? at : typeof at === 'string' ? Date.parse(at) : Number.NaN;
  return Number.isFinite(ms) ? new Date(ms).toISOString() : undefined;
}

export interface ConfluenceAttachment {
  readonly id: string;
  readonly title: string;
  readonly mediaType?: string;
  readonly fileId?: string;
  readonly fileSize?: number;
  readonly downloadLink?: string;
  readonly version?: ConfluenceVersion;
}

/** An account as Confluence's bulk lookup answers it. */
export interface ConfluenceUser {
  readonly accountId: string;
  readonly accountType?: string;
  readonly email?: string;
  readonly displayName?: string;
  readonly publicName?: string;
}

interface Many<T> {
  readonly results: readonly T[];
  readonly _links?: { readonly next?: string };
}

type Ctx = Pick<ConnectorContext, 'fetch' | 'signal' | 'log' | 'secrets'>;

/** A client for one site, its calls signed and gated. */
export interface Confluence {
  readonly site: string;
  space(key: string): Promise<ConfluenceSpace>;
  pages(spaceId: string): Promise<ConfluencePage[]>;
  bodies(ids: readonly string[]): Promise<ConfluencePage[]>;
  folder(id: string): Promise<ConfluenceFolder | undefined>;
  restricted(kind: 'pages' | 'folders', id: string): Promise<boolean>;
  attachments(pageId: string): Promise<ConfluenceAttachment[]>;
  download(a: ConfluenceAttachment): Promise<ReadableStream<Uint8Array>>;
  users(accountIds: readonly string[]): Promise<ConfluenceUser[]>;
}

/** The most ids one bulk read of pages names. */
export const BODIES_AT_ONCE = 250;
/** The most accounts one bulk lookup names. */
const USERS_AT_ONCE = 100;

export async function confluence(given: Ctx, s: ConfluenceSignIn): Promise<Confluence> {
  const site = s.url.replace(/\/$/, '');
  const ctx = { ...given, fetch: siteFetch(given.fetch, site, given) };
  const token = await ctx.secrets(s.token);
  const headers = { authorization: `Basic ${btoa(`${s.email}:${token}`)}`, accept: 'application/json' };
  const api = `${site}/wiki/api/v2`;
  const get = <T>(url: string, expected?: readonly number[]): Promise<T> => fetchJson<T>(ctx, url, { headers, ...(expected ? { expected } : {}) });
  const all = async <T>(first: string): Promise<T[]> => {
    const out: T[] = [];
    for (let url: string | undefined = first; url; ) {
      const page: Many<T> = await get<Many<T>>(url);
      out.push(...page.results);
      const next: string | undefined = page._links?.next;
      url = next ? `${site}${next.startsWith('/wiki') ? '' : '/wiki'}${next}` : undefined;
    }
    return out;
  };
  return {
    site,
    async space(key) {
      const found = await get<Many<ConfluenceSpace>>(`${api}/spaces?keys=${encodeURIComponent(key)}&limit=1`);
      const space = found.results[0];
      if (!space) throw new Error(`Confluence ${site} has no space ${key} this token can read`);
      return space;
    },
    pages: (spaceId) => all<ConfluencePage>(`${api}/spaces/${spaceId}/pages?status=current&limit=250`),
    bodies: (ids) => all<ConfluencePage>(`${api}/pages?id=${ids.join(',')}&body-format=atlas_doc_format&limit=250`),
    async folder(id) {
      try {
        const { createdAt, ...folder } = await get<FolderAnswer>(`${api}/folders/${id}`, [404]);
        const at = isoTime(createdAt);
        return { ...folder, ...(at ? { createdAt: at } : {}) };
      } catch (err) {
        if (err instanceof HttpError && err.status === 404) return undefined;
        throw err;
      }
    },
    async restricted(kind, id) {
      const r = await get<{ state?: string }>(`${api}/${kind}/${id}/restriction-state`);
      return r.state === 'VIEW_RESTRICTED';
    },
    attachments: (pageId) => all<ConfluenceAttachment>(`${api}/pages/${pageId}/attachments?status=current&limit=250`),
    async download(a) {
      const url = `${site}/wiki${a.downloadLink ?? ''}`;
      const res = await ctx.fetch(url, { headers, signal: ctx.signal });
      if (!res.ok) throw new HttpError(res.status, url, await res.text());
      return res.body ?? new Blob([]).stream();
    },
    async users(accountIds) {
      const out: ConfluenceUser[] = [];
      for (let i = 0; i < accountIds.length; i += USERS_AT_ONCE) {
        const ask = accountIds.slice(i, i + USERS_AT_ONCE);
        const got = await fetchJson<Many<ConfluenceUser>>(ctx, `${api}/users-bulk`, { method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify({ accountIds: ask }) });
        out.push(...got.results);
      }
      return out;
    },
  };
}

/** Runs `fn` over every item, `n` at a time, in order of the answers' places. */
export async function each<T, R>(items: readonly T[], n: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]!);
    }
  };
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, worker));
  return out;
}
