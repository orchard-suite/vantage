/**
 * Who a stack of instructions is for: the part that is the same for a whole
 * conversation. The organization's layer, the persona, and the layers the
 * estate's shed hands them, broadest first. A person's own conversations
 * end with their own words: facts, cards, and standing text. A builder and
 * a job hold nobody's.
 *
 * The shed (toolshed/handed.ts) says which layers and which persona, from
 * the same entries it hands out tools by. The hub holds every text here.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { cardsTold } from '../cards/told.ts';
import { sha256 } from '../crypto.ts';
import type { Fact, Prefs } from '../prefs/model.ts';
import { readPrefs } from '../prefs/repo.ts';
import { handed, personHanded, type Handed } from '../toolshed/handed.ts';
import type { PersonaFell } from './contract.ts';
import { estateLayer, liveDomains, type EstateLayer } from './layers.ts';
import { followedPersona, namedPersona, teamIds, type Followed } from './persona-follow.ts';
import type { StackPart } from './stack-text.ts';
import { estateFor, type Trial } from './watch/trials.ts';

/** The layers every conversation of theirs reads, wherever it works. */
export interface Who {
  readonly parts: readonly StackPart[];
  /** What the shed handed them, which their layers and their tools both come from. */
  readonly handed: Handed;
  /** Layers the shed hands them that say nothing here: an admin has written no text for them. */
  readonly missing: readonly string[];
  /** What Sprout goes by under the persona, where it gives a name: the kernel says it (instructions.ts), and a laptop's own agent keeps its own. */
  readonly called?: string;
  /** The persona the conversation named and could not follow, and why. */
  readonly fell?: PersonaFell;
}

/** A person's facts as lines, label first; empty when they keep none. */
export const factsText = (facts: readonly Fact[]): string => facts.map((f) => `- ${f.label}: ${f.value}`).join('\n');

/** A part whose words keep no version here, by the first characters of their hash. */
export const hashed = async (layer: 'person' | 'role', name: string, words: string): Promise<StackPart[]> => {
  const text = words.trim();
  return text ? [{ layer, name, version: (await sha256(text)).slice(0, 12), text }] : [];
};

/** The organization's, the persona's, and the ones handed out: what anyone's stack begins with. */
async function begins(ctx: AppContext, orgId: string, estate: EstateLayer, { persona, fell }: Followed, has: Handed): Promise<Who> {
  const live = await liveDomains(ctx.db, orgId);
  const parts: StackPart[] = estate.told ? [{ layer: 'estate', name: 'estate', version: String(estate.version), text: estate.told }] : [];
  if (persona?.text.trim()) parts.push({ layer: 'persona', name: persona.name, version: String(persona.version), text: persona.text.trim() });
  const missing: string[] = [];
  for (const name of new Set(has.layers)) {
    const words = live.get(name);
    if (words?.text.trim()) parts.push({ layer: 'domain', name, version: String(words.version), text: words.text.trim() });
    else if (!has.byName) missing.push(name);
  }
  return { parts, handed: has, missing, ...(persona?.called ? { called: persona.called } : {}), ...(fell ? { fell } : {}) };
}

/** A person's own words, as every conversation of theirs ends with them: facts, cards, and standing text. */
export async function ownParts(ctx: AppContext, p: Principal, prefs: Prefs): Promise<StackPart[]> {
  return [...(await hashed('person', 'facts', factsText(prefs['person.facts']))), ...(await hashed('person', 'cards', await cardsTold(ctx, p, prefs))), ...(await hashed('person', 'standing', prefs['sprout.instructions']))];
}

/** What a person's conversations read, wherever they work. `persona` is the one the conversation names; `trials` are those a check answers under, in place of the person's own. */
export async function personWho(ctx: AppContext, p: Principal, o: { readonly persona?: string | null; readonly trials?: readonly Trial[] } = {}): Promise<Who> {
  const [estate, has, teams, prefs] = await Promise.all([estateFor(ctx.db, p.orgId, p.userId, o.trials), personHanded(ctx, p.orgId, p.userId), teamIds(ctx, p), readPrefs(ctx.db, p.userId)]);
  const who = await begins(ctx, p.orgId, estate, await followedPersona(ctx, p, teams, o.persona ?? null, has.persona), has);
  const own = await ownParts(ctx, p, prefs);
  return { ...who, parts: [...who.parts, ...own] };
}

/** What a builder reads wherever it works: its entry's and everything that entry sits under, and nobody's own words. Undefined for one the shed does not declare. */
export async function builderWho(ctx: AppContext, orgId: string, builder: string): Promise<Who | undefined> {
  const has = await handed(ctx, orgId, { builder });
  return has ? handedWho(ctx, orgId, has) : undefined;
}

/** What an agent handed these layers reads, with nobody's own words: a builder, a job, or a role of the shed. */
export async function handedWho(ctx: AppContext, orgId: string, has: Handed): Promise<Who> {
  return begins(ctx, orgId, await estateLayer(ctx.db, orgId), await namedPersona(ctx, orgId, has.persona), has);
}
