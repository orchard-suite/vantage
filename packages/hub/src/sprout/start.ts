/**
 * Every conversation starts here (ORC-0077 point 1): a chat, and a run on an
 * item, which is a conversation whose first message is its item. Where it
 * runs is decided once, in one place: on a machine its person named, else in
 * a sandbox on the shared host, on an agent template its person holds
 * (ORC-0077 point 13). Vantage runs no chat of its own: a person with no
 * place is told Sprout is off for them, and whom to ask.
 */
import type { Principal } from '../auth/principal.ts';
import type { AppContext } from '../context.ts';
import { badRequest, conflict, HttpError } from '../http.ts';
import { maybe, type Db } from '../db/db.ts';
import type { Usable } from '../templates/usable.ts';
import { openingOf, RUN_STARTED, STEP_OPENED } from './about.ts';
import { askedThing, chatOn, openingAsked } from './thing-chat.ts';
import { changePlace } from './list.ts';
import { onItem, onItems, stepChat } from './on-item.ts';
import { PLAN_REFRESHED } from './plan-refresh.ts';
import type { AboutRef, Effort, EventBody, PageRef } from './contract.ts';
import { sendOwed } from './answer-back.ts';
import { stateById } from '../tracking/store.ts';
import { advance } from './hosted.ts';
import { canAt, firstMachine, heldHost, SHARED_HOST, sharedHost } from './hosts.ts';
import { readPrefs } from '../prefs/repo.ts';
import { personPrincipal } from '../models/desk.ts';
import { heldTemplate } from '../templates/usable.ts';
import { pickModel } from './model-pick.ts';
import { purseOf } from './purse.ts';
import { carryOnWords } from './carry-on.ts';
import { cutOf, dropCut } from './resume.ts';
import type { ItemState } from '../tracking/state.ts';
import { openPersonas } from './persona-follow.ts';
import { picksFor, type StartPicks } from './abilities.ts';
import { hasSprout } from './rollout.ts';
import { effortOn } from './levels.ts';
import { sproutSettings } from './settings.ts';
import type { Kept } from './space.ts';
import { append, createConversation, enqueue, ownConversation, type ConversationRow, type Owner } from './store.ts';

/** What a person asks for when they start a conversation. */
export interface Opening {
  /** The model picked for it, if any: pickModel decides what it runs on. */
  readonly model?: string | undefined;
  /** The thing it is opened from: an item, a step of one, or a run. */
  readonly about?: AboutRef;
  /** A machine of the person's own, by the name they gave it, or the shared host. */
  readonly host?: string;
  /** The agent template it runs on, on the shared host: one its person holds, as the hub said to the caller. */
  readonly template?: Usable;
  /** The builder it is, which the caller held to one the item's space takes. */
  readonly builder?: string | undefined;
  readonly zone?: string;
  /** How hard its model thinks and the persona it follows, picked before its first message; none takes the model's own and the person's default. */
  readonly effort?: Effort | undefined;
  readonly persona?: string | undefined;
  /** The space its person starts it in, which the caller held to one they may open; only for a conversation on no thing. */
  readonly space?: Kept | undefined;
  /** What the person said as they had a plan read again. */
  readonly says?: string | undefined;
  /** The words it starts with, sent as it is made: a prompt its person read on a page and pressed. */
  readonly say?: { readonly text: string; readonly page?: PageRef | undefined } | undefined;
}

/**
 * The picks a new conversation keeps, of those its person made: only the
 * ones its place takes, as it named them (abilities.ts). A pick made before
 * the person knew where the chat runs is let go, never a reason to refuse
 * it. A persona not open to its person is refused before anything is made.
 */
export async function keptPicks(ctx: AppContext, p: Principal, o: Owner, host: string, picks: StartPicks): Promise<{ readonly model: string | undefined; readonly events: EventBody[] }> {
  const kept = picksFor(await canAt(ctx.db, o, host), picks);
  if (kept.persona && !(await openPersonas(ctx, p)).names.includes(kept.persona)) throw badRequest(`${kept.persona} is not a persona open to you`);
  const effort = kept.effort && effortOn((await sproutSettings(ctx.db, o.orgId)).levels, kept.effort);
  return { model: kept.model, events: [...(kept.persona ? [{ kind: 'persona' as const, persona: kept.persona }] : []), ...(effort ? [{ kind: 'effort' as const, effort }] : [])] };
}

