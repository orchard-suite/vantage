/**
 * What every list of documents shares: whose space is whose, how long ago,
 * a document's address, and its folders. The Library shapes the cards
 * (library-page.ts).
 */
import { ownSpace } from '../areas/area.ts';
import { AREA_NAME } from '../areas/words.ts';
import type { AccessibleWorkspace } from '../authz.ts';
import { updatedLabel } from '../day.ts';

export const isMine = (w: AccessibleWorkspace, userId: string): boolean => w.kind === 'personal' && w.owner_user_id === userId;

/** Whether a space is the reader's own: their personal space, or the restricted area inside it (VAN-2025). */
export const isOwn = (w: AccessibleWorkspace, userId: string): boolean => ownSpace(w) && w.owner_user_id === userId;
export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** "3h ago" for a card; the exact time rides in the title. */
export function when(d: Date, now: number): string {
  return updatedLabel(d, now).replace(/^Updated /, '').replace(/^just now$/, 'Just now');
}

/** Your own space is "Your space" and the area inside it Restricted; everyone else's keeps its name. */
export function spaceName(w: Pick<AccessibleWorkspace, 'kind' | 'owner_user_id' | 'name'>, userId: string): string {
  if (w.owner_user_id === userId && w.kind === 'personal') return 'Your space';
  return w.owner_user_id === userId && w.kind === 'area' ? AREA_NAME : w.name;
}
