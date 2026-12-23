/**
 * What a host hands its agent for one message of the person's (ORC-0077
 * point 3): the words as Sprout reads them, in the order a person's own
 * words go to their agent. What the conversation was opened from goes
 * once, before the first words; how each card it left ended since
 * (GRF-2014); the person's words, with what they quoted bound to its
 * comment and what a door handed in after them; then, for a resumed turn,
 * what the turn cut short had done. On the shared host the day where the
 * person is and the page they are on head the words, as Sprout's words
 * have always been; a person's own machine tells its agent the time
 * itself. The files the person sent go beside the words, by their path at
 * the hub, and what the turn may take goes with them.
 */
import type { HostFile, TurnLimits } from '@vantage/host/contract';
import type { AppContext } from '../context.ts';
import { maybe, type Db } from '../db/db.ts';
import { withPoints, type GoPoints } from '../go/acts.ts';
import { hubPolicy } from '../hub-settings.ts';
import { readPrefs } from '../prefs/repo.ts';
import { allowance, left } from '../revise/limits.ts';
import { aboutText, openedFrom, untoldAbout } from './about.ts';
import { untoldActs } from './act-store.ts';
import type { PageRef, SproutAttachment } from './contract.ts';
import { titleFrom, withPlace, zoneOf } from './instructions.ts';
import { expandQuotesForModel, quotesToPlainText } from './quotes.ts';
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
}

/** The columns of a queued message a host is handed. */
export const HANDED = 'q.id, q.text, q.points, q.page, q.zone, q.attachments, q.resumes';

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
}

/** The words for a message. `shared` is a conversation on the shared host, which runs Sprout: its words read as Sprout's own always have. */
export async function wordsFor(ctx: Pick<AppContext, 'config'>, tx: Db, at: HandedIn, m: Handed, shared: boolean): Promise<string> {
  const [about, told] = [await untoldAbout(tx, at.id), await untoldActs(tx, at.id)];
  const words = withPoints(shared ? expandQuotesForModel(m.text) : quotesToPlainText(m.text), m.points);
  const said = m.resumes ? resumeText(words, false, await turnSoFar(tx, at.id, m.resumes)) : words;
  const text = [about ? aboutText(about) : '', told ?? '', said].filter((x) => x).join('\n\n');
  // A job's brief is its first words: no person looks at a page for it.
  if (!shared || at.job_run !== null) return text;
  const zone = zoneOf((await readPrefs(tx, at.user_id))['time.zone'], ctx.config.TIME_ZONE, m.zone);
  return withPlace(text, new Date(), zone, m.page);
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
export async function limitsFor(ctx: Pick<AppContext, 'config'>, tx: Db, at: HandedIn, shared: boolean): Promise<TurnLimits | undefined> {
  if (!shared || at.job_run !== null) return undefined;
  const caps = await hubPolicy({ db: tx, config: ctx.config }, at.org_id);
  const room = left(await allowance(tx, ctx.config, at.org_id, at.user_id));
  return { usd: Math.max(0, Math.min(caps.SPROUT_TURN_USD, room)), steps: caps.SPROUT_TURN_STEPS };
}

/** A message as its host is handed it: its words, the files it carries, and what its turn may take. The command fits each to what its host can do. */
export async function handed(ctx: Pick<AppContext, 'config'>, tx: Db, at: HandedIn, m: Handed, shared: boolean): Promise<{ words: string; files?: HostFile[]; limits?: TurnLimits }> {
  const words = await wordsFor(ctx, tx, at, m, shared);
  // A file's path is the shared host's to fetch.
  const files = shared ? filesOf(at.id, m) : [];
  const limits = await limitsFor(ctx, tx, at, shared);
  return { words, ...(files.length ? { files } : {}), ...(limits ? { limits } : {}) };
}

/** The message a turn answers, as its host is handed it. */
export async function handedOf(tx: Db, conversationId: string, turn: string): Promise<Handed | undefined> {
  return maybe<Handed>(tx, `select ${HANDED} from sprout_queue q where q.conversation_id = $1 and q.turn = $2 and q.state = 'taken'`, [conversationId, turn]);
}