/** A conversation just started, and where it came from, for the count of conversations opened. */
export interface Started {
  readonly row: ConversationRow;
  readonly from: 'host' | 'shared' | 'step' | 'item' | 'run' | 'thing' | 'start' | 'refresh' | 'prompt';
  /** Asked for again: the person's conversation already on the step or the thing, and nothing made. */
  readonly again?: true;
}

/** Where a conversation runs and on which template: a machine of its person's, or the shared host. */
export interface Place {
  readonly host: string;
  readonly template?: Usable;
}

/** Whom a person asks to turn Sprout on for them: the hub's admins, at most five. */
async function adminsOf(db: Db, orgId: string): Promise<string[]> {
  const rows = await db.query<{ who: string }>(
    "select coalesce(email, display_name) as who from users where org_id = $1 and system_role in ('admin', 'platform') and disabled_at is null and coalesce(email, display_name) is not null order by 1 limit 5",
    [orgId],
  );
  return rows.map((r) => r.who);
}

/** The answer for a person Sprout has no place for: why, in plain words, and whom to ask. */
async function sproutOff(db: Db, orgId: string, why: string): Promise<HttpError> {
  const admins = await adminsOf(db, orgId);
  return conflict(`${why}; ask ${admins.length ? admins.join(' or ') : 'an admin of this hub'} to turn it on for you`);
}

/**
 * Where a conversation its person names no place for runs: on the machine
 * of theirs they picked to run first, while the hub reaches it; else on the
 * shared host, on the estate's template for it, where the estate names one
 * (ORC-0080). With neither, Sprout is off for the person: the 409 says so
 * and whom to ask. `shared` is a person who asked for the shared host, so
 * no machine of theirs. A person whose wave has not started has none
 * either, and hears when it does.
 */
export async function defaultPlace(ctx: AppContext, p: Principal, o: Owner, shared = false): Promise<Place> {
  await started(ctx, o);
  const [s, prefs] = await Promise.all([sproutSettings(ctx.db, o.orgId), readPrefs(ctx.db, o.userId)]);
  const own = shared ? undefined : await firstMachine(ctx.db, o, prefs['sprout.host']);
  if (own) return { host: own };
  const name = s.hostTemplate;
  if (!name) throw await sproutOff(ctx.db, o.orgId, 'Sprout is off on this hub: it names no agent template for chats');
  // Everyone may use the agent chats run on, so one that does not run is off for the whole hub, never for one person.
  const template = await heldTemplate(ctx, p, name).catch(async (err: unknown) => {
    if (!(err instanceof HttpError) || err.status >= 500) throw err;
    throw await sproutOff(ctx.db, o.orgId, `Sprout is off on this hub: ${err.message}`);
  });
  return { host: SHARED_HOST, template };
}

/** Holds a chat to a person who has Sprout now (rollout.ts); what they are told is the organization's own words, or the day they start. */
async function started(ctx: AppContext, o: Owner): Promise<void> {
  const r = await hasSprout(ctx.db, o.orgId, o.userId);
  if (!r.has) throw new HttpError(409, r.says);
}

/** Where a conversation that names no place would run, or none while Sprout has no place for the person now. */
export async function placeIfAny(ctx: AppContext, p: Principal, o: Owner): Promise<Place | undefined> {
  return defaultPlace(ctx, p, o).catch((err: unknown) => {
    if (err instanceof HttpError) return undefined;
    throw err;
  });
}

/** Where a conversation the hub opens for its person runs, as defaultPlace says; none for a person who is gone, switched off, or has no place for Sprout now. */
export async function placeOfPerson(ctx: AppContext, o: Owner): Promise<{ readonly p: Principal; readonly place: Place } | undefined> {
  const p = await personPrincipal(ctx.db, o.userId);
  if (!p) return undefined;
  const place = await placeIfAny(ctx, p, o);
  return place ? { p, place } : undefined;
}

/**
 * Where a new conversation runs: the machine named, which must be one its
 * person named; else the shared host, for a template its person holds,
 * where the estate runs one; else the place a conversation that names none
 * takes (`defaultPlace`). The shared host runs Claude
 * Code with a shell and files, so it runs only what a template its person
 * holds says (ORC-0077 point 13).
 */
