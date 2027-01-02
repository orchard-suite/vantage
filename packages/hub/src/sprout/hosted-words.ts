/**
 * What a host hands its agent for one message of the person's (ORC-0077
 * point 3): the words as Sprout reads them, in the order a person's own
 * words go to their agent. What the conversation was opened from goes
 * once, before the first words, and what was said before goes ahead of
 * it to a session new to the conversation, as does the work its last
 * session took with it (hosted-cut.ts); how each card it left ended
 * since (GRF-2014); how the work agents do for them stands (runs-
 * told.ts); what shipped since, which the chat only showed (shipped.ts);
 * in the daily chief's chat, their old open work on the same
 * thing (old-items.ts); the person's words, with what they quoted bound
 * to its comment, each chat they linked as an address the agent can read,
 * and what a door handed in after them; then, for a
 * resumed turn, what the turn cut short had done. The page the person
 * is on heads the words on every host, and the day where they are on
 * the shared host; a person's own machine tells its agent the time
 * itself. A host that cannot put a question to its person has its agent
 * told to ask in words. The files the person sent go beside the words,
 * by their path at the hub, and what the turn may take and runs on goes
 * with them.
 */
import type { HostFile, TurnLimits, TurnRuns } from '@vantage/host/contract';
import type { AppContext } from '../context.ts';
import { maybe, type Db } from '../db/db.ts';
import { withPoints, type GoPoints } from '../go/acts.ts';
import type { NewsLine } from '../tracking/wake-words.ts';
import { catalogFrames } from '../catalog/setting.ts';
import { hubPolicy } from '../hub-settings.ts';
import { readPrefs } from '../prefs/repo.ts';
import { aboutText, untoldAbout } from './about.ts';
import { untoldActs } from './act-store.ts';
import { untoldForms } from './form-told.ts';
import { untoldOffers } from './offer-told.ts';
import { oldItemsTold } from './old-items.ts';
import { runsTold } from './runs-told.ts';
import { spaceText, untoldSpace } from './space.ts';
import { movedInto } from './hosted-where.ts';
import { cannotAt } from './hosts.ts';
import { pickModel } from './model-pick.ts';
import { CUT_OPENING, cutWords } from './hosted-cut.ts';
import { COMPACT, type Effort, type PageRef, type SproutAttachment } from './contract.ts';
import { withPlace, zoneOf } from './instructions.ts';
import { expandQuotesForModel, quotesToPlainText } from './quotes.ts';
import { linkedChats } from './chat-text.ts';
import { purseOf } from './purse.ts';
import { shippedTold } from './shipped.ts';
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
}

/** The columns of a queued message a host is handed. */
export const HANDED = 'q.id, q.text, q.points, q.page, q.zone, q.attachments, q.resumes, q.news';

/** Where a file of a conversation on the shared host is, under the hub's API, as its host fetches it. */
export const sharedFilePath = (conversationId: string, file: string): string => `/sprout/shared/${encodeURIComponent(conversationId)}/attachments/${encodeURIComponent(file)}`;

/** The conversation a message is handed in. */
export interface HandedIn {
  readonly id: string;
  readonly org_id: string;
  readonly user_id: string;
  readonly host: string;
  readonly job_run: string | null;
  /** How it works its item, when it does: from Start, `start`. */
  readonly works?: string | null;
  /** Where its session on its host stands; `opening` for a message that goes right behind the open. */
  readonly state?: string;
}

/** The time zone the person's day is told in. */
const zoneAt = async (ctx: AppContext, tx: Db, at: HandedIn, m: Handed): Promise<string> => zoneOf((await readPrefs(tx, at.user_id))['time.zone'], ctx.config.TIME_ZONE, m.zone);

/** The words for a message. `shared` is a conversation on the shared host, which runs Sprout: its words read as Sprout's own always have. `past` is what was said before, for a session that knows none of it (hosted-recall.ts), and `fresh` that its session is new. */
export async function wordsFor(ctx: AppContext, tx: Db, at: HandedIn, m: Handed, shared: boolean, past?: string, fresh = false): Promise<string> {
  // The agent's own command to sum the session up: it is one only with nothing beside it, and what the agent has yet to hear waits for the next message.
  if (m.text === COMPACT) return COMPACT;
  const [about, space, told, offers, forms] = [await untoldAbout(tx, at.id), await untoldSpace(tx, at.id), await untoldActs(tx, at.id), await untoldOffers(tx, at.id), await untoldForms(tx, at.id)];
  const read = async (x: Pick<Handed, 'text' | 'points'>): Promise<string> => {
    const linked = await linkedChats(tx, at, x.text);
    return withPoints([shared ? expandQuotesForModel(linked.text) : quotesToPlainText(linked.text), linked.note ?? ''].filter(Boolean).join('\n\n'), x.points);
  };
  const from = m.resumes ? await askOf(tx, at.id, m.resumes) : undefined;
  // A person who pressed Resume wrote nothing: the message is the one that turn answers. One who told Sprout to keep going wrote their own, which goes after it.
  const own = from && m.text !== from.ask.text ? await read(m) : undefined;
  const said = from ? resumeText(await read(from.ask), await turnSoFar(tx, at.id, from.turns), own) : await read(m);
  // A run that builds an item has its own work to tell of, and a job has no person who asks.
  const runs = at.job_run === null && at.works !== 'start' ? await runsTold(ctx, tx, at, m.id, await zoneAt(ctx, tx, at, m)) : undefined;
  const shipped = at.job_run === null && at.works !== 'start' ? await shippedTold(tx, at, m.id) : undefined;
  // Old work of theirs on the same thing goes with a message to their daily chief alone.
  const old = at.job_run === null && at.works !== 'start' ? await oldItemsTold(ctx, tx, at, m.id, await zoneAt(ctx, tx, at, m)) : undefined;
  // Work its last session took with it is told first, once.
  const cut = m.text.startsWith(CUT_OPENING) ? undefined : await cutWords(tx, at.id);
  // A space its person moved it into brings its instructions with the word of the move. A session that opens now is opened with them, once the host reads its stack back, after these words are written. A machine of theirs hears them as its work goes there, under its own session.
  const layer = space?.space && shared && at.state !== 'opening' ? await movedInto(ctx, tx, at, space.space.slug) : undefined;
  const text = [past ?? '', cut ?? '', about ? aboutText(about) : '', space ? spaceText(space.space) : '', layer ?? '', told ?? '', offers ?? '', forms ?? '', runs ?? '', shipped ?? '', old ?? '', said].filter((x) => x).join('\n\n');
  // A job's brief is its first words: no person looks at a page for it.
  if (at.job_run !== null) return text;
  const inWords = (await cannotAt(tx, at)).includes('answer');
  if (!shared) return withPlace(text, { page: m.page, acts: 'door', inWords, onItem: at.works === 'start', unheard: fresh && at.works !== 'start', forms: catalogFrames(ctx.config).length > 0 });
  return withPlace(text, { day: { at: new Date(), zone: await zoneAt(ctx, tx, at, m) }, page: m.page, inWords, onItem: at.works === 'start' });
}

