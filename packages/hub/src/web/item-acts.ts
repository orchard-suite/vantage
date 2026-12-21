/**
 * What the reader can do with one item now, as its card draws it: the one
 * answer (VAN-0029). Every part that has a say (the moves its gate opens,
 * Start, what its start waits on, a question, a proposal, its parent's
 * ask, a run at work) is folded here, once, and the page draws what this
 * answers and decides nothing itself. A part that hides an act hides it
 * here, where the rule below can see it.
 *
 * The rule: open work the reader may change always has a way forward on
 * its card. Start is offered whenever a builder takes the work (VAN-3211:
 * a person's start wins), whatever the card asks and whatever it waits on.
 * A move that ends the work is never hidden: where an answer is owed first
 * it sits in the menu. Only a run at work on it takes Start away, and the
 * card says so.
 */
import { toWho } from '../auth/address.ts';
import type { ItemModel, MoveModel } from './item-model.ts';

/** How a move's button is drawn: the lead, a plain act, a quiet one aside, or a small quiet one back from an end. */
export type Tone = 'primary' | 'plain' | 'ghost' | 'ghost-sm';

export interface CardActs {
  /** Whose move it is, in the card's first words. */
  readonly whose: string;
  readonly yours: boolean;
  /** The reader's move is on another item: its parent's ask, the steps an order waits on, or a part of their own. */
  readonly away: boolean;
  /** Its parent waits on the reader. */
  readonly up: boolean;
  /** The reader's steps, on other items, lead. */
  readonly steps: boolean;
  /** The part of it that is the reader's own to move, by key. */
  readonly mine?: string;
  /** Where it stands heads the card, in its look. */
  readonly hero: boolean;
  /** The card's headline, when it asks. */
  readonly ask?: string;
  /** The card shows what its start waits on. */
  readonly starts: boolean;
  /** Nothing its start waits on is left. */
  readonly ready: boolean;
  /** Nothing leads: the card is one row. */
  readonly quiet: boolean;
  /** The step's Sprout button leads (VAN-5043). */
  readonly sproutLead: boolean;
  /** An open proposal is answered on its cards. */
  readonly proposal: boolean;
  /** The moves on the card's bar, in order. */
  readonly bar: readonly { readonly to: string; readonly tone: Tone }[];
  /** The moves in the card's menu: aside, back, and one that ends the work while an answer is owed. */
  readonly menu: readonly string[];
  /** Moves that take the work by hand, last in the menu, while Start is on the card or a run works it. */
  readonly hand: readonly string[];
  /** The move aside that sits beside the lead: whether to take the work on has two answers. */
  readonly drop?: string;
  /** Start, on the bar: whether it leads, and whether the item waits on something a press will say first. */
  readonly start?: { readonly lead: boolean; readonly waits: boolean };
}

/** What the fold reads: the item's page, less the answer itself. */
export type ItemFacts = Omit<ItemModel, 'acts'>;

/** Whether a run works the item now: an agent on the floor, a live run, or Sprout working it for the reader. */
export function worksNow(m: ItemFacts): boolean {
  const live = m.agents?.runs.live;
  return !!m.agents?.floor || (!!live && live.outcome === null) || m.sprout?.open?.works === 'start';
}

