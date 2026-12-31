/**
 * An approval is a card like any other (VAN-0014 point 11). A plan, a
 * release, or an act that waits for the reader's yes shows on its item as
 * a question card: what is approved, choices with the pick of whoever sent
 * it, and the hub's three lines (what led here, what each choice starts,
 * what stays stuck). Answering the card is the approval: a choice makes the
 * item's move, or runs the owning system's own action for the reader.
 * Words alone decide nothing; they go with a choice, as its note.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { saysAgent } from '../auth/agents-shown.ts';
import { actOn, type Approval } from '../catalog/ask.ts';
import { actedOn, waitingElsewhere } from '../catalog/waits.ts';
import { HttpError, badRequest } from '../http.ts';
import { findItem, type Found } from '../tracking/access.ts';
import { fencedMove } from '../tracking/fence.ts';
import { asksNote, membersOf, openMoves, type MoveOption } from '../tracking/gate.ts';
import { bodyOf } from '../tracking/item-turn.ts';
import { classOf, stateOf } from '../tracking/kinds.ts';
import { planOfItem } from '../tracking/plan-ready.ts';
import { landedAhead, landedSays } from '../tracking/landed.ts';
import type { AskCard, CardChoice } from '../tracking/questions.ts';
import { people } from '../tracking/read.ts';
import type { CommentPicture } from '../page-comments/contract.ts';
import { pictureNote, withPictures } from '../tracking/answer-pictures.ts';
import { isProposal } from '../tracking/proposal.ts';
import { move } from '../tracking/write.ts';
import { leadUp, noAnswer, waysOf } from './card-facts.ts';
import { outcomeOf } from './other-end.ts';

/** What a choice does when it is picked: the item's move, or one of the owning system's actions. */
type Does = { readonly move: string } | { readonly approval: string; readonly action: string; readonly input?: string };

interface Built {
  readonly card: AskCard;
  readonly does: ReadonlyMap<string, Does>;
}

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const api = (key: string): string => `/api/v1/approvals/card/${encodeURIComponent(key)}`;
const EXCERPT = 400;

