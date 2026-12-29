/**
 * Keeps each skill a turn used (VAN-5042 point 16), for the catalog's
 * counts, a space's and those of its person's packs alike. The work log
 * names it already: the call reads `Skill` with the name Sprout called it
 * by, `<plugin>:<name>`, and the plugin says where it came from.
 */
import type { AppContext } from '../../context.ts';
import type { EventBody } from '../contract.ts';
import { maybe } from '../../db/db.ts';
import { spaceOfPlugin } from './names.ts';
import { keepSkillUse } from './store.ts';

/** The tool Claude Code calls a skill with. */
export const SKILL_TOOL = 'Skill';

/** The skill a call used, when it is a skill call: its plugin, and its own name. */
export function skillCalled(e: EventBody): { namespace: string; name: string } | undefined {
  if (e.kind !== 'tool.started' || e.name !== SKILL_TOOL || !e.input || typeof e.input !== 'object') return undefined;
  const said = (e.input as { skill?: unknown }).skill;
  if (typeof said !== 'string') return undefined;
  const plain = said.replace(/^\//, '');
  const at = plain.indexOf(':');
  return at > 0 ? { namespace: plain.slice(0, at), name: plain.slice(at + 1) } : { namespace: '', name: plain };
}

/** Keeps a skill call's use against the version the conversation began with, never failing the turn for it. */
export function noteSkillUse(ctx: AppContext, conv: { readonly id: string; readonly org_id: string; readonly user_id: string }, e: EventBody): void {
  const used = skillCalled(e);
  if (!used) return;
  void (async () => {
    const space = spaceOfPlugin(used.namespace);
    const skill = space === undefined ? undefined : await maybe<{ id: string }>(ctx.db, "select s.id from sprout_skills s join sprout_conversations c on s.id = any(c.skills) where c.id = $1 and s.origin = 'workspace' and s.namespace = $2 and s.name = $3", [conv.id, space, used.name]);
    ctx.metrics.sproutSkillUses.add(1, { origin: skill ? 'space' : 'installed' });
    ctx.log.info('sprout.skill.used', { conversationId: conv.id, skill: `${used.namespace}:${used.name}`, version: skill?.id ?? null });
    await keepSkillUse(ctx.db, { orgId: conv.org_id, conversationId: conv.id, userId: conv.user_id, namespace: used.namespace, name: used.name, ...(skill ? { skillId: skill.id } : {}) });
  })().catch((err: unknown) => ctx.log.error('sprout.skill.use.failed', { conversationId: conv.id, error: err }));
}
