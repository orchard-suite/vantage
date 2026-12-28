/**
 * What a host hands its agent for one message of the person's (ORC-0077
 * point 3): the words as Sprout reads them, in the order a person's own
 * words go to their agent. What the conversation was opened from goes
 * once, before the first words, and what was said before goes ahead of
 * it to a session new to the conversation; how each card it left ended since
 * (GRF-2014); the person's words, with what they quoted bound to its
 * comment and what a door handed in after them; then, for a resumed turn,
 * what the turn cut short had done. The page the person is on heads the
 * words on every host, and the day where they are on the shared host; a
 * person's own machine tells its agent the time itself. A host that cannot
 * put a question to its person has its agent told to ask in words. The files the person sent go beside the words, by their path at
 * the hub, and what the turn may take goes with them.
 */
import type { HostFile, TurnLimits } from '@vantage/host/contract';
import type { AppContext } from '../context.ts';
import { maybe, type Db } from '../db/db.ts';
import { withPoints, type GoPoints } from '../go/acts.ts';
import type { NewsLine } from '../tracking/wake-words.ts';
import { hubPolicy } from '../hub-settings.ts';
import { readPrefs } from '../prefs/repo.ts';
import { allowance, left } from '../revise/limits.ts';
import { aboutText, openedFrom, untoldAbout } from './about.ts';
import { untoldActs } from './act-store.ts';
import { cannotAt } from './hosts.ts';
import type { Background, PageRef, SproutAttachment } from './contract.ts';
import { titleFrom, withPlace, zoneOf } from './instructions.ts';
import { expandQuotesForModel, quotesToPlainText } from './quotes.ts';
import { askOf } from './resume.ts';
import { resumeText, turnSoFar } from './takeover.ts';

/** A message as its host is handed it. */
export interface Handed {
  readonly id: string;
  readonly text: string;
  readonly points: GoPoints | null;
  readonly page: PageRef | null;
  readonly zone: string | null;
  readonly attachments: readonly SproutAttachment[] | null;
  /** The turn it goes on with, which its host cut short. */
  readonly resumes: string | null;
  /** What is new in a wake, as the chat draws it. */
  readonly news: readonly NewsLine[] | null;
  /** Its person sent it to the background, on this budget (ORC-0071 point 6). */
  readonly background: Background | null;
}

/** The columns of a queued message a host is handed. */
export const HANDED = 'q.id, q.text, q.points, q.page, q.zone, q.attachments, q.resumes, q.background, q.news';

/** Where a file of a conversation on the shared host is, under the hub's API, as its host fetches it. */
export const sharedFilePath = (conversationId: string, file: string): string => `/sprout/shared/${encodeURIComponent(conversationId)}/attachments/${encodeURIComponent(file)}`;

/**
 * What the conversation is called on its host, among the ones its person
 * started there themself (ORC-0077 point 5): one sent from a thing carries
 * that thing's name, as an item's key and title, and any other says it
 * came from Vantage.
 */
export async function hostName(db: Db, at: { readonly id: string; readonly title: string }, text: string): Promise<string> {
  const from = await openedFrom(db, at.id);
  if (from) return from.title.slice(0, 200);
  return `Vantage: ${at.title || titleFrom(quotesToPlainText(text)) || 'a conversation'}`.slice(0, 200);
}

/** The conversation a message is handed in. */
export interface HandedIn {
  readonly id: string;
  readonly org_id: string;
  readonly user_id: string;
  readonly host: string;
  readonly job_run: string | null;
  /** How it works its item, when it does: from Start, `start`. */
  readonly works?: string | null;
}

