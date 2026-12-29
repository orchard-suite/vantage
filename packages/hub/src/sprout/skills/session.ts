/**
 * The skills a conversation loads (VAN-5042 point 16). At its first session
 * a conversation takes the newest version of each skill its person may use:
 * the marketplace's, the estate's own, and those of each team workspace
 * they belong to that writes skills. It keeps those versions, by id, until
 * it ends, so every later session of it loads the same, and a skill a turn
 * calls is counted against the version it began with (uses.ts).
 */
import type { AppContext } from '../../context.ts';
import type { Principal } from '../../auth/principal.ts';
import { memberWorkspaces } from '../../authz.ts';
import { sproutSettings } from '../settings.ts';
import { liveSkills, skillsById, type SkillKind, type SkillRow } from './store.ts';

/** A skill as a session loads it. */
export interface LoadedSkill {
  readonly id: string;
  readonly namespace: string;
  readonly kind: SkillKind;
  readonly name: string;
  readonly files: Readonly<Record<string, string>>;
  readonly scripts: readonly string[];
}

const loaded = (r: SkillRow): LoadedSkill => ({ id: r.id, namespace: r.namespace, kind: r.kind, name: r.name, files: r.files, scripts: r.scripts });

/** The newest version of each skill a person may use now. */
export async function skillsFor(ctx: AppContext, p: Principal): Promise<SkillRow[]> {
  const [rows, settings, mine] = await Promise.all([liveSkills(ctx.db, p.orgId), sproutSettings(ctx.db, p.orgId), memberWorkspaces(ctx.db, p)]);
  const teams = new Set(mine.filter((w) => w.kind === 'team' && settings.workspaces.has(w.id)).map((w) => w.id));
  return rows.filter((r) => !r.refused && !settings.skillsOff.has(`${r.namespace}:${r.name}`) && (r.workspace_id === null || teams.has(r.workspace_id)));
}

/** The skills a conversation loads: those it began with, or, at its first session, the newest, which it keeps. */
export async function conversationSkills(ctx: AppContext, p: Principal, conversationId: string): Promise<LoadedSkill[]> {
  const [row] = await ctx.db.query<{ skills: string[] | null }>('select skills from sprout_conversations where id = $1', [conversationId]);
  if (row?.skills) return (await skillsById(ctx.db, p.orgId, row.skills)).map(loaded);
  const now = await skillsFor(ctx, p);
  // Two sessions that open at once keep one set: the first to write it.
  const kept = await ctx.db.query<{ skills: string[] }>('update sprout_conversations set skills = $2 where id = $1 and skills is null returning skills', [conversationId, now.map((r) => r.id)]);
  if (kept.length) return now.map(loaded);
  return conversationSkills(ctx, p, conversationId);
}
