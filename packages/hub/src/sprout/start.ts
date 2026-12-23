/**
 * Every conversation starts here (ORC-0077 point 1): a chat, and a run on an
 * item, which is a conversation whose first message is its item. Where it
 * runs is decided once, in one place: on a machine its person named, else on
 * the shared host when it runs an agent template its person holds, else in
 * the hub, as the assistant every person has (ORC-0077 point 13).
 */
import type { Principal } from '../auth/principal.ts';
import type { AppContext } from '../context.ts';
import { badRequest, HttpError } from '../http.ts';
import type { Usable } from '../catalog/templates.ts';
import { openingOf, RUN_RESUMED, RUN_STARTED, STEP_OPENED } from './about.ts';
import { onItem } from './on-item.ts';
import type { AboutRef, Effort, EventBody } from './contract.ts';
import { advance } from './hosted.ts';
import { canAt, firstMachine, heldHost, SHARED_HOST, sharedHost } from './hosts.ts';
import { readPrefs } from '../prefs/repo.ts';
import { personPrincipal } from '../models/desk.ts';
import { heldTemplate } from '../catalog/templates.ts';
import { pickModel } from './model-pick.ts';
import { openPersonas } from './persona-follow.ts';
import { picksFor, type StartPicks } from './abilities.ts';
import { sproutSettings } from './settings.ts';
import { append, createConversation, enqueue, ownConversation, type ConversationRow, type Owner } from './store.ts';

/** What a person asks for when they start a conversation. */
export interface Opening {
  /** The model picked for it, if any: pickModel decides what it runs on. */
  readonly model?: string | undefined;
  /** The thing it is opened from: an item, a step of one, or a run. */
  readonly about?: AboutRef;
  /** A machine of the person's own, by the name they gave it, or the shared host. */
  readonly host?: string;
  /** The agent template it runs on, on the shared host: one its person holds, as the catalog said to the caller. */
  readonly template?: Usable;
  readonly zone?: string;
  /** How hard its model thinks and the persona it follows, picked before its first message; none takes the model's own and the person's default. */
  readonly effort?: Effort | undefined;
  readonly persona?: string | undefined;
}

/**
 * The picks a new conversation keeps, of those its person made: only the
 * ones its place takes, as it named them (abilities.ts). A pick made before
 * the person knew where the chat runs is let go, never a reason to refuse
 * it. A persona not open to its person is refused before anything is made.
 */
export async function keptPicks(ctx: AppContext, p: Principal, o: Owner, host: string | undefined, picks: StartPicks): Promise<{ readonly model: string | undefined; readonly events: EventBody[] }> {
  const kept = picksFor(await canAt(ctx.db, o, host), picks);
  if (kept.persona && !(await openPersonas(ctx, p)).names.includes(kept.persona)) throw badRequest(`${kept.persona} is not a persona open to you`);
  return { model: kept.model, events: [...(kept.persona ? [{ kind: 'persona' as const, persona: kept.persona }] : []), ...(kept.effort ? [{ kind: 'effort' as const, effort: kept.effort }] : [])] };
}

/** A conversation just started, and where it came from, for the count of conversations opened. */
export interface Started {
  readonly row: ConversationRow;
  readonly from: 'host' | 'shared' | 'step' | 'item' | 'run' | 'start' | 'new';
  /** A step's button pressed again: the person's conversation already on the item, and nothing made. */
  readonly again?: true;
}

/** Where a conversation runs and on which template: a host, or none for the hub. */
export interface Place {
  readonly host?: string;
  readonly template?: Usable;
}

/**
 * Where a conversation its person names no place for runs: on the machine
 * of theirs they picked to run first, while the hub reaches it; else on the
 * shared host, on the estate's template for it, where the estate names one
 * (ORC-0080); else in the hub, the assistant every person has. `shared`
 * is a person who asked for the shared host, so no machine of theirs.
 */
export async function defaultPlace(ctx: AppContext, p: Principal, o: Owner, shared = false): Promise<Place> {
  const [s, prefs] = await Promise.all([sproutSettings(ctx.db, o.orgId), readPrefs(ctx.db, o.userId)]);
  const own = shared ? undefined : await firstMachine(ctx.db, o, prefs['sprout.host']);
  if (own) return { host: own };
  return s.hostTemplate ? { host: SHARED_HOST, template: await heldTemplate(ctx, p, s.hostTemplate) } : {};
}

/** Where a conversation the hub opens for its person runs, as defaultPlace says; none for a person who is gone or switched off. */
export async function placeOfPerson(ctx: AppContext, o: Owner): Promise<{ readonly p: Principal; readonly place: Place } | undefined> {
  const p = await personPrincipal(ctx.db, o.userId);
  if (!p) return undefined;
  // A template the hub cannot settle now leaves the conversation in the hub, as a chat that names no place does.
  const place = await defaultPlace(ctx, p, o).catch((err: unknown): Place => {
    if (err instanceof HttpError) return {};
    throw err;
  });
  return { p, place };
}

