/**
 * Work a person asks for in a chat, handed to an agent of its own
 * (ORC-0069 points 3, 4, 5, and 10). Asked a question, Sprout shows one
 * card; the hub keeps its lines and files nothing. Its person changes any
 * line and presses Start, and that one act writes the item, gives its runs
 * their budget, and starts it on the template the card names. Told to do
 * the work, Sprout does the same at once, because the order is the yes.
 * What would hold a start is said on the card before the press, and a
 * start past a full limit waits its turn as any other start does.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { randomId } from '../crypto.ts';
import { whenText } from '../day.ts';
import { maybe } from '../db/db.ts';
import { badRequest, conflict, HttpError } from '../http.ts';
import { hubPolicy } from '../hub-settings.ts';
import { usd } from '../revise/prices.ts';
import { usableTemplates } from '../templates/usable.ts';
import { itemIdOf } from '../tracking/access.ts';
import { reached } from '../tracking/budget.ts';
import { withRequired } from '../tracking/labels.ts';
import { kindsFor } from '../tracking/read.ts';
import { startAskOf } from '../tracking/start-ask.ts';
import { startItem } from '../tracking/start.ts';
import { put } from '../tracking/write.ts';
import { keepTitles } from '../writing/title.ts';
import { itemUrl } from '../web/work-views.ts';
import { openOnHost } from './hosts.ts';
import { startOnItem } from './item-start.ts';
import { OFFER_BRIEF_MAX, OFFER_USD_MAX, type OfferCard, type OfferEnd, type OfferFacts, type OfferPlace, type OfferPress, type OfferWork } from './offer-shape.ts';
import { placesOf } from './offer-place.ts';
import { purseOf, type Purse } from './purse.ts';
import { setRunBudget } from './run-budget.ts';
import { sproutSettings } from './settings.ts';
import { append } from './store.ts';

/** The most cards one conversation holds at once. */
const OFFERS_MAX = 5;
/** A press that took a card and never settled it is given up after this long: the copy of the hub that took it stopped. */
const STUCK_SECONDS = 120;

/** A maker of work: a template by its name, and by what it makes. */
export type Maker = OfferFacts['makers'][number];

/** The templates the person may hand work to: every one they may use but the one chats run on, which is Sprout itself. */
export async function makersFor(ctx: AppContext, p: Principal): Promise<Maker[]> {
  const [all, { hostTemplate }] = await Promise.all([usableTemplates(ctx, p), sproutSettings(ctx.db, p.orgId)]);
  return all.filter((t) => t.name !== hostTemplate).map((t) => ({ name: t.name, title: t.title }));
}

/** What pays for a run of the person's: what agents may spend, never their allowance for chats. */
const pays = (ctx: AppContext, p: Principal): Promise<Purse> => purseOf(ctx, ctx.db, { org_id: p.orgId, user_id: p.userId, works: 'start' });

/** Why no run of the person's starts now, wherever its work is kept: the model is off for them, or a limit on what agents spend is reached. */
async function spendHolds(ctx: AppContext, p: Principal, purse: Purse): Promise<string | undefined> {
  if (purse.refusal?.status === 403) return 'An admin turned Sprout off for you. It starts when they turn it on again.';
  if (purse.refusal) return `The limit on what agents spend is reached. It starts when that resets${purse.resetsAt ? `, ${whenText(purse.resetsAt)}` : ''}.`;
  const hit = await reached(ctx.db, p.orgId, { personId: p.userId });
  return hit ? 'The limit on what agents spend is reached. It starts when that lifts.' : undefined;
}

/** What a card says beside its work, read now. */
export async function offerFacts(ctx: AppContext, p: Principal, conversationId: string): Promise<OfferFacts> {
  const purse = await pays(ctx, p);
  const [makers, places, at, holds, caps] = await Promise.all([makersFor(ctx, p), placesOf(ctx, p, conversationId), openOnHost(ctx.db, p.orgId, p.userId), spendHolds(ctx, p, purse), hubPolicy(ctx, p.orgId)]);
  const of = ctx.config.SPROUT_HOSTED_PER_PERSON;
  const most = Math.max(caps.SPROUT_BIG_JOB_USD, caps.SPROUT_TURN_USD);
  const waits =
    holds ??
    (at >= of
      ? `You have ${at} of ${of} chats and runs open, which is all you may have at once. It starts when one of them rests.`
      : purse.usd < most
        ? `Agents have ${usd(purse.usd)} left to spend for now. If it needs more, it waits until that resets${purse.resetsAt ? `, ${whenText(purse.resetsAt)}` : ''}.`
        : undefined);
  return { makers, usd: most, runs: { at, of }, places, place: places[0]?.id ?? '', ...(waits ? { waits } : {}) };
}

