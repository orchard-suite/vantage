/**
 * The chief of staff slot (VAN-5042 point 17): what Sprout is in a
 * person's conversation for the day. The estate's skill an admin names at
 * `sprout` (`skills.chief`) fills it, at the version the conversation began
 * with; with none, or one the conversation did not begin with, the one that
 * ships with Vantage does.
 */
import type { Principal } from '../../auth/principal.ts';
import type { AppContext } from '../../context.ts';
import { CHIEF_FACTS } from '../chat-facts.ts';
import { CHIEF_OF_STAFF, skillBody } from '../instructions.ts';
import { sproutSettings } from '../settings.ts';
import { calledName, ESTATE } from './names.ts';
import { liveSkill, type SkillRow } from './store.ts';
import { writeSkill } from './text.ts';

/** What only that conversation shows, then the words that fill the slot. */
const brief = (words: string): string => `${CHIEF_FACTS}\n\n${words}`;

/** The brief for a day's conversation, from the skills it began with: the last part of its stack (stack.ts). */
export async function chiefOfStaff(ctx: AppContext, orgId: string, conversationId: string, skills: readonly SkillRow[]): Promise<string> {
  const { chief } = await sproutSettings(ctx.db, orgId);
  if (!chief) return brief(CHIEF_OF_STAFF);
  const skill = skills.find((s) => s.origin === 'estate' && calledName(s) === chief);
  const text = skill ? skillBody(skill.files['SKILL.md'] ?? '') : '';
  if (!text) ctx.log.warn('sprout.chief.default', { conversationId, chief, reason: skill ? 'empty' : 'not loaded' });
  return brief(text || CHIEF_OF_STAFF);
}

/** The brief a day's conversation that began now would have. */
export async function chiefNow(ctx: Pick<AppContext, 'db'>, orgId: string): Promise<string> {
  const { chief } = await sproutSettings(ctx.db, orgId);
  const skill = chief ? await liveSkill(ctx.db, orgId, ESTATE, chief.slice(ESTATE.length + 1)) : undefined;
  return brief((skill ? skillBody(skill.files['SKILL.md'] ?? '') : '') || CHIEF_OF_STAFF);
}

/** The estate's own chief of staff, where it has written none by another name. */
const OWN = 'chief-of-staff';
const HEAD = `---\nname: ${OWN}\ndescription: Plans a person's day as their chief of staff, across every program they run.\n---\n`;

/** Saves the words the chief of staff follows into the estate's skill that fills the slot, its header left as it was, or into a new one; answers the name to call it by. */
export async function writeChief(ctx: AppContext, p: Principal, text: string): Promise<string> {
  const { chief } = await sproutSettings(ctx.db, p.orgId);
  const name = chief?.slice(ESTATE.length + 1) ?? OWN;
  const was = (await liveSkill(ctx.db, p.orgId, ESTATE, name))?.files['SKILL.md'] ?? '';
  const head = /^---\r?\n[\s\S]*?\r?\n---\r?\n/.exec(was)?.[0] ?? HEAD;
  await writeSkill(ctx, p, `${ESTATE}/${name}`, `${head}\n${text}`);
  return `${ESTATE}:${name}`;
}
