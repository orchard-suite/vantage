/**
 * What in a title would stop a person new to the program (VAN-0023). These
 * are the faults a plain check is sure of: a key, code, a tag, an opening
 * that names the work in place of its result, and the hub's inside words.
 * Whether the rest means something to a newcomer takes judgment, which the
 * title judge gives at the door, and the daily cold reader after. Only an
 * agent's title is held to them: one with a fault is refused with its fix.
 * A title a person types is never judged.
 */
import type { AppContext } from '../context.ts';
import { isAgent, type Principal } from '../auth/principal.ts';
import { badRequest } from '../http.ts';
import { insideWords } from './lint.ts';
import { writingSetting, type Writing } from './settings.ts';
import { judgeAtDoor, type TitleShape } from './title-judge.ts';

/** A key such as SHOP-2001, with or without its title after it. */
const KEY = /\b([A-Z][A-Z0-9]{1,9}-\d+)\b/g;
/** Names shaped like keys that are not: an encoding, a hash, a standard. */
const NOT_KEYS = /^(?:UTF|SHA|ISO|AES|TLS|SSL|MD|ES|RFC|COVID|PM|AM)-/;
const CODE = [/`/, /https?:\/\//i, /\b[\w-]+\.(?:tsx?|jsx?|json|ya?ml|md|sql|py|go|sh|tf|cs|toml|lock)\b/i, /(?:^|\s)(?:~|\.{1,2})?\/[\w.-]+\//, /\b[a-z][a-z0-9]*_[a-z0-9_]+\b/, /\w\(\)/];
const TAG = /^\s*(?:\[[^\]]*\]|(?:feat|fix|chore|docs|refactor|test|perf|build|ci|style)(?:\([^)]*\))?!?:)/i;
/** Openings that name the work, never what is true once it is done. */
const WORK = /^\s*(investigate|look(?:ing)? into|explore|research|spike|refactor|rework|clean ?up|tidy(?: up)?|misc|various|wip|todo|tbd|follow[- ]up(?: on)?|work on|figure out|think about)\b/i;

/** The keys a text names, past those shaped like keys that are not. */
export function keysIn(text: string): string[] {
  return [...new Set([...text.matchAll(KEY)].map((m) => m[1]!).filter((k) => !NOT_KEYS.test(k)))];
}

/** The one line that says how a title is written, for a refusal and a warning. */
export const TITLE_WAY =
  'write it as guide#writing-a-title says: one plain sentence a person new to the program understands at once; a change says what is true when it is done and for whom, a fault says what goes wrong and when, a record says what was decided';

/** Each fault in a title, as one thing to fix, in order. */
export function titleFaults(w: Pick<Writing, 'plain'>, title: string): string[] {
  const out: string[] = [];
  const keys = keysIn(title);
  if (keys.length) out.push(`it names ${keys.join(', ')} by key; say what that work is in words, and link it in the body`);
  if (CODE.some((r) => r.test(title))) out.push('it holds code, a path, or an address; say what a person sees, and put the exact name in the body');
  if (TAG.test(title)) out.push('it opens with a tag; a title is a sentence, and the item\'s type and labels carry the tag');
  const work = WORK.exec(title);
  if (work) out.push(`it opens with "${work[1]}", the work and not its result; say what is true when it is done, or what we will know`);
  out.push(...insideWords(w, title));
  return out;
}

/** The refusal for a title with faults, or nothing. */
export function titleRefusal(faults: readonly string[]): string | undefined {
  return faults.length ? `this title would stop a person new to the program: ${faults.map((f, i) => `${i + 1}) ${f}`).join('; ')}. Then ${TITLE_WAY} (VAN-0023)` : undefined;
}

/**
 * Refuses an agent's new or changed titles that hold a fault, with the fix,
 * and then those the title judge reads as unclear, by what they are, with
 * what it took them to mean. A person's title, and words copied from
 * another system, pass.
 */
export async function refuseHardTitles(ctx: AppContext, p: Principal, titles: readonly (string | undefined)[], shape: TitleShape): Promise<void> {
  const given = titles.filter((t): t is string => !!t?.trim());
  if (!given.length || !isAgent(p) || p.mirror || p.module) return;
  const w = await writingSetting(ctx.db, p.orgId);
  for (const t of given) {
    const refusal = titleRefusal(titleFaults(w, t));
    if (refusal) throw badRequest(given.length > 1 ? `"${t}": ${refusal}` : refusal);
  }
  const judged = await judgeAtDoor(ctx, p.orgId, given, shape);
  if (judged) throw badRequest(`this title would stop a person new to the program: ${judged}. Then ${TITLE_WAY} (VAN-0023)`);
}