/** The work of a card, checked: Sprout's words and its person's go through the same check. */
function workOf(makers: readonly Maker[], w: { readonly title: string; readonly done: readonly string[]; readonly brief?: string | undefined; readonly template: string }): OfferWork {
  const { title, done } = startAskOf({ title: w.title, done: w.done });
  if (!makers.some((m) => m.name === w.template)) throw badRequest(`${w.template} is not one this person may hand work to; they may hand it to ${makers.map((m) => `${m.name} (${m.title})`).join(', ') || 'none'}`);
  const brief = w.brief?.trim();
  if (brief && brief.length > OFFER_BRIEF_MAX) throw badRequest(`what the agent needs to know is at most ${OFFER_BRIEF_MAX} characters`);
  return { title, done, template: w.template, ...(brief ? { brief } : {}) };
}

/** The body of the item a card files. */
const bodyOf = (w: OfferWork): string => `Asked for in a chat with Sprout.\n${w.brief ? `\n${w.brief}\n` : ''}\n## Done when\n\n${w.done.map((d) => `- ${d}`).join('\n')}\n`;

export interface OfferInput {
  readonly title: string;
  readonly done: readonly string[];
  readonly brief?: string | undefined;
  readonly template: string;
  /** Its person told Sprout to do the work, so it starts with no card to press. */
  readonly ordered?: boolean | undefined;
  /** A card of this chat that this one takes the place of. */
  readonly replaces?: string | undefined;
}

export interface Raised {
  readonly offer: string;
  readonly card: OfferCard;
  /** How it ended, for work its person ordered. */
  readonly end?: OfferEnd;
}

/** Shows the card in the person's chat, or, on their order, starts the work and shows that it did. */
export async function raiseOffer(ctx: AppContext, p: Principal, conversationId: string, input: OfferInput): Promise<Raised> {
  const facts = await offerFacts(ctx, p, conversationId);
  const asked = workOf(facts.makers, input);
  // Sprout's title is one a newcomer reads, as any agent's is: it hears of a fault here, before the person sees a card.
  const work = { ...asked, title: (await keepTitles(ctx, p, [asked.title], 'change', bodyOf(asked))).titles[0] ?? asked.title };
  const now = await maybe<{ turn: string | null; hub: boolean | null }>(
    ctx.db,
    `select (select h.turn from sprout_hosted h where h.conversation_id = $1) as turn,
            (select (body->>'hub')::boolean from sprout_events where conversation_id = $1 and body->>'kind' = 'sent' order by seq desc limit 1) as hub`,
    [conversationId],
  );
  // An order is a person's own words: a turn the hub woke answers nobody's.
  if (input.ordered && now?.hub) throw conflict('the hub woke this turn, so no person ordered the work in it; show the card in its place, with ordered left out');
  if (input.replaces) await settle(ctx, conversationId, p, input.replaces, { outcome: 'dropped', title: work.title, text: 'Changed. The new card is below.' }, true);
  const [open] = await ctx.db.query<{ n: number }>("select count(*)::int as n from sprout_offers where conversation_id = $1 and state = 'waiting'", [conversationId]);
  if (open!.n >= OFFERS_MAX) throw conflict(`${OFFERS_MAX} cards already wait on the person in this chat; ask them to press Start or Not now on one first, or send replaces with the id of the one this takes the place of`);
  const id = `off_${randomId()}`;
  const card: OfferCard = { work, facts };
  await ctx.db.query('insert into sprout_offers (id, conversation_id, org_id, user_id, work, told) values ($1, $2, $3, $4, $5::jsonb, $6)', [id, conversationId, p.orgId, p.userId, JSON.stringify(work), input.ordered === true]);
  await append(ctx.db, conversationId, [{ kind: 'offer', offer: id, turn: now?.turn ?? '', card }]);
  ctx.log.info('sprout.offer.raised', { conversationId, userId: p.userId, offer: id, template: work.template, ordered: input.ordered === true });
  if (!input.ordered) return { offer: id, card };
  try {
    return { offer: id, card, end: await pressOffer(ctx, p, conversationId, id, { ...work, usd: facts.usd, place: facts.place }) };
  } catch (err) {
    // The person never pressed this card, so none is left for them: Sprout hears why, and its next try shows its own.
    await settle(ctx, conversationId, p, id, { outcome: 'dropped', title: work.title, text: 'This one did not start, and nothing was written.' }, true);
    throw err;
  }
}

/** Takes a waiting card for one press, or answers why it takes none. */
async function take(ctx: AppContext, p: Principal, conversationId: string, offer: string): Promise<void> {
  const key = [offer, conversationId, p.orgId, p.userId];
  const mine = 'id = $1 and conversation_id = $2 and org_id = $3 and user_id = $4';
  // One a stopped copy of the hub took is taken again: each write of a start is keyed by the card, so it files once.
  const row = await maybe(ctx.db, `update sprout_offers set state = 'starting', taken_at = now() where ${mine} and (state = 'waiting' or (state = 'starting' and taken_at < now() - make_interval(secs => ${STUCK_SECONDS}))) returning id`, key);
  if (!row) throw conflict('this card was answered already');
}