/** The words for a message. `shared` is a conversation on the shared host, which runs Sprout: its words read as Sprout's own always have. `past` is what was said before, for a session that knows none of it (hosted-recall.ts). */
export async function wordsFor(ctx: Pick<AppContext, 'config'>, tx: Db, at: HandedIn, m: Handed, shared: boolean, past?: string): Promise<string> {
  const [about, told] = [await untoldAbout(tx, at.id), await untoldActs(tx, at.id)];
  const read = (x: Pick<Handed, 'text' | 'points'>): string => withPoints(shared ? expandQuotesForModel(x.text) : quotesToPlainText(x.text), x.points);
  const from = m.resumes ? await askOf(tx, at.id, m.resumes) : undefined;
  // A person who pressed Resume wrote nothing: the message is the one that turn answers. One who told Sprout to keep going wrote their own, which goes after it.
  const own = from && m.text !== from.ask.text ? read(m) : undefined;
  const said = from ? resumeText(read(from.ask), await turnSoFar(tx, at.id, from.turns), own) : read(m);
  const text = [past ?? '', about ? aboutText(about) : '', told ?? '', said].filter((x) => x).join('\n\n');
  // A job's brief is its first words: no person looks at a page for it.
  if (at.job_run !== null) return text;
  const inWords = (await cannotAt(tx, at)).includes('answer');
  if (!shared) return withPlace(text, { page: m.page, acts: false, inWords, onItem: at.works === 'start' });
  const zone = zoneOf((await readPrefs(tx, at.user_id))['time.zone'], ctx.config.TIME_ZONE, m.zone);
  return withPlace(text, { day: { at: new Date(), zone }, page: m.page, inWords, onItem: at.works === 'start' });
}

/** The files a message carries, as its host fetches them from the hub. */
export function filesOf(conversationId: string, m: Handed): HostFile[] {
  return (m.attachments ?? []).map((a) => ({ name: a.name, type: a.mimeType, size: a.size, path: sharedFilePath(conversationId, a.id) }));
}

/**
 * What one turn on the shared host may take (ORC-0063 point 6): the hub's
 * caps on every turn, and never more than its person, or the organization,
 * has left. A job's turn is held to its install's budget by its host, and a
 * person's own machine spends their own sign-in, so neither names any.
 */
export async function limitsFor(ctx: Pick<AppContext, 'config'>, tx: Db, at: HandedIn, shared: boolean, card?: Background | null): Promise<TurnLimits | undefined> {
  if (!shared || at.job_run !== null) return undefined;
  const room = left(await allowance(tx, ctx.config, at.org_id, at.user_id));
  // A turn in the background takes its card's budget in place of every turn's own, which the hub held under its caps when it was sent.
  if (card) return { usd: Math.max(0, Math.min(card.usd, room)), steps: card.steps };
  const caps = await hubPolicy({ db: tx, config: ctx.config }, at.org_id);
  return { usd: Math.max(0, Math.min(caps.SPROUT_TURN_USD, room)), steps: caps.SPROUT_TURN_STEPS };
}

/** Whether the turn was one its person sent to the background: its sandbox goes when it ends. */
export async function awayTurn(tx: Db, conversationId: string, turn: string): Promise<boolean> {
  return (await maybe(tx, 'select 1 as away from sprout_queue where conversation_id = $1 and turn = $2 and background is not null', [conversationId, turn])) !== undefined;
}

/** A message as its host is handed it: its words, the files it carries, what its turn may take, whether it runs with its person away, and, for one that builds an item, that its conversation stays in view until the hub is through with it. The command fits each to what its host can do. */
export async function handed(ctx: Pick<AppContext, 'config'>, tx: Db, at: HandedIn, m: Handed, shared: boolean, past?: string): Promise<{ words: string; files?: HostFile[]; limits?: TurnLimits; away?: true; hold?: true }> {
  const words = await wordsFor(ctx, tx, at, m, shared, past);
  // A file's path is the shared host's to fetch.
  const files = shared ? filesOf(at.id, m) : [];
  const limits = await limitsFor(ctx, tx, at, shared, m.background);
  return { words, ...(files.length ? { files } : {}), ...(limits ? { limits } : {}), ...(m.background ? { away: true as const } : {}), ...(at.works === 'start' ? { hold: true as const } : {}) };
}

/** The message a turn answers, as its host is handed it. */
export async function handedOf(tx: Db, conversationId: string, turn: string): Promise<Handed | undefined> {
  return maybe<Handed>(tx, `select ${HANDED} from sprout_queue q where q.conversation_id = $1 and q.turn = $2 and q.state = 'taken'`, [conversationId, turn]);
}
