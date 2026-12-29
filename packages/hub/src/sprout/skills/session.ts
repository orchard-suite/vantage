/**
 * The hub's own skills a conversation holds (VAN-5042 point 16): those of
 * each team space its person belongs to that writes skills, and the
 * estate's, one of which may fill the chief of staff slot (chief.ts). Every
 * other skill comes from its person's packs, which the shared host reads
 * from Toolshed and the hub keeps no copy of (ORC-0080 point 3). A
 * conversation takes the newest version of each at its first session and
 * keeps those, by id, until it ends, so every later session of it loads the
 * same, and a skill a turn calls is counted against the version it began
 * with (uses.ts).
 */
import type { AppContext } from '../../context.ts';
import type { Principal } from '../../auth/principal.ts';
import { memberWorkspaces } from '../../authz.ts';
import { sproutSettings } from '../settings.ts';
import { calledName, spacePlugin } from './names.ts';
import { liveSkills, skillsById, type SkillRow } from './store.ts';

/** A space's skill as the shared host loads it: the plugin it is in, its own name, and its SKILL.md. */
export interface SpaceSkill {
  readonly plugin: string;
  readonly name: string;
  readonly text: string;
}

/** The space skills among those a conversation holds, for the shared host to load beside its person's packs. */
export function spaceSkills(held: readonly SkillRow[]): SpaceSkill[] {
  return held.filter((s) => s.origin === 'workspace').map((s) => ({ plugin: spacePlugin(s.namespace), name: s.name, text: s.files['SKILL.md'] ?? '' }));
}

/** The newest version of each of the hub's skills a person may use now. */
async function skillsFor(ctx: AppContext, p: Principal): Promise<SkillRow[]> {
  const [rows, settings, mine] = await Promise.all([liveSkills(ctx.db, p.orgId), sproutSettings(ctx.db, p.orgId), memberWorkspaces(ctx.db, p)]);
  const teams = new Set(mine.filter((w) => w.kind === 'team' && settings.workspaces.has(w.id)).map((w) => w.id));
  return rows.filter((r) => !settings.skillsOff.has(calledName(r)) && (r.workspace_id === null || teams.has(r.workspace_id)));
}

/** The hub's skills a conversation holds: those it began with, or, at its first session, the newest, which it keeps. */
export async function conversationSkills(ctx: AppContext, p: Principal, conversationId: string): Promise<SkillRow[]> {
  const [row] = await ctx.db.query<{ skills: string[] | null }>('select skills from sprout_conversations where id = $1', [conversationId]);
  if (!row) return [];
  if (row.skills) return skillsById(ctx.db, p.orgId, row.skills);
  const now = await skillsFor(ctx, p);
  // Two sessions that open at once keep one set: the first to write it.
  const kept = await ctx.db.query<{ skills: string[] }>('update sprout_conversations set skills = $2 where id = $1 and skills is null returning skills', [conversationId, now.map((r) => r.id)]);
  if (kept.length) return now;
  return conversationSkills(ctx, p, conversationId);
}
