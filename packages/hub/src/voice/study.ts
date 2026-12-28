/**
 * A study of how a person writes, or how a team publishes (VAN-5097): its
 * row, asked for once by its owner, and what it found, which is counts and
 * never a message. study-run.ts works it in the background.
 */
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { audit } from '../audit.ts';
import { randomId } from '../crypto.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { badRequest } from '../http.ts';
import { sproutConfigured } from '../sprout/credential.ts';
import { keyOf, OWNED, requireChange, type Owner } from './store.ts';

const Count = z.number().int().min(0);
export const FoundSchema = z.object({
  /** The first message it read, as an instant. */
  since: z.string().optional(),
  mail: Count.default(0),
  chat: Count.default(0),
  /** How each message was written. */
  made: z.object({ edited: Count, typed: Count, asis: Count, ai: Count }).optional(),
  /** Most of what they send is an assistant's, so that was read as their voice. */
  mostlyAi: z.boolean().optional(),
  groups: z.array(z.object({ id: z.string(), name: z.string(), count: Count, clear: z.boolean() })).default([]),
  /** The titles of their readers could not be read, so only names placed anyone. */
  noTitles: z.boolean().optional(),
  /** What a team study read. */
  pages: Count.default(0),
  edits: Count.default(0),
  /** How many things it asks about. */
  asks: Count.default(0),
  /** It wrote the first version, since the voice said nothing yet. */
  draft: z.boolean().optional(),
});
export type Found = z.output<typeof FoundSchema>;

export interface Study {
  readonly id: string;
  readonly state: 'waiting' | 'working' | 'done' | 'failed';
  readonly progress?: string;
  readonly found?: Found;
  readonly error?: string;
  readonly at: string;
  readonly ended?: string;
}

/** The newest study of a voice. */
export async function studyOf(db: Db, orgId: string, o: Owner): Promise<Study | undefined> {
  const r = await maybe<{ id: string; state: Study['state']; progress: string | null; found: unknown; error: string | null; created_at: Date; ended_at: Date | null }>(db, `select id, state, progress, found, error, created_at, ended_at from voice_studies where ${OWNED} and kind = 'study' order by created_at desc, id limit 1`, [orgId, ...keyOf(o)]);
  if (!r) return undefined;
  const found = r.found ? FoundSchema.safeParse(r.found) : undefined;
  return { id: r.id, state: r.state, at: r.created_at.toISOString(), ...(r.progress ? { progress: r.progress } : {}), ...(found?.success ? { found: found.data } : {}), ...(r.error ? { error: r.error } : {}), ...(r.ended_at ? { ended: r.ended_at.toISOString() } : {}) };
}

/** Asks for a study; one that is waiting or working already is the one it answers. */
export async function askStudy(ctx: AppContext, p: Principal, o: Owner): Promise<Study> {
  requireChange(p, o);
  if (!sproutConfigured(ctx.config)) throw badRequest('Sprout is not set up on this hub, so there is nobody to do the reading');
  const rows = await ctx.db.query("insert into voice_studies (id, org_id, user_id, workspace_id, asked_by) values ($1, $2, $3, $4, $5) on conflict do nothing returning id", [`vst_${randomId()}`, p.orgId, ...keyOf(o), p.userId]);
  if (rows.length) await audit(ctx.db, ctx.log, { orgId: p.orgId, who: p.userId, what: 'voice.study', surface: p.surface, target: o.kind === 'space' ? `workspace:${o.ws.id}` : o.kind });
  return (await studyOf(ctx.db, p.orgId, o))!;
}