/** The files a message carries, as its host fetches them from the hub. */
export function filesOf(conversationId: string, m: Handed): HostFile[] {
  return (m.attachments ?? []).map((a) => ({ name: a.name, type: a.mimeType, size: a.size, path: sharedFilePath(conversationId, a.id) }));
}

/** More steps than a turn takes: a person's own machine is held to money alone. */
const ANY_STEPS = 1_000_000;

/**
 * What one turn may take (ORC-0063 point 6): the hub's
 * caps on every turn, and never more than what pays for it has left
 * (purse.ts). An answer that nears them and still gets somewhere moves to a
 * big job's caps by itself (`more`), within the same money left. A builder
 * has one cap of its own from the start (VAN-5106): a long stretch is its
 * usual work, so nothing grows. A person's own machine holds a turn to the money left
 * alone: a limit follows the person and the space, and the hub's caps guard
 * the shared host. A job's turn is held to its install's budget by its host.
 */
export async function limitsFor(ctx: Pick<AppContext, 'config'>, tx: Db, at: HandedIn, shared: boolean): Promise<TurnLimits | undefined> {
  if (at.job_run !== null) return undefined;
  const room = (await purseOf(ctx, tx, at)).usd;
  if (!shared) return Number.isFinite(room) ? { usd: room, steps: ANY_STEPS } : undefined;
  const caps = await hubPolicy({ db: tx, config: ctx.config }, at.org_id);
  if (at.works === 'start') return { usd: Math.min(caps.SPROUT_BUILDER_USD, room), steps: Math.max(caps.SPROUT_BIG_JOB_STEPS, caps.SPROUT_TURN_STEPS) };
  const first = { usd: Math.min(caps.SPROUT_TURN_USD, room), steps: caps.SPROUT_TURN_STEPS };
  const more = { usd: Math.min(Math.max(caps.SPROUT_BIG_JOB_USD, caps.SPROUT_TURN_USD), room), steps: Math.max(caps.SPROUT_BIG_JOB_STEPS, caps.SPROUT_TURN_STEPS) };
  return more.usd > first.usd || more.steps > first.steps ? { ...first, more } : first;
}

/** What a conversation picked to run on, and the agent template it runs on. */
export interface Picked extends Pick<HandedIn, 'org_id' | 'user_id' | 'job_run'> {
  readonly model: string;
  readonly effort: Effort | null;
  readonly template: string | null;
}

/** What a conversation's next turn runs on, by the hub's own order (model-pick.ts), as it stands now: so a pick, an admin's lock, or a new default holds from the next message. None for a job, whose install says. On the shared host its template's own model comes before the hub's; a machine runs no template of the hub's. */
export async function runsNow(tx: Db, at: Picked, shared: boolean): Promise<TurnRuns | undefined> {
  if (at.job_run !== null) return undefined;
  const { model, effort } = await pickModel({ db: tx }, { orgId: at.org_id, userId: at.user_id }, { pick: at.model, effort: at.effort, template: (shared && at.template) || undefined });
  return { model, ...(effort ? { effort } : {}) };
}

/** A message as its host is handed it: its words, the files it carries, what its turn may take and runs on, and, for one that builds an item, that its conversation stays in view until the hub is through with it. The command fits each to what its host can do. */
export async function handed(ctx: AppContext, tx: Db, at: HandedIn & Picked, m: Handed, shared: boolean, past?: string, fresh = false): Promise<{ words: string; files?: HostFile[]; limits?: TurnLimits; runs?: TurnRuns; hold?: true }> {
  const words = await wordsFor(ctx, tx, at, m, shared, past, fresh);
  // A file's path is the shared host's to fetch.
  const files = shared ? filesOf(at.id, m) : [];
  const limits = await limitsFor(ctx, tx, at, shared);
  const runs = await runsNow(tx, at, shared);
  return { words, ...(files.length ? { files } : {}), ...(limits ? { limits } : {}), ...(runs ? { runs } : {}), ...(at.works === 'start' ? { hold: true as const } : {}) };
}

/** The message a turn answers, as its host is handed it. */
export async function handedOf(tx: Db, conversationId: string, turn: string): Promise<Handed | undefined> {
  return maybe<Handed>(tx, `select ${HANDED} from sprout_queue q where q.conversation_id = $1 and q.turn = $2 and q.state = 'taken'`, [conversationId, turn]);
}
