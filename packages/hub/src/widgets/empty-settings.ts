/**
 * The empty words an estate keeps (VAN-5066): what a Platform admin changed
 * of each spot's words on Hub settings, laid over the hub's own
 * (`empty.ts`). Saved as the organization's setting and live at once; each
 * change is audited.
 */
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import { audit, type Surface } from '../audit.ts';
import { badRequest, forbidden } from '../http.ts';
import { orgSetting, setOrgSetting } from '../org-settings.ts';
import { can } from '../roles.ts';
import { EMPTY_SPOTS, emptyWords, type EmptyChanges, type EmptySpot, type EmptyWords } from './empty.ts';

const KEY = 'empty';

const Line = z.string().trim().min(1).max(200);
const Act = z.union([z.object({ label: z.string().trim().min(1).max(40), ask: Line }).strict(), z.object({ label: z.string().trim().min(1).max(40), href: z.string().trim().regex(/^\/[^\s]*$/, 'a page of this hub, starting /') }).strict()]);
const Words = z.object({ what: Line, start: Line, act: Act, failed: Line }).partial().strict();
const ChangesSchema = z.partialRecord(z.enum(EMPTY_SPOTS as [EmptySpot, ...EmptySpot[]]), Words);

/** What the estate changed; changes that no longer read are left out, so the hub's words show. */
export async function emptyChanges(db: Db, orgId: string): Promise<EmptyChanges> {
  const parsed = ChangesSchema.safeParse((await orgSetting(db, orgId, KEY)) ?? {});
  return parsed.success ? (parsed.data as EmptyChanges) : {};
}

/** Every spot's words as this estate says them. */
export const emptyFor = async (db: Db, orgId: string): Promise<Readonly<Record<EmptySpot, EmptyWords>>> => emptyWords(await emptyChanges(db, orgId));

/** Keeps the changes a Platform admin sends, all at once; an empty object goes back to the hub's words. */
export async function writeEmpty(ctx: AppContext, p: Principal, input: unknown, surface: Surface): Promise<{ status: 'saved' | 'unchanged'; changes: EmptyChanges }> {
  if (!can(p, 'hub', 'act')) throw forbidden('only whoever acts in Hub settings changes what empty spots say');
  const r = ChangesSchema.safeParse(input);
  if (!r.success) throw badRequest(`the words do not read: ${r.error.issues.map((i) => `${i.path.join('.') || 'words'}: ${i.message}`).join('; ')}`);
  const before = await emptyChanges(ctx.db, p.orgId);
  if (JSON.stringify(before) === JSON.stringify(r.data)) return { status: 'unchanged', changes: before };
  await setOrgSetting(ctx.db, p.orgId, KEY, r.data);
  await audit(ctx.db, ctx.log, { orgId: p.orgId, who: p.userId, what: 'empty.words', surface, target: KEY, details: { spots: Object.keys(r.data) } });
  return { status: 'saved', changes: r.data as EmptyChanges };
}