/** The person's Start: writes the item from the card's lines as they left them, gives its runs their budget, and starts it. */
export async function pressOffer(ctx: AppContext, p: Principal, conversationId: string, offer: string, press: OfferPress): Promise<OfferEnd> {
  const facts = await offerFacts(ctx, p, conversationId);
  const work = workOf(facts.makers, press);
  if (!(press.usd > 0 && press.usd <= OFFER_USD_MAX)) throw badRequest(`what it may spend is more than $0 and at most $${OFFER_USD_MAX}`);
  const place = facts.places.find((x) => x.id === press.place);
  if (!place) throw badRequest(facts.places.length ? 'that is not a list you may add work to; pick another' : 'you have no list to keep this work in; ask an admin for a space of your own');
  const list = (await kindsFor(ctx, p)).find((k) => k.address === place.id)!;
  await take(ctx, p, conversationId, offer);
  let key: string;
  try {
    key = (await put(ctx, p, { kind: list.address, title: work.title, body: bodyOf(work), owner: 'me', labels: withRequired(list.definition, {}) }, `${offer}:file`)).key;
    const itemId = (await itemIdOf(ctx, p.orgId, key))!;
    await setRunBudget(ctx.db, p.orgId, itemId, Math.round(press.usd * 100) / 100);
    await ctx.db.query('update sprout_offers set item_id = $2, work = $3::jsonb where id = $1', [offer, itemId, JSON.stringify(work)]);
  } catch (err) {
    // Nothing started, so the card waits again as it was.
    await ctx.db.query("update sprout_offers set state = 'waiting', taken_at = null where id = $1", [offer]);
    throw err;
  }
  const href = itemUrl(list.address.split('/')[0]!, key);
  const end: OfferEnd = { ...(await begin(ctx, p, key, work.template, offer, place, facts)), title: work.title, href };
  await settle(ctx, conversationId, p, offer, end);
  ctx.log.info('sprout.offer.pressed', { conversationId, userId: p.userId, offer, item: key, template: work.template, outcome: end.outcome });
  return end;
}

/** Starts the item: at once where nothing holds it, else in its place in line, where the hub starts it once what holds it lets go. */
async function begin(ctx: AppContext, p: Principal, key: string, template: string, offer: string, place: OfferPlace, facts: OfferFacts): Promise<Pick<OfferEnd, 'outcome' | 'text'>> {
  const holds = place.waits ?? (await spendHolds(ctx, p, await pays(ctx, p)));
  try {
    if (holds) {
      await startItem(ctx, p, key, true, `${offer}:start`, undefined, template);
      return { outcome: 'waits', text: holds };
    }
    await startOnItem(ctx, p, key, { template });
    // Its conversation is open, and the shared host lets it in once the person has a place free.
    return facts.runs.at >= facts.runs.of ? { outcome: 'waits', text: facts.waits! } : { outcome: 'started', text: 'It is on its way.' };
  } catch (err) {
    if (!(err instanceof HttpError)) ctx.log.error('sprout.offer.start.failed', { item: key, error: err });
    return { outcome: 'stuck', text: `It is written down, but it could not start: ${err instanceof HttpError ? err.message.replace(/\.$/, '') : 'something went wrong here'}. Open it to start it.` };
  }
}

/** Not now: the card is put away, and nothing was written. */
export async function dropOffer(ctx: AppContext, p: Principal, conversationId: string, offer: string): Promise<OfferEnd> {
  await take(ctx, p, conversationId, offer);
  const row = await maybe<{ work: OfferWork }>(ctx.db, 'select work from sprout_offers where id = $1', [offer]);
  const end: OfferEnd = { outcome: 'dropped', title: row!.work.title, text: 'Not now. Nothing was started.' };
  await settle(ctx, conversationId, p, offer, end);
  return end;
}

/** Writes how a card ended and shows it. `waiting`: only one that still waits, and Sprout, which took it back, needs no telling. */
async function settle(ctx: AppContext, conversationId: string, p: Principal, offer: string, end: OfferEnd, waiting = false): Promise<void> {
  const rows = await ctx.db.query(
    `update sprout_offers set state = $4, result = $5, settled_at = now(), told = told or $6 where id = $1 and conversation_id = $2 and user_id = $3${waiting ? " and state = 'waiting'" : ''} returning id`,
    [offer, conversationId, p.userId, end.outcome === 'dropped' ? 'dropped' : 'started', end.text, waiting],
  );
  if (rows.length) await append(ctx.db, conversationId, [{ kind: 'offer.settled', offer, end }]);
}