/** The first paragraph of a body above its first section, as the card's own words on what is approved. */
function leadOf(body: string): string {
  const first = (body.split(/^## /m)[0] ?? '').trim().split(/\n\s*\n/)[0]?.trim() ?? '';
  return first.length > EXCERPT ? `${first.slice(0, EXCERPT - 3).trimEnd()}...` : first;
}

/** Who sent the item where it stands, as its history names them. */
async function senderOf(ctx: AppContext, f: Found): Promise<string | undefined> {
  const [row] = await ctx.dbRead.query<{ actor_id: string | null; agent_id: string | null; run: string | null }>(`select actor_id, agent_id, run from item_events where item_id = $1 and type in ('moved', 'created') order by position desc limit 1`, [f.item.id]);
  if (!row?.actor_id || row.actor_id === f.caller.userId) return undefined;
  const person = (await people(ctx, [row.actor_id])).get(row.actor_id);
  if (!row.agent_id) return person;
  return saysAgent(ctx.dbRead, f.item.orgId, { agent: row.agent_id, run: row.run, user: row.actor_id }, f.caller.userId);
}

/** The moves that are the reader's yes, with the move that sends the work back. */
async function moveCard(ctx: AppContext, p: Principal, f: Found, moves: readonly MoveOption[]): Promise<Built | undefined> {
  const s = f.item;
  const def = f.kind.definition;
  const plan = await planOfItem(ctx, def, s);
  // A plan that lacks what its approval needs offers no yes (VAN-5043).
  const yes = moves.filter((m) => m.approval && classOf(def, m.to) !== 'parked' && !(plan && !plan.ready && m.to === plan.to));
  if (!yes.length) return undefined;
  const at = (id: string): number => def.states.findIndex((x) => x.id === id);
  const back = moves.find((m) => !yes.includes(m) && classOf(def, m.to) !== 'parked' && classOf(def, m.to) !== 'done' && at(m.to) < at(s.state));
  const planned = !!plan && yes.some((m) => m.to === plan.to);
  const sender = planned ? (plan?.by ?? (await senderOf(ctx, f))) : await senderOf(ctx, f);
  // Its work is in already: the yes is to the design as it was built, and nobody is to build it again.
  const landed = planned ? landedAhead(s) : undefined;
  const ahead = landed ? `${landedSays(landed)}, before anyone approved its design.` : undefined;
  const does = new Map<string, Does>();
  const choices: CardChoice[] = [];
  for (const [i, m] of yes.entries()) {
    const label = cap(m.label);
    does.set(label, { move: m.to });
    choices.push({
      label,
      line: planned && m.to === plan?.to ? (landed ? 'The design is right, and so is what was built from it.' : 'The design is good to build as it reads.') : 'It has your yes as it stands.',
      then: (await outcomeOf(ctx, f, { type: 'moved', to: m.to }, 'move')).before,
      ...(asksNote(m.needs) ? { note: m.needs.includes('note') ? ('needed' as const) : ('optional' as const) } : {}),
      ...(i === 0 && sender ? { pick: true, because: ahead ?? (planned ? `${sender} wrote the design and asks for your yes.` : `${sender} sent it for your yes.`) } : {}),
    });
  }
  if (back) {
    does.set('Send back', { move: back.to });
    choices.push({ label: 'Send back', line: `${s.key} goes back to ${back.toText}, with what you want changed.`, then: (await outcomeOf(ctx, f, { type: 'moved', to: back.to }, 'move')).before, note: 'needed' });
  }
  // A no is a choice too: each move that sets the work aside, in its lifecycle's own word.
  for (const m of moves.filter((x) => classOf(def, x.to) === 'parked')) {
    const label = cap(m.label);
    if (does.has(label)) continue;
    does.set(label, { move: m.to });
    choices.push({ label, line: `${s.key} is set aside as ${m.toText}.`, then: (await outcomeOf(ctx, f, { type: 'moved', to: m.to }, 'move')).before, ...(asksNote(m.needs) ? { note: m.needs.includes('note') ? ('needed' as const) : ('optional' as const) } : {}) });
  }
  const here = stateOf(def, s.state)?.text ?? s.state;
  const lead = leadOf(await bodyOf(ctx, s));
  const ask = planned ? (landed ? `Is the design for ${s.key} right, now that it is built?` : `Is the design for ${s.key} good enough to build?`) : `${cap(yes[0]!.label)} ${s.key}?`;
  const card: AskCard = {
    kind: 'approval',
    // Accepting a proposal is a write of its own, which takes no picture.
    ...(isProposal(def) ? {} : { pictures: true as const }),
    id: `move:${s.state}`,
    api: api(s.key),
    header: planned ? 'Approve the design?' : `${cap(yes[0]!.label)}?`,
    why: ahead && !sender ? ahead : planned && !landed ? 'Nobody builds it until its design has a yes.' : `It stays in ${here} until it has a yes.`,
    text: `**${ask}**${lead ? `\n\n${lead}` : ''}`,
    choices,
    multi: false,
    before: await leadUp(ctx, f, { id: '', at: new Date().toISOString() }, p.userId),
    silent: await noAnswer(ctx, f, {}, 'nobody goes on with it'),
    ...(await waysOf(ctx, s, `move:${s.state}`)),
  };
  return { card, does };
}

/** An approval in another system that this item waits on, with that system's own actions as the choices. */
async function elsewhereCard(ctx: AppContext, p: Principal, f: Found, a: Approval): Promise<Built> {
  const s = f.item;
  const does = new Map<string, Does>();
  const choices: CardChoice[] = [];
  for (const act of a.actions) {
    const inputs = Object.entries(act.inputs);
    const words = inputs.length === 1 && !inputs[0]![1].many && ['string', 'text', 'markdown'].includes(inputs[0]![1].type) ? inputs[0]! : undefined;
    const here = !act.ownSignIn && (!inputs.length || !!words);
    // An act the card cannot make is done on the owning system's page, and the choice says so.
    if (!here && !a.url) continue;
    if (here) does.set(act.title, { approval: a.key, action: act.id, ...(words ? { input: words[0] } : {}) });
    choices.push({
      label: act.title,
      line: act.description || `${act.title} it in ${a.source}, as yourself.`,
      then: here ? `${a.source} decides by its own rules, and ${s.key} hears how it ended.` : `This opens ${a.source}, where your own sign-in makes it.`,
      ...(here ? {} : { href: a.url! }),
      ...(here && words ? { note: words[1].required ? ('needed' as const) : ('optional' as const) } : {}),
    });
  }
  const asked = a.requester ? `${a.requester} asked for it.` : '';
  const card: AskCard = {
    kind: 'approval',
    id: `approval:${a.key}`,
    api: api(s.key),
    header: 'Approve it?',
    why: `${s.key} waits on it.`,
    text: [`**${a.title}**`, a.reason ?? '', asked].filter(Boolean).join('\n\n'),
    choices,
    multi: false,
    before: await leadUp(ctx, f, { id: '', at: new Date().toISOString() }, p.userId),
    silent: await noAnswer(ctx, f, {}, `${a.source} keeps waiting`),
    ...(await waysOf(ctx, s, `approval:${a.key}`)),
  };
  return { card, does };
}

/** Every approval on the item that waits on the reader, the item's own first. */
async function built(ctx: AppContext, p: Principal, f: Found): Promise<Built[]> {
  const s = f.item;
  if (s.class === 'done' || s.class === 'parked') return [];
  const moves = openMoves(f.kind.definition, s, f.caller, await membersOf(ctx.dbRead, p.orgId, f.kind.definition));
  const own = await moveCard(ctx, p, f, moves);
  const waits = ((await waitingElsewhere(ctx, p))?.rows ?? []).filter((a) => a.frees?.some((x) => x.key === s.key));
  return [...(own ? [own] : []), ...(await Promise.all(waits.map((a) => elsewhereCard(ctx, p, f, a))))].filter((b) => b.card.choices.length);
}

/** The approval cards an item's page leads with, for the reader, and the states their choices move the item to: the page offers those moves on the cards alone. */
export async function approvalCards(ctx: AppContext, p: Principal, f: Found): Promise<{ readonly cards: AskCard[]; readonly decides: string[] }> {
  const all = await built(ctx, p, f);
  return { cards: all.map((b) => b.card), decides: all.flatMap((b) => [...b.does.values()].flatMap((d) => ('move' in d ? [d.move] : []))) };
}

export interface DecideInput {
  /** The card, by its id. */
  readonly question: string;
  readonly option: string;
  /** The reader's words, sent with the choice as its note. */
  readonly text?: string | undefined;
  /** What the reader pasted: it goes with a choice that is the item's own move. */
  readonly pictures?: readonly CommentPicture[] | undefined;
}

/** Makes the choice a reader picked on an approval card: the approval itself, with no second step. */
export async function decide(ctx: AppContext, p: Principal, ref: string, input: DecideInput, key: string | undefined): Promise<{ readonly line: string }> {
  const f = await findItem(ctx, p, ref);
  const b = (await built(ctx, p, f)).find((x) => x.card.id === input.question);
  if (!b && f.caller.fenced && !f.caller.agent) throw await fencedMove(ctx.dbRead, f.item.key, f.caller.fenced);
  if (!b) throw new HttpError(409, `${f.item.key} no longer waits on this approval. Read it again.`, { say: 'This no longer waits for a yes, so your answer was not sent.', moved: true });
  const choice = b.card.choices.find((c) => c.label === input.option);
  const does = b.does.get(input.option);
  if (!choice || !does) throw badRequest(`This card offers: ${[...b.does.keys()].join(', ')}.`);
  const note = input.text?.trim() || undefined;
  if (input.pictures?.length && !b.card.pictures) throw badRequest('This card takes no pictures. Say it in words.');
  if (choice.note === 'needed' && !note && !input.pictures?.length) throw badRequest(`${choice.label} needs a few words: say why in the box${b.card.pictures ? ', or paste a picture' : ''}, then send.`);
  if ('move' in does) return withPictures(ctx, p, f.item.id, input.pictures, async (kept) => ({ line: (await move(ctx, p, f.item.key, { to: does.move, note: [note, pictureNote(f.item.key, kept)].filter(Boolean).join('\n\n') || undefined, pictures: kept }, key)).line }));
  // Only a person decides an approval in another system (VAN-5013).
  if (p.via !== 'session' && p.via !== 'proxy') throw new HttpError(403, 'only your person decides an approval, on its card');
  const acted = await actOn(ctx, p, does.approval, does.action, does.input && note ? { [does.input]: note } : {});
  if (acted.state === 'failed') throw new HttpError(502, `${acted.message}${acted.link ? ` ${acted.link}` : ''}`);
  await actedOn(ctx, p.orgId, p.userId, does.approval);
  return { line: acted.message };
}