async function placeFor(ctx: AppContext, p: Principal, o: Owner, machine: string | undefined, template: Usable | undefined, works: boolean): Promise<Place> {
  // Work on an item is started by whoever may start it, and is no chat.
  if (!works) await started(ctx, o);
  if (machine !== undefined && machine !== SHARED_HOST) {
    if (template) throw badRequest('a machine of your own runs the agent it has; an agent template runs on the shared host');
    await heldHost(ctx.db, { ...o, machine });
    return { host: machine };
  }
  if (!template) return defaultPlace(ctx, p, o, machine === SHARED_HOST);
  if (!(await sharedHost(ctx.db, o.orgId))) throw badRequest('this hub runs no shared host; an admin turns it on in Sprout\'s settings (hosts.shared)');
  return { host: SHARED_HOST, template };
}

/** Holds a conversation's place to being one that runs a message now: what pays for it (purse.ts) has some left, and a machine of its person's is still theirs. */
export async function mayRun(ctx: AppContext, o: Owner, host: string, works?: string | null, id?: string): Promise<void> {
  if (!works) await started(ctx, o);
  // A machine its person took away, or the estate turned off, runs nothing more: the message is refused, never left to wait for good.
  if (host !== SHARED_HOST) await heldHost(ctx.db, { ...o, machine: host });
  // A limit follows the person and the space, whichever computer runs it, and it is told now, not after the turn opens.
  const { refusal } = await purseOf(ctx, ctx.db, { org_id: o.orgId, user_id: o.userId, works, id });
  if (refusal) throw refusal;
}

/**
 * Starts a conversation for its person, on the host it belongs on, with
 * what it was opened from. A step's button pressed while its person has a
 * conversation on that step answers that one: a step has one conversation
 * at a time (VAN-5085).
 */
