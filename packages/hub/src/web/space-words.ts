/**
 * The words and addresses a space's settings share between the hub that
 * builds the page and the app that draws it: its API's address, the roles
 * a member may hold, and who may delete diagrams. Pure, so the app may
 * import it.
 */
import type { DeleteRule } from '../authz.ts';

export const spaceApi = (slug: string): string => `/api/v1/workspaces/${encodeURIComponent(slug)}`;

export const DELETE_RULE_TEXT: Readonly<Record<DeleteRule, string>> = { makers: 'The person who made it', authors: 'Anyone who can edit', owner: 'Only the owner' };

export const ROLE_TEXT = { filer: 'Can file requests', viewer: 'Can view', author: 'Can edit' } as const;
export type MemberRole = keyof typeof ROLE_TEXT;
