/**
 * The chief of staff slot (VAN-5042 point 17): what Sprout is in a
 * person's conversation for the day. The skill an admin names at `sprout`
 * (`skills.chief`) fills it, as the conversation loaded it; with none, or
 * one the conversation did not load, the one that ships with Vantage does.
 */
import type { AppContext } from '../../context.ts';
import type { Principal } from '../../auth/principal.ts';
import { CHIEF_OF_STAFF } from '../instructions.ts';
import { sproutSettings } from '../settings.ts';
import { conversationSkills } from './session.ts';

/** A skill's text without its header. */
const body = (text: string): string => text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '').trim();

export async function chiefOfStaff(ctx: AppContext, p: Principal, conversationId: string): Promise<string> {
  const { chief } = await sproutSettings(ctx.db, p.orgId);
  if (!chief) return CHIEF_OF_STAFF;
  const skill = (await conversationSkills(ctx, p, conversationId)).find((s) => s.kind === 'skill' && `${s.namespace}:${s.name}` === chief);
  const text = skill ? body(skill.files['SKILL.md'] ?? '') : '';
  if (!text) ctx.log.warn('sprout.chief.default', { conversationId, chief, reason: skill ? 'empty' : 'not loaded' });
  return text || CHIEF_OF_STAFF;
}
