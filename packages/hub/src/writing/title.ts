/**
 * What in a title would stop a person new to the program (VAN-3150). These
 * are the faults a plain check is sure of: a key, code, a tag, an opening
 * that names the work in place of its result, and the hub's inside words.
 * Whether the rest means something to a newcomer takes judgment, which the
 * title judge gives at the door, and the title pass after. Only an
 * agent's title is held to them: one with a fault is reworded by the hub,
 * or refused with its fix when it cannot be.
 * A title a person types is never judged.
 */
import type { AppContext } from '../context.ts';
import { isAgent, type Principal } from '../auth/principal.ts';
import { badRequest } from '../http.ts';
import { insideWords } from './lint.ts';
import { writingSetting, type Writing } from './settings.ts';
import { WRITTEN_TITLE_MAX } from '@vantage/model/too-long';
import { judgeAtDoor, judgedRefusal, writerModel, type TitleShape } from './title-judge.ts';
import { mendRounds } from './title-mend.ts';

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
  'write it as guide#writing-a-title says: the first line of the body said short, in one plain sentence you would say out loud to a coworker, understood in one read';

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
  return faults.length ? `this title would stop a person new to the program: ${faults.map((f, i) => `${i + 1}) ${f}`).join('; ')}. Then ${TITLE_WAY} (VAN-3150)` : undefined;
}

/** What an agent's title would hear at the door for the faults a plain check is sure of, before anything is filed; nothing for a person's title, or for one with none. The title judge is not asked. */
export async function titleStops(ctx: AppContext, p: Principal, title: string, max = WRITTEN_TITLE_MAX): Promise<string> {
  if (!isAgent(p) || p.mirror || p.module) return '';
  return titleRefusal([...(title.length > max ? [`it is ${title.length} characters; a title is at most ${max}`] : []), ...titleFaults(await writingSetting(ctx.db, p.orgId), title)]) ?? '';
}

/** Titles as the door keeps them, and the line the answer adds for each one the hub reworded. */
export interface KeptTitles {
  readonly titles: (string | undefined)[];
  /** Whether the judge read each of them, as given or as reworded, and passed it. */
  readonly read: boolean;
  readonly said: string;
}

/** How much of the lines under a title the judge and the writer read. */
const OPENING_MAX = 500;
/** Rounds the writer gets at the door: the agent's write waits on them. */
const DOOR_ROUNDS = 2;

/**
 * An agent's new or changed titles as the hub keeps them (VAN-3150). A
 * title too long, with a fault, or one the title judge fails is reworded
 * by the hub's writer from the lines under it (`openings`, one for each
 * title, or one for all), and the answer says so. Only a title with a
 * fault that the writer cannot mend is refused, with its fix and the
 * writer's closest try. One that is only long, or that the judge alone
 * fails, is kept, and the answer says what to mend: a limit that refuses
 * makes an agent squeeze the sense out of a sentence. A person's title, and
 * words copied from another system, pass as they are.
 */
export async function keepTitles(ctx: AppContext, p: Principal, titles: readonly (string | undefined)[], shape: TitleShape, openings: string | readonly (string | undefined)[] = '', max = WRITTEN_TITLE_MAX): Promise<KeptTitles> {
  const out = [...titles];
  const given = titles.flatMap((t, i) => (t?.trim() ? [{ t: t.trim(), i }] : []));
  if (!given.length || !isAgent(p) || p.mirror || p.module) return { titles: out, said: '', read: false };
  const opening = (i: number): string => (typeof openings === 'string' ? openings : (openings[i] ?? '')).slice(0, OPENING_MAX);
  const w = await writingSetting(ctx.db, p.orgId);
  const long = given.map(({ t }) => (t.length > max ? [`it is ${t.length} characters; a title is at most ${max}`] : []));
  const sure = given.map(({ t }) => titleFaults(w, t));
  const faults = given.map((_, k) => [...long[k]!, ...sure[k]!]);
  const door = await judgeAtDoor(ctx, p.orgId, given.map((g) => ({ title: g.t, opening: opening(g.i) })), shape);
  const failed = given.flatMap((g, k) => {
    const j = door?.judged?.[k];
    return faults[k]!.length || (j && !j.pass) ? [{ k, g, j: j ?? { means: g.t, pass: false, unclear: [] }, why: faults[k]!.length ? titleRefusal(faults[k]!)! : `this title would stop a person new to the program: ${judgedRefusal(j!)}. Then ${TITLE_WAY} (VAN-3150)` }] : [];
  });
  if (!failed.length) return { titles: out, said: '', read: !!door?.judged };
  const mended = door
    ? await mendRounds(door.ask, { judge: door.model, writer: writerModel(ctx) }, door.known, w, failed.map((f) => ({ w: { title: f.g.t, shape, opening: opening(f.g.i) }, j: f.j, refused: faults[f.k]!.join('; ') || undefined })), DOOR_ROUNDS, (error) => ctx.log.warn('title.door.rejudge', { error })).catch((err: unknown) => {
        ctx.log.warn('title.door.rewrite', { error: (err as Error).message });
        return undefined;
      })
    : undefined;
  const said: string[] = [];
  let read = true;
  for (const [n, f] of failed.entries()) {
    const taken = mended?.taken.get(n);
    if (!taken) {
      const tried = mended?.refusals.get(n);
      if (sure[f.k]!.length) throw badRequest(`${given.length > 1 ? `"${f.g.t}": ` : ''}${f.why}${tried ? `. The hub's closest try: ${tried}` : ''}`);
      read = false;
      said.push(` Its title is kept as you wrote it, and reads hard: ${[...long[f.k]!, ...(door?.judged?.[f.k]?.pass === false ? [judgedRefusal(f.j)] : [])].join('; ')}. Send a plainer one: ${TITLE_WAY}.`);
      continue;
    }
    out[f.g.i] = taken;
    said.push(` Its title is "${taken}": the hub reworded "${f.g.t}" (${faults[f.k]!.length ? faults[f.k]!.join('; ') : judgedRefusal(f.j)}).`);
  }
  return { titles: out, said: said.join(''), read };
}
