/** How long a hub keeps Sprout's conversations (VAN-5027): an admin sets it, and the daily clean-up deletes what is older. */
import type { AppContext } from '../context.ts';
import { orgSetting } from '../org-settings.ts';
import { forgetAttachments } from './attachments.ts';
import { countOlderThan, deleteOlderThan } from './store.ts';
import { recordsSettings } from './records.ts';

/** The org setting an admin keeps it under. */
export const RETENTION_KEY = 'sproutRetentionDays';
/** Days a conversation untouched is kept when the admin has set none. */
export const DEFAULT_RETENTION_DAYS = 90;

export async function retentionDays(ctx: Pick<AppContext, 'db'>, orgId: string): Promise<number> {
  const v = await orgSetting(ctx.db, orgId, RETENTION_KEY);
  return typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : DEFAULT_RETENTION_DAYS;
}

/** Deletes the organization's conversations older than it keeps, and kept ones past the floor and free of holds, with their files; answers how many. */
export async function sweepConversations(ctx: Pick<AppContext, 'db' | 'blob'>, orgId: string): Promise<number> {
  const r = await recordsSettings(ctx.db, orgId);
  const gone = await deleteOlderThan(ctx.db, orgId, await retentionDays(ctx, orgId), { floorDays: r.floor_days, holds: r.holds });
  await forgetAttachments(ctx.blob, gone);
  return gone.length;
}

/** How many conversations the next sweep would delete. */
export async function conversationsPast(ctx: Pick<AppContext, 'db'>, orgId: string): Promise<number> {
  const r = await recordsSettings(ctx.db, orgId);
  return countOlderThan(ctx.db, orgId, await retentionDays(ctx, orgId), { floorDays: r.floor_days, holds: r.holds });
}
