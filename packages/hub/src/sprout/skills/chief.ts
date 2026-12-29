/**
 * The chief of staff slot (VAN-5042 point 17): what Sprout is in a
 * person's conversation for the day. The estate's skill an admin names at
 * `sprout` (`skills.chief`) fills it, at the version the conversation began
 * with; with none, or one the conversation did not begin with, the one that
 * ships with Vantage does.
 */
import type { AppContext } from '../../context.ts';
import { CHIEF_OF_STAFF, skillBody } from '../instructions.ts';
import { sproutSettings } from '../settings.ts';
import { calledName } from './names.ts';
import type { SkillRow } from './store.ts';

/** The brief for a day's conversation, from the skills it began with. */
export async function chiefOfStaff(ctx: AppContext, orgId: string, conversationId: string, skills: readonly SkillRow[]): Promise<string> {
  const { chief } = await sproutSettings(ctx.db, orgId);
  if (!chief) return CHIEF_OF_STAFF;
  const skill = skills.find((s) => s.origin === 'estate' && calledName(s) === chief);
  const text = skill ? skillBody(skill.files['SKILL.md'] ?? '') : '';
  if (!text) ctx.log.warn('sprout.chief.default', { conversationId, chief, reason: skill ? 'empty' : 'not loaded' });
  return text || CHIEF_OF_STAFF;
}
