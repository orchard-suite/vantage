/**
 * How a file in a person's store is named here, and where the store holds
 * it (VAN-5028). A file in the person's own drive is `files/<item>`, one
 * elsewhere, such as a SharePoint library, `files/<drive>~<item>`, and one
 * known by its link alone `files/u!<link>`, the store's own form of a
 * shared link, until the worker reads which file it is. Each is one path
 * segment. Pure, so the app reads a name the same way.
 */
import { badRequest } from '../http.ts';

/** The root of a file's address. */
export const FILES = 'files';
/** An id as a store gives one: letters, digits, and the marks a drive's or an item's id holds. */
const PART = '[A-Za-z0-9!._-]{1,200}';
const ID = new RegExp(`^(?:u![A-Za-z0-9_-]{1,2000}|${PART}(?:~${PART})?)$`);
const GRAPH = '/v1.0';
/** Marks a file outside the person's own drive: its drive, then its item. No store's id holds it. */
const ELSEWHERE = '~';

export const fileAddress = (id: string): string => `${FILES}/${id}`;

export const isFileId = (id: string): boolean => ID.test(id);

/** A file's id from an address, refused when it is not one a store gives. */
export function requireFileId(id: string): string {
  if (!isFileId(id)) throw badRequest(`${FILES}/${id} names no file: a file's address is ${FILES}/<id>, with the id its store gives it`);
  return id;
}

/** Whether an id is a link's alone: which file it is, its store says. */
export const isLinkId = (id: string): boolean => id.startsWith('u!');

/** A link into the store as an id, in the form the store takes a shared link. */
export const linkId = (url: string): string => `u!${btoa(String.fromCharCode(...new TextEncoder().encode(url))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`;

/** The link an id was made of. */
export const linkOf = (id: string): string => Buffer.from(id.slice(2), 'base64url').toString('utf8');

/** The id of an item in a drive: the item's own in the person's drive, both elsewhere. */
export const fileIdOf = (own: string | undefined, drive: string | undefined, item: string): string => (!drive || drive === own ? item : `${drive}${ELSEWHERE}${item}`);

/** The drive and the item an id names; no drive for the person's own. */
export function partsOfId(id: string): { readonly drive?: string; readonly item: string } {
  const at = id.indexOf(ELSEWHERE);
  return at < 0 ? { item: id } : { drive: id.slice(0, at), item: id.slice(at + 1) };
}

/** Where the store holds a file. */
export function itemPath(id: string): string {
  requireFileId(id);
  if (isLinkId(id)) return `${GRAPH}/shares/${id}/driveItem`;
  const { drive, item } = partsOfId(id);
  return drive ? `${GRAPH}/drives/${drive}/items/${item}` : `${GRAPH}/me/drive/items/${item}`;
}

/** The person's own drive in the store. */
export const OWN_DRIVE = `${GRAPH}/me/drive`;
export const SEARCH = `${GRAPH}/search/query`;
export const sitePath = (site: string): string => `${GRAPH}/sites/${site}`;
