/**
 * Who may find an indexed item (VAN-3084): exactly who may open it in
 * Vantage, from its workspace. A personal workspace grants its owner; a
 * team workspace grants the group of its members. The target maps each
 * grant to the index's own identities.
 */
import type { AccessEntry } from '@vantage/publish';

/** The workspace fields an access list and an indexed item read. */
export interface IndexWorkspace {
  readonly id: string;
  readonly slug: string;
  readonly kind: 'personal' | 'team';
  readonly owner_user_id: string | null;
  /** The owner's email, or empty. */
  readonly owner_email: string;
}

/** The access list of everything in a workspace. A personal workspace whose owner is gone lists its members group, which holds no one. */
export function accessOf(ws: Pick<IndexWorkspace, 'id' | 'kind' | 'owner_user_id'>): readonly AccessEntry[] {
  if (ws.kind === 'personal' && ws.owner_user_id) return [{ kind: 'person', userId: ws.owner_user_id }];
  return [{ kind: 'members', workspaceId: ws.id }];
}
