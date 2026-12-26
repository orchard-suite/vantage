/**
 * What a proving space is to the rest of the hub: an organization of its
 * own, on made-up work, that one check opens and closes (open.ts). Its id
 * carries the organization it was opened from, its home, so any part of
 * the hub knows one from its id alone. Every read is one organization's,
 * so nothing made there shows in the home's Inbox, plans, or counts.
 */
import { randomId } from '../crypto.ts';
import type { Db } from '../db/db.ts';

const PREFIX = 'prove.';

/** A new proving space's id, for the organization it is opened from. */
export const provingId = (home: string): string => `${PREFIX}${home}.${randomId()}`;

/** Whether an organization is a proving space. */
export const isProving = (orgId: string): boolean => orgId.startsWith(PREFIX);

/** The organization a proving space was opened from; any other organization is its own. */
export const homeOf = (orgId: string): string => (isProving(orgId) ? orgId.slice(PREFIX.length, orgId.lastIndexOf('.')) : orgId);

/** SQL for whether the organization in the column `id` is no proving space. */
export const noProving = (id: string): string => `not starts_with(${id}, '${PREFIX}')`;

/** Every organization but the proving spaces: what a pass over all of them reads. */
export const HOMES = `select id from orgs where ${noProving('id')}`;

/** The organizations that have a proving space open. */
export const provingHomes = async (db: Db): Promise<string[]> => [...new Set((await db.query<{ id: string }>(`select id from orgs where not (${noProving('id')})`)).map((r) => homeOf(r.id)))];

/** SQL for whether the organization in the column `id` is the one `home` names, or a proving space opened from it: whose work the hub's one shared host serves. */
export const servedBy = (id: string, home: string): string => `${id} in (select so.id from orgs so where so.id = ${home} or starts_with(so.id, '${PREFIX}' || ${home} || '.'))`;

/** Whether what one organization's runtime holds may reach another's: its own, or a proving space opened from it. */
export const serves = (home: string, orgId: string): boolean => homeOf(orgId) === home;