/** The one answer: every act the card offers the reader, and how it leads. */
export function cardActs(m: ItemFacts): CardActs {
  const moves = m.state.moves;
  const open = m.cls !== 'done' && m.cls !== 'parked';
  // While a question is open, the answer is the move (VAN-3147); an open proposal is accepted on its own cards.
  const asking = !!m.agents?.runs?.question;
  const proposal = !!m.proposal?.open;
  const owed = asking || proposal;
  // A move an approval card offers is made on the card alone (VAN-0014 point 11).
  const carded = m.agents?.runs?.decides ?? [];
  // A move on waits for the answer owed; one that ends the work never does, and sits in the menu until then.
  const shown = moves.filter((o) => !carded.includes(o.to) && !(owed && o.way === 'on' && !o.done));
  const late = owed ? shown.filter((o) => o.way === 'on' && o.done) : [];
  const up = !!m.partOf?.parent.asks;
  const sproutLead = !asking && !up && !!m.sprout?.lead;
  const steps = !asking && !up && !!m.state.steps;
  const working = worksNow(m);
  // Start: a builder takes it, or the reader has a place of their own to run it. Only a run at work takes it away.
  const press = !!m.builds || !!m.start?.default;
  const offers = open && !working && (press || !!m.start?.picks.length || (!m.builds && !!m.start?.says));
  // A move that takes it by hand is the last choice, in the menu, while Start is on the card or a run works it (VANW-2145).
  const hand = shown.filter((o) => o.byHand && ((open && press) || working));
  const rest = shown.filter((o) => !hand.includes(o) && !late.includes(o));
  const drop = !proposal && (m.track?.[0]?.at === 'now' || !!m.dropped) ? rest.find((o) => o.way === 'aside') : undefined;
  // A parent whose move is someone else's may still hold the reader's own open part: the reader's move is there.
  const mine = !m.state.yours && !asking && !up && !steps ? m.parts?.rows.find((x) => x.cls !== 'done' && x.cls !== 'parked' && !!(x.holder ?? x.owner) && toWho((x.holder ?? x.owner)!) === m.me) : undefined;
  const yours = m.state.yours || asking || up || !!mine;
  // An item at rest has no move to be anyone's; one still moving says plainly that the move is not the reader's.
  const whose = asking ? (m.agents?.runs?.question?.step ? 'Waits on you to do a step' : 'Waits on your answer') : mine ? 'Your move is on a part' : yours ? 'Your move' : !open ? 'Where it stands' : 'Not your move';
  const away = up || !!mine || steps;
  const hero = !away && !asking && !!m.hero;
  const ended = hero && (m.hero!.look === 'certified' || m.hero!.look === 'unproven' || m.hero!.look === 'word' || m.hero!.look === 'dropped');
  const ask = !away && !asking && !carded.length ? m.state.ask : undefined;
  // What its start waits on, once the card's own ask is behind it (VAN-0024).
  const sb = !asking && !up && !steps ? m.blockers : undefined;
  const starts = !!sb && !ask && !proposal && (sb.steps.length > 0 || (sb.go && !!m.run) || !!sb.handout || !!m.start || !!m.builds);
  const ready = starts && sb!.ready;
  const firstOn = owed || sproutLead || up || steps ? undefined : ((m.state.lead ? rest.find((o) => o.to === m.state.lead) : undefined) ?? rest.find((o) => o.way === 'on'));
  // Work not started leads with Start: the next step is to build it, and ending it unbuilt is the other way out. One an order already carries is started: Start stays, quiet.
  const startLeads = offers && press && !owed && !away && !sproutLead && !m.state.lead && !m.order && m.cls === 'not-started' && (!firstOn || !!firstOn.done) && !(starts && !ready);
  // A move that is not the reader's offers no primary button (VANW-2145): its moves stay, quiet.
  const lead = whose === 'Not your move' || startLeads ? undefined : firstOn;
  const tone = (o: MoveModel): Tone => (o === lead ? 'primary' : ended && o.way === 'back' ? 'ghost-sm' : o.way === 'aside' ? 'ghost' : 'plain');
  // A proposal's answers are all on its card; a card about the start holds the start, and a move back is in the menu.
  const onBar = (o: MoveModel): boolean => (o.way !== 'aside' || proposal || o === drop) && !(starts && o.way === 'back');
  const bar = rest.filter(onBar).map((o) => ({ to: o.to, tone: tone(o) }));
  const menu = [...rest.filter((o) => !onBar(o)), ...late].map((o) => o.to);
  return {
    whose,
    yours,
    away,
    up,
    steps,
    ...(mine ? { mine: mine.key } : {}),
    hero,
    ...(ask ? { ask } : {}),
    starts,
    ready,
    quiet: !hero && !yours && !lead && !startLeads && !sproutLead && !proposal && !starts && !m.dropped,
    sproutLead,
    proposal,
    bar,
    menu,
    hand: hand.map((o) => o.to),
    ...(drop ? { drop: drop.to } : {}),
    ...(offers ? { start: { lead: startLeads, waits: starts && !ready } } : {}),
  };
}

/**
 * Why open work the reader may change has no way forward on its card, or
 * nothing when it has one. The fold's own test walks every state with it,
 * so a rule added later that hides the way fails there, not on a person.
 */
export function stuck(m: ItemFacts, a: CardActs): string | undefined {
  if (m.cls === 'done' || m.cls === 'parked' || !m.author) return undefined;
  const moves = m.state.moves;
  const reach = new Set([...a.bar.map((b) => b.to), ...a.menu, ...a.hand, ...(m.agents?.runs?.decides ?? [])]);
  const lost = moves.find((o) => o.done && !reach.has(o.to));
  if (lost) return `${lost.button} ends the work and is not on the card`;
  if (m.builds && !worksNow(m) && !a.start) return 'a builder takes it and Start is not on the card';
  const on = (to: string): boolean => moves.find((o) => o.to === to)?.way === 'on';
  // Something owed first is the way forward: an answer, a proposal's cards, a step of Sprout's, the reader's move on another item, or the run at work.
  const forward = !!a.start || a.bar.some((b) => on(b.to)) || !!m.agents?.runs?.question || a.proposal || (a.sproutLead && !!m.sprout) || a.away || worksNow(m) || !!m.agents?.runs?.decides?.length;
  if (!forward && moves.some((o) => o.way === 'on')) return 'it has a move on and none is on the card';
  return undefined;
}
