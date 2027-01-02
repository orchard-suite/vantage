/**
 * The door every word an agent writes for a person goes through (VAN-0014
 * point 5). The cold reader reads it first. Words that stop the reader go
 * back to the agent once, with what the reader took them to mean. When
 * they come back and still stop the reader, the hub says them again in
 * plain words, keeps the write, and keeps the first words beside it. Work
 * never stops over wording: a judge that is off, down, or slow holds
 * nothing, and words no rewrite helps go through as they came. A person's
 * words, and words copied from another system, are never read.
 */
import type { AppContext } from '../context.ts';
import { isAgent, type Principal } from '../auth/principal.ts';
import { badRequest } from '../http.ts';
import { maybe } from '../db/db.ts';
import { keysIn } from '@vantage/model';
import { linksFor, titleKeys } from '../text/links.ts';
import { recordMiss, writerOf } from '../tracking/card-misses.ts';
import { HUB_NAMES, jsonAsk, knownNames, titleJudgeSetting, writerModel, writingModel, type JsonAsk } from './title-judge.ts';
import { judgeWords, rewordWords, stoppedText, type Piece, type Words, type WordsJudged } from './words-judge.ts';

/** How long a write waits on the judge before it goes ahead unread. */
const JUDGE_WAIT_MS = 25_000;
/** How long it waits on the hub to say failed words again. */
const REWORD_WAIT_MS = 50_000;
/** Rounds the writer gets at the door: the agent's write waits on them. */
const ROUNDS = 2;
/** How long after words went back the next ones from the same side, at the same place, are the second try. */
const SECOND_TRY_MINUTES = 15;

/** One writing at the door: its words, and where they go, so a second try is known from a first. */
export interface AtDoor extends Words {
  /** The act that carries the words, such as `ask`, or `write` for an item's text. */
  readonly place: string;
  readonly itemId?: string | undefined;
  /** Refuses a rewrite the write itself would refuse, in words the writer can act on. */
  readonly fit?: ((next: ReadonlyMap<string, string>) => string | undefined) | undefined;
}

/** What the door did with words it read. */
export interface Plain {
  /** The plainer words, by place: only the pieces that changed. Empty when the words passed as they came. */
  readonly now: ReadonlyMap<string, string>;
  /** The words they took the place of, by place. */
  readonly was: Readonly<Record<string, string>>;
  /** Whether the reader passed what goes through. */
  readonly pass: boolean;
  /** What the write's answer adds for the agent, or nothing. */
  readonly said: string;
}

/** A model call that gives up waiting after this long. */
async function inTime<T>(ms: number, work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, no) => (timer = setTimeout(() => no(new Error(`no answer in ${ms} ms`)), ms)));
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

/** The hub's reader of words, or none when the organization has it off or the hub holds no credential. */
export interface Reader {
  readonly ask: JsonAsk;
  readonly judge: string;
  readonly writer: string;
  readonly known: readonly string[];
}

export async function wordsReader(ctx: AppContext, orgId: string): Promise<Reader | undefined> {
  const ask = (await titleJudgeSetting(ctx, orgId)).on ? jsonAsk(ctx) : undefined;
  return ask ? { ask, judge: writingModel(ctx), writer: writerModel(ctx), known: [...new Set([...HUB_NAMES, ...(await knownNames(ctx, orgId))])] } : undefined;
}

/** A writing as a person sees it: a key reads with its title beside it, as every page draws it. */
export async function asRead<W extends Words>(ctx: AppContext, p: Principal, w: W): Promise<W> {
  const links = await linksFor(ctx, p, keysIn(...w.pieces.map((x) => x.text)));
  return links.size ? { ...w, pieces: w.pieces.map((x) => ({ ...x, text: titleKeys(x.text, links) })) } : w;
}

/** Which side writes here: its run, else its agent, else the person it acts for. */
const sideAt = (p: Principal, place: string): string => `${p.run ?? p.agent?.id ?? p.userId}:${place}`;

/** Whether words from this side, for this place, went back a moment ago. */
async function wentBack(ctx: AppContext, p: Principal, w: AtDoor): Promise<boolean> {
  return !!(await maybe(ctx.db, `select 1 as x from card_misses where org_id = $1 and miss = 'cold-write' and card = $2 and item_id is not distinct from $3 and at > now() - make_interval(mins => ${SECOND_TRY_MINUTES}) limit 1`, [p.orgId, sideAt(p, w.place), w.itemId ?? null]));
}

const WAY = 'Say what happened or what you ask, then why it matters to them, in short sentences a person who saw none of the work can follow. What only the next worker needs goes where an agent reads it: `detail` on an ask, `reader: "agent"` on a note, the last section of an item (guide#writing-for-a-person)';

