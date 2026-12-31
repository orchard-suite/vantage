/**
 * The words and addresses a space's settings share between the hub that
 * builds the page and the app that draws it: its API's address, the roles
 * a member may hold, and who may delete diagrams. Pure, so the app may
 * import it.
 */
import type { DeleteRule } from '../authz.ts';

export const spaceApi = (slug: string): string => `/api/v1/workspaces/${encodeURIComponent(slug)}`;

export const DELETE_RULE_TEXT: Readonly<Record<DeleteRule, string>> = { makers: 'The person who made it', authors: 'Anyone who can edit', owner: 'Only the owner' };

export const ROLE_TEXT = { filer: 'Can file requests', stakeholder: 'Stakeholder', viewer: 'Can view', author: 'Can edit' } as const;
export type MemberRole = keyof typeof ROLE_TEXT;

/** The share of what a team uses in its tracker that comes across, as a whole percent, never rounded up: 100% means all of it. */
export const percentAcross = (c: { readonly across: number; readonly total: number }): string => `${c.total ? Math.floor((c.across / c.total) * 100) : 0}%`;

/** The address of a space's move report. */
export const moveReportHref = (slug: string): string => `/settings/spaces/${encodeURIComponent(slug)}#sp-move`;

/** The address of a space's Activity. */
export const spaceActivityHref = (slug: string): string => `/w/${encodeURIComponent(slug)}/activity`;
