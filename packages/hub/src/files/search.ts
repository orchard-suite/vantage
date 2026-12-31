/**
 * Finding a file in OneDrive and SharePoint by the store's own search, as
 * the person (VAN-5028 point 12): every file they may open, on any site,
 * a page at a time. The names the hub knows answer first and by
 * themselves (`knownFiles`); this is what joins below them.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError, badRequest } from '../http.ts';
import { OWN_DRIVE, SEARCH, linkId } from './address.ts';
import { fileOf, ownDrive, SELECT, sitesFor, type DriveItem } from './facts.ts';
import type { FileRow } from './file-model.ts';
import { asked, PAGE_LIMIT_MS, withStore, type Store } from './session.ts';

export const FOUND_PAGE = 25;
/** The furthest a search goes: past it, other words find it sooner. */
const FURTHEST = 500;

/** One page of what the store found, and where the next begins. */
export interface FoundFiles {
  readonly files: readonly FileRow[];
  readonly next?: number;
}

interface SearchSaid {
  readonly value?: readonly { readonly hitsContainers?: readonly { readonly hits?: readonly { readonly hitId?: string; readonly resource?: DriveItem }[]; readonly moreResultsAvailable?: boolean }[] }[];
}

/** An item's id, as the store writes one; a search may give a hit's id and no item's. */
const ITEM = /^01[A-Z2-7]{32}$/;

/** An address as the store's search writes it, with nothing escaped, made one a browser opens whole: a `#` in a file's name would cut it short. */
export const escapedUrl = (url: string): string => (/[ #]/.test(url) ? url.replace(/%/g, '%25').replace(/#/g, '%23').replace(/ /g, '%20') : url);

/** What the person typed, as the store's search reads it: each word, or the start of one, and never its own marks. */
const searchWords = (q: string): string =>
  q
    .split(/[\s"():=<>*]+/)
    .filter((w) => w && !/^(AND|OR|NOT|NEAR|ONEAR|WORDS|XRANK)$/.test(w))
    .map((w) => `${w}*`)
    .join(' ');

/** The hubs whose file tools do not offer the wide search yet: until they do, a search is of the person's own store. */
const narrow = new WeakMap<object, number>();
const NARROW_MS = 10 * 60_000;

async function wide(ctx: AppContext, p: Principal, store: Store, q: string, from: number): Promise<FoundFiles> {
  const words = searchWords(q);
  if (!words) return { files: [] };
  const said = await asked<SearchSaid>(store, { method: 'POST', path: SEARCH, body: { requests: [{ entityTypes: ['driveItem'], query: { queryString: `${words} IsDocument:1` }, from, size: FOUND_PAGE }] } });
  const held = said.value?.[0]?.hitsContainers?.[0];
  const items = (held?.hits ?? []).flatMap(({ hitId, resource }) => {
    if (!resource?.name || resource.folder) return [];
    const r = resource.webUrl ? { ...resource, webUrl: escapedUrl(resource.webUrl) } : resource;
    const id = r.id ?? (hitId && ITEM.test(hitId) && r.parentReference?.driveId ? hitId : undefined);
    return id ? [{ item: { ...r, id }, link: false }] : r.webUrl ? [{ item: { ...r, id: linkId(r.webUrl) }, link: true }] : [];
  });
  const [own, sites] = await Promise.all([ownDrive(ctx.db, p.userId), sitesFor(ctx, p, store, items.map((x) => x.item))]);
  const files = items.flatMap(({ item, link }) => {
    const f = fileOf(item, own, sites);
    // A file named by its link alone is not yet known by its drive and item.
    return f ? [link ? { ...f, id: item.id, address: `files/${item.id}` } : f] : [];
  });
  return { files, ...(held?.moreResultsAvailable && from + FOUND_PAGE < FURTHEST ? { next: from + FOUND_PAGE } : {}) };
}

/** Files whose name or words hold `q`, as the store's own search finds them, from the `from`th on. */
export async function findFiles(ctx: AppContext, p: Principal, q: string, from = 0, signal?: AbortSignal): Promise<FoundFiles> {
  const words = q.trim();
  if (!words) throw badRequest('say what to look for: a word of the file name or its text');
  if (words.length > 200) throw badRequest('look for 200 characters or fewer');
  if (!Number.isInteger(from) || from < 0 || from > FURTHEST) throw badRequest('from is the next a page before it answered');
  return withStore(
    ctx,
    p,
    async (store) => {
      if (Date.now() - (narrow.get(ctx.fetch) ?? -Infinity) > NARROW_MS) {
        try {
          return await wide(ctx, p, store, words, from);
        } catch (err) {
          // The store or the way to it did not answer, or the person is not signed in: another search would do no better.
          if (!(err instanceof HttpError) || err.status === 503 || err.status === 403) throw err;
          // Only a refusal of the search itself says the tools lack it; words the store could not read are looked for the other way this once.
          if (err.status === 409 || err.status === 404 || /^the store answered (403|405)\b/.test(err.message)) narrow.set(ctx.fetch, Date.now());
          ctx.log.info('files.search.narrow', { why: err.message });
        }
      }
      if (from > 0) return { files: [] };
      const [own, found] = await Promise.all([ownDrive(ctx.db, p.userId), asked<{ value?: DriveItem[] }>(store, { path: `${OWN_DRIVE}/root/search(q='${words.replace(/'/g, "''")}')`, query: { $select: SELECT, $top: String(FOUND_PAGE) } })]);
      return { files: (found.value ?? []).flatMap((d) => fileOf(d, own, undefined, !d.parentReference?.driveId || own === undefined) ?? []) };
    },
    { limitMs: PAGE_LIMIT_MS, ...(signal ? { signal } : {}) },
  );
}