export async function startConversation(ctx: AppContext, p: Principal, o: Owner, open: Opening): Promise<Started> {
  // A step's button does the step's work, so the agent speaks first: the hub starts its turn, and the person wrote nothing (VAN-5043 point 5).
  const step = open.about !== undefined && 'item' in open.about && open.about.step === true;
  // A run on an item acts from go (ORC-0077 point 11): its first message is its item, and the hub sends it.
  const run = open.about !== undefined && 'item' in open.about && open.about.start === true;
  // A plan its person had read again: the agent reads from go, and answers with one proposal (VAN-3211).
  const refresh = open.about !== undefined && 'item' in open.about && open.about.refresh === true;
  const works = step ? ('step' as const) : run ? ('start' as const) : refresh ? ('refresh' as const) : undefined;
  // Ask Sprout on a thing opens the one conversation its person has on it, and makes it the first time.
  const asked = open.about && !works ? await askedThing(ctx, p, open.about) : undefined;
  if (open.about && !works && !asked) throw badRequest('that address names no single thing to ask about');
  if (asked) {
    const held = await chatOn(ctx.db, o, asked);
    if (held) return { row: held, from: 'thing', again: true };
  }
  // What the card shows is read first, so a thing the reader may not see is refused before anything is made.
  const opening = asked ? await openingAsked(ctx, p, asked) : open.about && !('thing' in open.about) ? await openingOf(ctx, p, open.about) : undefined;
  const about = opening?.about;
  const itemId = opening?.itemId;
  if (step && itemId) {
    // The person's conversation on the item, on this step or working it, is the one the button opens: never a second.
    const held = (await stepChat(ctx.db, o, itemId)) ?? (await onItem(ctx.db, o.orgId, itemId)).find((c) => c.userId === o.userId);
    if (held) {
      // Put away by hand while the step went on, it comes back to the list with the press.
      if ('settled' in held && held.settled) await changePlace(ctx.db, o, held.id, { settled: false });
      // An answer it asked for and never got goes to it now, so the press goes on with the work (VAN-3146).
      const item = await stateById(ctx.db, itemId);
      if (item) await sendOwed(ctx, item, held.id);
      return { row: await ownConversation(ctx.db, o, held.id), from: 'step', again: true };
    }
  }
  const { host, template } = await placeFor(ctx, p, o, open.host, open.template, works !== undefined);
  // Words that start it are sent whole or not at all, so what would stop them stops it here, and no empty chat is left behind.
  if (open.say) await mayRun(ctx, o, host);
  const { model: pick, events: picked } = await keptPicks(ctx, p, o, host, open);
  const { model } = await pickModel(ctx, p, { pick, template: template?.name });
  const make = (db: Db) => createConversation(db, o, model, host, template?.name, undefined, itemId ? { id: itemId, ...(works ? { works } : {}) } : undefined, asked?.key, open.space?.id, open.builder);
  // Two starts of one item at once (a press beside the check, or two checks) open one run: under the item's lock, the second finds the first's.
  const opened = run && itemId ? await ctx.db.transaction(async (tx) => {
    await tx.query('select 1 from item_rows where id = $1 for update', [itemId]);
    const held = (await onItems(tx, o.orgId, [itemId])).get(itemId)?.find((c) => c.userId === o.userId && c.works === 'start');
    return held ? { held: held.id } : { row: await make(tx) };
  }) : undefined;
  if (opened?.held) return { row: await ownConversation(ctx.db, o, opened.held), from: 'start', again: true };
  const row = opened?.row ?? await make(ctx.db).catch((err: unknown) => {
    if (asked && (err as { code?: string }).code === '23505') return undefined;
    throw err;
  });
  if (!row) {
    // Two windows asked at once: the second opens the one the first made.
    const first = asked && (await chatOn(ctx.db, o, asked));
    if (!first) throw conflict('the conversation on it was just deleted; send again');
    return { row: first, from: 'thing', again: true };
  }
  const first: EventBody[] = [...picked, ...(open.space ? [{ kind: 'space' as const, space: open.space.told }] : [])];
  if (first.length) await append(ctx.db, row.id, first);
  // It carries the item's key and title as its name on its host, and the item's facts in its first words.
  if (about) await append(ctx.db, row.id, [{ kind: 'about', about }, { kind: 'titled', title: about.title.slice(0, 200) }]);
  if (about && works) {
    await enqueue(ctx.db, row.id, step ? STEP_OPENED : run ? RUN_STARTED : [PLAN_REFRESHED, open.says].filter(Boolean).join('\n\n'), { scheduled: true, ...(open.zone ? { zone: open.zone } : {}) });
    // Its host hears it now, never on the next thing it says.
    await advance(ctx, row.id);
  }
  // Its caller wakes the host, as it does for any message a person sends.
  if (open.say) await enqueue(ctx.db, row.id, open.say.text, { page: open.say.page, ...(open.zone ? { zone: open.zone } : {}) });
  const from = open.say ? 'prompt' : run ? 'start' : refresh ? 'refresh' : host !== SHARED_HOST ? 'host' : !open.about ? 'shared' : step ? 'step' : 'item' in open.about ? 'item' : 'run' in open.about ? 'run' : 'thing';
  ctx.log.info('sprout.conversation.new', { conversationId: row.id, userId: o.userId, host, ...(open.about ? { about: asked?.key ?? itemId } : {}), ...(row.template ? { template: row.template } : {}), ...(works ? { started: true } : {}) });
  ctx.metrics.sproutOpened.add(1, { from });
  return { row: about || first.length || open.say ? await ownConversation(ctx.db, o, row.id) : row, from };
}

/**
 * Wakes a run that rests between its turns (VAN-5085): the hub sends its
 * next message, as it sent its first, with why it stopped and what is
 * left (carry-on.ts), and its host hears it now. The item
 * keeps its one run, so a start of work under way never opens a second.
 * A turn a limit cut goes on with it, so nothing asks its person to resume
 * that turn, and no reset resumes it a second time. Two starts at once wake
 * it once: under the conversation's lock, one with a turn or a message
 * already is left to it, and `woken` says so.
 */
export async function carryOn(ctx: AppContext, o: Owner, id: string, item: ItemState): Promise<{ readonly row: ConversationRow; readonly woken: boolean }> {
  const words = await carryOnWords(ctx, item);
  const woken = await ctx.db.transaction(async (tx) => {
    if (!(await maybe(tx, `select 1 as rests from sprout_conversations c where c.id = $1 and c.state in ('done', 'failed') for update`, [id]))) return false;
    if (await maybe(tx, "select 1 as sent from sprout_queue where conversation_id = $1 and state in ('queued', 'taken') limit 1", [id])) return false;
    const cut = await cutOf(tx, id);
    if (cut) await dropCut(tx, id, cut.turn);
    await enqueue(tx, id, words, { scheduled: true });
    return true;
  });
  const row = await ownConversation(ctx.db, o, id);
  if (woken) await advance(ctx, id);
  return { row, woken };
}