/** The refusal an agent reads the first time: what the reader took its words to mean, and what stopped them. */
export const wordsRefusal = (w: Words, j: WordsJudged): string => `a person back from a month away could not follow these words, so nobody was shown them yet${j.means ? `. They take them to say: "${j.means.replace(/[.\s]+$/, '')}"` : ''}. What stopped them: ${stoppedText(w.what, j.stopped)}. ${WAY}. Send the same action again with plainer words. If they still stop a reader, the hub says them plainly for you and your work goes on`;

/** Reads words an agent wrote for a person. Nothing when nobody read them: not an agent's, or no reader answered. Throws the first time words stop the reader. */
export async function plainAtDoor(ctx: AppContext, p: Principal, w: AtDoor): Promise<Plain | undefined> {
  const pieces = w.pieces.filter((x) => x.text.trim());
  if (!pieces.length || !isAgent(p) || p.mirror || p.module) return undefined;
  const reader = await wordsReader(ctx, p.orgId);
  if (!reader) return undefined;
  const started = Date.now();
  const seen = await asRead(ctx, p, { ...w, pieces });
  let j: WordsJudged;
  try {
    j = await inTime(JUDGE_WAIT_MS, judgeWords(reader.ask, reader.judge, reader.known, seen));
  } catch (err) {
    ctx.log.warn('words.judge.failed', { place: w.place, ms: Date.now() - started, error: (err as Error).message });
    return undefined;
  }
  ctx.log.info('words.judge', { place: w.place, what: w.what, ms: Date.now() - started, pass: j.pass, ...(j.pass ? {} : { stopped: j.stopped.map((s) => s.n) }) });
  if (j.pass) return { now: new Map(), was: {}, pass: true, said: '' };
  const second = await wentBack(ctx, p, w);
  await recordMiss(ctx.db, ctx.log, { orgId: p.orgId, miss: 'cold-write', writer: await writerOf(ctx.db, p.orgId, { agent: p.agent?.id ?? null, by: p.userId, run: p.run ?? null }), itemId: w.itemId, card: sideAt(p, w.place) });
  if (!second) throw badRequest(wordsRefusal(w, j));
  return reword(ctx, reader, seen, pieces, j, w.fit);
}

/** Says failed words again and answers what changed; the words as they came when nothing better was written in time. */
async function reword(ctx: AppContext, r: Reader, seen: AtDoor, given: readonly Piece[], j: WordsJudged, fit: AtDoor['fit']): Promise<Plain> {
  const started = Date.now();
  const next = await inTime(REWORD_WAIT_MS, rewordWords(r.ask, r, r.known, seen, j, ROUNDS, fit)).catch((err: unknown) => {
    ctx.log.warn('words.reword.failed', { place: seen.place, ms: Date.now() - started, error: (err as Error).message });
    return undefined;
  });
  ctx.log.info('words.reword', { place: seen.place, ms: Date.now() - started, taken: !!next });
  if (!next) return { now: new Map(), was: {}, pass: false, said: `. Your words went through as you wrote them, and they read hard: ${stoppedText(seen.what, j.stopped)}` };
  const now = new Map(given.flatMap((x) => (next.get(x.at) !== undefined && next.get(x.at) !== x.text ? [[x.at, next.get(x.at)!] as const] : [])));
  return { now, was: Object.fromEntries(given.filter((x) => now.has(x.at)).map((x) => [x.at, x.text])), pass: true, said: `. The hub said your words again in plainer ones, and kept yours beside them: ${[...now.values()].map((t) => `"${t.replace(/\s+/g, ' ')}"`).join(' ')}` };
}

/** One text an agent wrote for a person, as the hub keeps it: the text, the words it took the place of, and what the answer adds. */
export async function plainText(ctx: AppContext, p: Principal, place: string, piece: Omit<Piece, 'at'>, on?: string): Promise<{ readonly text: string; readonly was: Plain['was']; readonly said: string }> {
  const r = await plainAtDoor(ctx, p, { what: 'telling', place, ...(on ? { on } : {}), pieces: [{ at: 'text', ...piece }] });
  return { text: r?.now.get('text') ?? piece.text, was: r?.was ?? {}, said: r?.said ?? '' };
}

/** Keeps the first words of a write the hub reworded, by the write's own key. */
export async function keepFirst(ctx: AppContext, orgId: string, key: string, was: Readonly<Record<string, string>>): Promise<void> {
  if (Object.keys(was).length) await ctx.db.query('insert into words_first (org_id, key, was) values ($1, $2, $3) on conflict (org_id, key) do update set was = excluded.was, at = now()', [orgId, key, JSON.stringify(was)]);
}