/**
 * Where a new conversation runs: the machine named, which must be one its
 * person named; else the shared host, for a template its person holds,
 * where the estate runs one; else the place a conversation that names none
 * takes (`defaultPlace`). The shared host runs Claude
 * Code with a shell and files, so it runs only what a template its person
 * holds says (ORC-0077 point 13).
 */
async function placeFor(ctx: AppContext, p: Principal, o: Owner, machine: string | undefined, template: Usable | undefined): Promise<Place> {
  if (machine !== undefined && machine !== SHARED_HOST) {
    if (template) throw badRequest('a machine of your own runs the agent it has; an agent template runs on the shared host');
    await heldHost(ctx.db, { ...o, machine });
    return { host: machine };
  }
  if (!template) {
    const place = await defaultPlace(ctx, p, o, machine === SHARED_HOST);
    if (machine === SHARED_HOST && !place.template) throw badRequest('the shared host runs an agent template you hold: name one');
    return place;
  }
  if (!(await sharedHost(ctx.db, o.orgId))) throw badRequest('this hub runs no shared host; an admin turns it on in Sprout\'s settings (hosts.shared)');
  return { host: SHARED_HOST, template };
}

/**
 * Starts a conversation for its person, on the host it belongs on, with
 * what it was opened from. A step's button pressed while its person has a
 * conversation on that step answers that one: a step has one conversation
 * at a time (VAN-5085).
 */
export async function startConversation(ctx: AppContext, p: Principal, o: Owner, open: Opening): Promise<Started> {
  // Opened from a card: what it shows is read first, so a thing the reader may not see is refused before anything is made.
  const opening = open.about ? await openingOf(ctx, p, open.about) : undefined;
  const about = opening?.about;
  // A step's button does the step's work, so the agent speaks first: the hub starts its turn, and the person wrote nothing (VAN-5043 point 5).
  const step = open.about !== undefined && 'item' in open.about && open.about.step === true;
  // A run on an item acts from go (ORC-0077 point 11): its first message is its item, and the hub sends it.
  const run = open.about !== undefined && 'item' in open.about && open.about.start === true;
  const itemId = opening?.itemId;
  if (step && itemId) {
    // The person's conversation on the item, on this step or working it, is the one the button opens: never a second.
    const mine = (await onItem(ctx.db, o.orgId, itemId)).filter((c) => c.userId === o.userId);
    const held = mine.find((c) => c.works === 'step') ?? mine[0];
    if (held) return { row: await ownConversation(ctx.db, o, held.id), from: 'step', again: true };
  }
  const { host, template } = await placeFor(ctx, p, o, open.host, open.template);
  const { model: pick, events: picked } = await keptPicks(ctx, p, o, host, open);
  const { model } = await pickModel(ctx, p, { pick, template: template?.name });
  const row = await createConversation(ctx.db, o, model, host, template?.name, undefined, itemId ? { id: itemId, ...(step ? { works: 'step' as const } : run ? { works: 'start' as const } : {}) } : undefined);
  if (picked.length) await append(ctx.db, row.id, picked);
  // On a host it carries the item's key and title as its name there, and the item's facts in its first words; in the hub it says what it is about.
  if (about) await append(ctx.db, row.id, [{ kind: 'about', about }, { kind: 'titled', title: (host === undefined ? `About ${about.title}` : about.title).slice(0, 200) }]);
  if (about && (step || run)) {
    await enqueue(ctx.db, row.id, step ? STEP_OPENED : RUN_STARTED, { scheduled: true, ...(open.zone ? { zone: open.zone } : {}) });
    // The hub's engine wakes on the message; a host hears it now, never on the next thing it says.
    if (host !== undefined) await advance(ctx, row.id);
  }
  const from = run ? 'start' : open.host !== undefined && open.host !== SHARED_HOST ? 'host' : host !== undefined ? 'shared' : !open.about ? 'new' : 'item' in open.about ? (step ? 'step' : 'item') : 'run';
  ctx.log.info('sprout.conversation.new', { conversationId: row.id, userId: o.userId, ...(host !== undefined ? { host } : {}), ...(open.about ? { about: 'item' in open.about ? open.about.item : open.about.run } : {}), ...(row.template ? { template: row.template } : {}), ...(step || run ? { started: true } : {}) });
  ctx.metrics.sproutOpened.add(1, { from });
  return { row: about || picked.length ? await ownConversation(ctx.db, o, row.id) : row, from };
}

/**
 * Wakes a run that rests between its turns (VAN-5085): the hub sends its
 * next message, as it sent its first, and its host hears it now. The item
 * keeps its one run, so a start of work under way never opens a second.
 */
export async function carryOn(ctx: AppContext, o: Owner, id: string): Promise<ConversationRow> {
  await enqueue(ctx.db, id, RUN_RESUMED, { scheduled: true });
  const row = await ownConversation(ctx.db, o, id);
  if (row.host !== null) await advance(ctx, id);
  return row;
}
