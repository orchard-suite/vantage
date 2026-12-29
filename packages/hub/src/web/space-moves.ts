/**
 * A space's next moves (VAN-5059 point 12): what to do first, then what
 * to unstick, what to decide, and what to tidy in batches, each a sentence
 * with the items it names and the act that does it, and the ways to start
 * something new. It reads the facts the space's page already read, the
 * program read of its scope (VAN-0003) included, so a page asks nothing
 * more for them. Pure, so the hub and the app read the same words.
 */
import type { ItemLine, ProgramFacts } from '../program/facts.ts';
import type { Grade } from '../program/rollup.ts';
import type { StartedView } from './started-model.ts';
import type { TodayGoals } from './today-model.ts';
import { HIGH_EXPOSURE } from '../program/rollup.ts';
import { shortDay } from '../day.ts';
import { plural } from './library-model.ts';
import { itemHref } from './item-href.ts';

export const LANES = ['do', 'decide', 'tidy'] as const;
export type Lane = (typeof LANES)[number];

/** One item or record a move names. */
export interface MoveLine {
  readonly key: string;
  readonly title: string;
  readonly href?: string;
  /** What the move says of it: a size, a date, how long. */
  readonly note?: string;
}

/** What a move's button does: opens a page, hands Sprout the words, starts the items as their own pages would, or opens New on the space. */
export type MoveAct =
  | { readonly kind: 'link'; readonly label: string; readonly href: string; readonly primary?: true }
  | { readonly kind: 'create'; readonly label: string; readonly form: 'item' | 'record'; readonly primary?: true }
  /** An ask about the space's work, for the person's chief of staff (VAN-5021 point 7). */
  | { readonly kind: 'chief'; readonly label: string; readonly ask: string; readonly primary?: true }
  /** Something new to make, in a conversation of its own. */
  | { readonly kind: 'sprout'; readonly label: string; readonly ask: string; readonly primary?: true }
  | { readonly kind: 'start'; readonly label: string; readonly keys: readonly string[]; readonly primary?: true };

export interface Move {
  readonly id: string;
  readonly lane: Lane;
  /** Higher moves the space more; the highest leads. */
  readonly weight: number;
  readonly title: string;
  /** Why it matters, in a sentence; the lead says it under its title. */
  readonly why?: string;
  /** Why it leads, after "Do this first". */
  readonly kick: string;
  readonly lines: readonly MoveLine[];
  /** How many more it holds than its lines name. */
  readonly more: number;
  readonly acts: readonly MoveAct[];
  /** A fact beside the lead's acts. */
  readonly meta?: string;
  /** The move as the end of the health's story: "nothing is building now". */
  readonly story: string;
}

export interface SpaceMoves {
  readonly lead?: Move;
  readonly lanes: Readonly<Record<Lane, readonly Move[]>>;
  readonly start: readonly MoveAct[];
  /** For a space with spaces under it, whose moves are its own work alone: where theirs are. */
  readonly own?: string;
}

/** A count that sets the health, with its tone when it counts against it. */
export interface WhyChip {
  readonly text: string;
  readonly tone?: 'risk' | 'off';
}

/** What a space's moves read. */
export interface MovesIn {
  readonly name: string;
  readonly slug: string;
  readonly href: string;
  readonly today: string;
  /** The program read of the space's scope, when it names one. */
  readonly facts?: ProgramFacts;
  /** Where the program read's parts open whole. */
  readonly program?: string;
  /** Records that wait on the reader's ruling, newest first, how many wait on it in all, and how many are proposed. */
  readonly ruling: readonly { readonly ref: string; readonly title: string; readonly on: string; readonly href: string }[];
  readonly rulingTotal: number;
  readonly proposed: number;
  /** In-progress work in review, as one cluster. */
  readonly review?: { readonly n: number; readonly keys: readonly string[]; readonly ask: string };
  readonly started: StartedView;
  /** The reader may not start builders here: whose yes a start waits for, or that they only read it and start nothing. */
  readonly press?: { readonly who: string; readonly reads: boolean };
  readonly pace?: TodayGoals;
  /** It keeps goals, and whether next year holds any yet. */
  readonly goals: { readonly keeps: boolean; readonly nextYear: boolean };
  /** The roadmap of its whole tree holds an epic, so something lines up what comes next, though its own work holds none. */
  readonly lined: boolean;
  /** It keeps work, a roadmap kind, and a registry. */
  readonly holds: { readonly work: boolean; readonly roadmap: boolean; readonly records: boolean };
  /** Its work runs in another tracker: live copies under it carry it, and it keeps none of its own. */
  readonly mirrored: boolean;
  /** Done in the last two weeks. */
  readonly shipped: number;
}

/** How many lines a move names before it counts the rest. */
export const MOVE_LINES = 5;
/** How many days before the year ends a space with no goals for the next one is asked to set them. */
export const GOALS_AHEAD = 31;

const are = (n: number, one = 'is', many = 'are'): string => (n === 1 ? one : many);
/** "it" for one, "them" for more, as a move's buttons name what they open. */
const them = (n: number): string => (n === 1 ? 'it' : 'them');

function linesOf<T extends ItemLine>(rows: readonly T[], note?: (r: T) => string | undefined): MoveLine[] {
  return rows.slice(0, MOVE_LINES).map((r) => {
    const n = note ? note(r) : r.note;
    return { key: r.key, title: r.title, ...(r.workspace ? { href: itemHref(r.workspace, r.key) } : {}), ...(n ? { note: n } : {}) };
  });
}

const keysText = (keys: readonly string[]): string => (keys.length > 8 ? `${keys.slice(0, 8).join(', ')}, and ${keys.length - 8} more` : keys.join(', '));

/** A move whose items all sit in another space is that space's to make: its acts ask, never start. */
const elsewhere = (rows: readonly ItemLine[], slug: string): boolean => rows.length > 0 && rows.every((r) => r.workspace !== undefined && r.workspace !== slug);

function make(m: Omit<Move, 'more' | 'kick'> & { readonly total?: number; readonly kick?: string }): Move {
  const { total, kick, ...rest } = m;
  return { ...rest, kick: kick ?? 'it moves the most', more: Math.max(0, (total ?? m.lines.length) - m.lines.length) };
}

/** Work to start and work that stopped. */
function unstick(f: ProgramFacts, m: MovesIn): Move[] {
  const out: Move[] = [];
  const part = (p: string): string | undefined => (m.program ? `/program/${encodeURIComponent(m.program)}?part=${p}` : undefined);
  const see = (label: string, p: string): MoveAct[] => {
    const href = part(p);
    return href ? [{ kind: 'link', label, href }] : [];
  };
  // What a person starts is the whole epic (VAN-3164 point 3); one that needs other work first still names the item that can start.
  const paused = f.next.flatMap((s): { readonly at: ItemLine; readonly whole?: NonNullable<typeof s.start> }[] => {
    if (s.running || !s.next) return [];
    return s.top && s.start && !s.start.needs.length ? [{ at: { ...s.start.first, key: s.top, title: s.stream.slice(s.top.length + 1) }, whole: s.start }] : [{ at: s.next }];
  });
  if (paused.length) {
    const rows = paused.map((x) => x.at);
    const [one] = paused as [(typeof paused)[number]];
    const away = elsewhere(rows, m.slug);
    const building = f.next.filter((s) => s.running).length;
    const first = one.whole ? `${one.whole.behind ? `${plural(one.whole.behind, 'part')} ${are(one.whole.behind, 'waits', 'wait')} behind it. ` : ''}${one.whole.parts > 1 ? `It begins with ${one.whole.first.key}.` : 'Nothing is in its way.'}` : 'It is first in line in its epic.';
    out.push(
      make({
        id: 'paused',
        lane: 'do',
        weight: 100 + paused.length,
        title: paused.length > 1 ? `Start ${paused.length} paused epics` : one.whole ? `Start ${one.at.key}, ${plural(one.whole.parts, 'part')}` : `Start ${one.at.key}, next in its epic`,
        why: `${building ? `${plural(building, 'epic')} ${are(building)} building. ` : 'Nothing is building now. '}${paused.length === 1 ? first : 'Each is first in line in its own program.'}`,
        kick: 'it moves the most',
        story: building ? `${plural(paused.length, 'epic')} ${are(paused.length)} paused` : 'nothing is building now',
        lines: linesOf(rows),
        total: paused.length,
        acts: away || m.press?.reads
          ? [{ kind: 'chief', label: 'Ask its lead', ask: `Ask the people who lead the work in ${keysText(rows.map((r) => r.key))} to start it, and tell me what keeps it from moving.`, primary: true }]
          : [{ kind: 'start', label: `${m.press ? 'Ask to start' : 'Start'} ${rows.length === 1 ? one.at.key : `all ${rows.length}`}`, keys: rows.map((r) => r.key), primary: true }, { kind: 'link', label: 'Pick which', href: '/orchestrate' }],
      }),
    );
  }
  const risky = f.milestones.rows.filter((x) => x.atRisk);
  if (risky.length)
    out.push(make({ id: 'milestones', lane: 'do', weight: 90, title: `${plural(risky.length, 'milestone')} ${are(risky.length)} at risk`, why: 'The forecast says each lands after its date.', story: `${plural(risky.length, 'milestone')} ${are(risky.length)} at risk`, lines: linesOf(risky, (x) => (x.date ? `due ${shortDay(x.date, m.today)}` : undefined)), acts: see('See the path', 'critical-path') }));
  const waiting = m.started.rows.filter((o) => o.started?.yours);
  if (waiting.length)
    out.push(
      make({
        id: 'started',
        lane: 'do',
        weight: 75,
        title: `${plural(waiting.length, 'started item')} ${are(waiting.length, 'waits', 'wait')} on you or your machine`,
        why: 'Each was started, and nothing moves on it until someone picks it up.',
        story: `${plural(waiting.length, 'started item')} ${are(waiting.length, 'waits', 'wait')} on you`,
        lines: waiting.slice(0, MOVE_LINES).map((o) => ({ key: o.key, title: o.title, href: o.href })),
        total: waiting.length,
        acts: [{ kind: 'link', label: 'Open Orchestrate', href: '/orchestrate' }],
      }),
    );
  if (f.overdue.total)
    out.push(
      make({
        id: 'overdue',
        lane: 'do',
        weight: 70,
        title: `${plural(f.overdue.total, 'item')} ${are(f.overdue.total)} past due`,
        story: `${plural(f.overdue.total, 'item')} ${are(f.overdue.total)} past due`,
        lines: linesOf(f.overdue.rows),
        total: f.overdue.total,
        acts: [...see(`See ${them(f.overdue.total)}`, 'late'), { kind: 'chief', label: 'Set new dates', ask: `These items are past due: ${keysText(f.overdue.rows.map((r) => r.key))}. Help me set a new date for each, or close the ones nobody needs.` }],
      }),
    );
  if (m.review)
    out.push(make({ id: 'review', lane: 'do', weight: 65, title: `${plural(m.review.n, 'item')} ${are(m.review.n, 'waits', 'wait')} in review`, why: 'Reviewed as one set, they move together.', story: `${plural(m.review.n, 'item')} ${are(m.review.n, 'waits', 'wait')} in review`, lines: m.review.keys.slice(0, MOVE_LINES).map((k) => ({ key: k, title: '' })), total: m.review.n, acts: [{ kind: 'chief', label: `Review ${them(m.review.n)}`, ask: m.review.ask }] }));
  if (f.waits.total)
    out.push(make({ id: 'waits', lane: 'do', weight: 60, title: `${plural(f.waits.total, 'item')} ${are(f.waits.total, 'waits', 'wait')} on something else`, why: 'Each stays put until what it waits on moves.', story: `${plural(f.waits.total, 'item')} ${are(f.waits.total, 'waits', 'wait')}`, lines: linesOf(f.waits.rows), total: f.waits.total, acts: see('See what they wait on', 'waits') }));
  if (f.aging.total) {
    const stale = f.aging.total;
    out.push(
      make({
        id: 'aging',
        lane: 'do',
        weight: 55,
        title: `${plural(stale, 'item')} in progress ${stale === 1 ? 'has' : 'have'} not moved in two weeks`,
        ...(m.mirrored ? { why: 'Their owners change them in the tracker they come from.' } : {}),
        story: m.mirrored ? 'most of its work has stalled' : `${plural(stale, 'item')} ${stale === 1 ? 'has' : 'have'} stalled`,
        lines: linesOf(f.aging.rows),
        total: stale,
        acts: [{ kind: 'chief', label: 'Ask each owner', ask: `These items have not moved in two weeks: ${keysText(f.aging.rows.map((r) => r.key))}. Ask each owner what keeps it from moving, and whether it should close.` }, ...see(`See ${them(stale)}`, 'late')],
      }),
    );
  }
  const behind = m.pace?.rows.filter((g) => g.behind) ?? [];
  if (m.pace && behind.length)
    out.push(
      make({
        id: 'goals',
        lane: 'do',
        weight: 50,
        title: `${behind.length} of ${plural(m.pace.rows.length, 'goal')} ${are(behind.length)} behind, ${plural(m.pace.daysLeft, 'day')} left in ${m.pace.year}`,
        story: `${behind.length} of ${plural(m.pace.rows.length, 'goal')} ${are(behind.length)} behind`,
        lines: behind.slice(0, MOVE_LINES).map((g) => ({ key: g.key, title: g.title, href: g.href, note: `${Math.round(g.progress * 100)}%` })),
        total: behind.length,
        acts: [{ kind: 'link', label: 'Goals', href: `${m.href}/goals?year=${m.pace.year}` }],
      }),
    );
  return out;
}

/** Rulings, questions, and what waits to be weighed. */
function decide(m: MovesIn): Move[] {
  const out: Move[] = [];
  const f = m.facts;
  if (m.rulingTotal) {
    const n = m.rulingTotal;
    const oldest = [...m.ruling].sort((a, b) => a.on.localeCompare(b.on))[0]!;
    out.push(
      make({
        id: 'ruling',
        lane: 'decide',
        weight: 80 + n,
        title: `${plural(n, 'decision')} ${are(n, 'waits', 'wait')} on your ruling`,
        why: `The oldest waits since ${shortDay(oldest.on, m.today)}.`,
        kick: 'they wait on you alone',
        story: `${plural(n, 'decision')} ${are(n, 'waits', 'wait')} on you`,
        lines: m.ruling.slice(0, MOVE_LINES).map((r) => ({ key: r.ref, title: r.title, href: r.href, note: `since ${shortDay(r.on, m.today)}` })),
        total: n,
        acts: [{ kind: 'link', label: 'Rule the oldest first', href: oldest.href, primary: true }, { kind: 'link', label: 'Records', href: `${m.href}/records` }],
      }),
    );
  }
  if (f?.asks.total)
    out.push(make({ id: 'asks', lane: 'decide', weight: 65, title: `${plural(f.asks.total, 'question')} ${are(f.asks.total, 'waits', 'wait')} on an answer`, why: `The work ${f.asks.total === 1 ? 'it is' : 'they are'} on stops until someone answers.`, story: `${plural(f.asks.total, 'question')} ${are(f.asks.total, 'waits', 'wait')}`, lines: linesOf(f.asks.rows, (r) => (r.asks ? `asks: ${r.asks}` : r.note)), total: f.asks.total, acts: [{ kind: 'link', label: f.asks.total === 1 ? 'Answer it in the Inbox' : 'Answer them in the Inbox', href: '/inbox?tab=answer' }] }));
  const exposed = f?.risks.rows.filter((r) => (r.exposure ?? 0) >= HIGH_EXPOSURE) ?? [];
  if (exposed.length)
    out.push(make({ id: 'risks', lane: 'decide', weight: 62, title: `${plural(exposed.length, 'risk')} ${are(exposed.length)} highly exposed`, why: `Each scores ${HIGH_EXPOSURE} or more of 25.`, story: `${plural(exposed.length, 'risk')} ${are(exposed.length)} highly exposed`, lines: exposed.slice(0, MOVE_LINES).map((r) => ({ key: r.key, title: r.title, note: `exposure ${r.exposure}` })), acts: [{ kind: 'chief', label: 'Plan a response', ask: `These risks are highly exposed: ${keysText(exposed.map((r) => r.key))}. Help me decide how to answer each.` }] }));
  if (f?.proposals.total)
    out.push(make({ id: 'proposals', lane: 'decide', weight: 45, title: `${plural(f.proposals.total, 'proposal')} ${are(f.proposals.total, 'waits', 'wait')} to be accepted or declined`, story: `${plural(f.proposals.total, 'proposal')} ${are(f.proposals.total, 'waits', 'wait')}`, lines: linesOf(f.proposals.rows), total: f.proposals.total, acts: [{ kind: 'chief', label: `Weigh ${them(f.proposals.total)}`, ask: `These proposals wait to be accepted or declined: ${keysText(f.proposals.rows.map((r) => r.key))}. Weigh each against the program's lines with me.` }] }));
  const year = Number(m.today.slice(0, 4));
  const left = m.pace?.daysLeft ?? Math.round((Date.parse(`${year}-12-31`) - Date.parse(m.today)) / 86_400_000);
  if (m.goals.keeps && !m.goals.nextYear && left <= GOALS_AHEAD)
    out.push(make({ id: 'goals-ahead', lane: 'decide', weight: 40, title: `${m.name} has no goals for ${year + 1}`, why: `${plural(left, 'day')} left in ${year}. Goals let the hub say whether ${m.name} is ahead or behind.`, story: `no goals are set for ${year + 1}`, lines: [], acts: [{ kind: 'sprout', label: 'Set them with Sprout', ask: `Help me set ${m.name}'s goals for ${year + 1}, from what it did in ${year} and what its roadmap holds.` }] }));
  return out;
}

/** What to tidy, each in one batch. */
function tidy(f: ProgramFacts, m: MovesIn): Move[] {
  const out: Move[] = [];
  const part = (p: string, label: string): MoveAct[] => (m.program ? [{ kind: 'link', label, href: `/program/${encodeURIComponent(m.program)}?part=${p}` }] : []);
  if (f.requests.total)
    out.push(make({ id: 'requests', lane: 'tidy', weight: 35, title: `${plural(f.requests.total, 'request')} ${are(f.requests.total, 'waits', 'wait')} to be sorted`, story: `${plural(f.requests.total, 'request')} ${are(f.requests.total, 'waits', 'wait')}`, lines: f.requests.rows.slice(0, MOVE_LINES).map((r) => ({ key: r.key, title: r.title, note: `since ${shortDay(r.asked.slice(0, 10), m.today)}` })), total: f.requests.total, acts: [{ kind: 'chief', label: `Sort ${them(f.requests.total)}`, ask: `Help me sort these new requests: ${keysText(f.requests.rows.map((r) => r.key))}.` }, ...part('requests', `See ${them(f.requests.total)}`)] }));
  if (f.stray.total)
    out.push(make({ id: 'stray', lane: 'tidy', weight: 25, title: `${plural(f.stray.total, 'open item')} ${are(f.stray.total, 'sits', 'sit')} under no open epic`, why: 'No lineup reaches them, so nothing says when they come up.', story: `${plural(f.stray.total, 'item')} ${are(f.stray.total, 'sits', 'sit')} outside the roadmap`, lines: linesOf(f.stray.rows), total: f.stray.total, acts: [{ kind: 'chief', label: `Place ${them(f.stray.total)}`, ask: `These open items sit under no open epic: ${keysText(f.stray.rows.map((r) => r.key))}. Put each under the epic it serves, or close it.` }] }));
  if (f.orphan.total)
    out.push(make({ id: 'orphan', lane: 'tidy', weight: 22, title: `${plural(f.orphan.total, 'released item')} ${f.orphan.total === 1 ? 'has' : 'have'} no next turn`, why: 'Nobody is on them, so nothing will move them to done.', story: `${plural(f.orphan.total, 'item')} ${are(f.orphan.total, 'waits', 'wait')} for an owner`, lines: linesOf(f.orphan.rows), total: f.orphan.total, acts: part('orphan', `See ${them(f.orphan.total)}`) }));
  if (f.unproven.total)
    out.push(make({ id: 'unproven', lane: 'tidy', weight: 20, title: `${plural(f.unproven.total, 'item')} ${are(f.unproven.total, 'waits', 'wait')} on proof`, why: 'Each is done on a person’s word, and the proof it names has not certified it.', story: `${plural(f.unproven.total, 'item')} ${are(f.unproven.total, 'waits', 'wait')} on proof`, lines: linesOf(f.unproven.rows), total: f.unproven.total, acts: part('unproven', `See ${them(f.unproven.total)}`) }));
  if (f.insights.total)
    out.push(make({ id: 'insights', lane: 'tidy', weight: 18, title: `${plural(f.insights.total, 'insight')} ${are(f.insights.total, 'waits', 'wait')} to be acted on`, story: `${plural(f.insights.total, 'insight')} ${are(f.insights.total, 'waits', 'wait')}`, lines: f.insights.rows.slice(0, MOVE_LINES).map((r) => ({ key: r.key, title: r.title, note: r.severity })), total: f.insights.total, acts: [{ kind: 'chief', label: `Work ${them(f.insights.total)}`, ask: `Work these insights with me, the most severe first: ${keysText(f.insights.rows.map((r) => r.key))}.` }, ...part('insights', `See ${them(f.insights.total)}`)] }));
  return out;
}

/** A space that keeps work but no roadmap: nothing here says what comes next. */
function roadmapMove(m: MovesIn): Move {
  return {
    id: 'roadmap',
    lane: 'do',
    weight: 95,
    title: `Give ${m.name} a roadmap`,
    why: `Sprout drafts one from what ${m.name}'s work and documents already hold. You approve each line before it is saved.`,
    kick: 'nothing here says what comes next',
    story: 'nothing says what comes next',
    lines: [],
    more: 0,
    acts: [{ kind: 'sprout', label: 'Draft it with Sprout', ask: `Draft a roadmap for ${m.name}: its epics, each with a goal and when it is planned (Now, Next, or Later), from the work it holds and its documents. Show me each line before you save it.`, primary: true }],
  };
}

/** The ways to start something new here. */
function startActs(m: MovesIn): MoveAct[] {
  return [
    ...(m.holds.work ? [{ kind: 'create' as const, label: 'File work', form: 'item' as const }] : []),
    ...(m.holds.roadmap ? [{ kind: 'sprout' as const, label: 'Shape an epic with Sprout', ask: `Help me shape a new epic for ${m.name}: its goal, its parts, and its size.` }] : []),
    ...(m.holds.records ? [{ kind: 'create' as const, label: 'Write a decision', form: 'record' as const }] : []),
    ...(m.holds.roadmap ? [{ kind: 'link' as const, label: 'Hand out work in Orchestrate', href: '/orchestrate' }] : []),
    { kind: 'sprout', label: 'Write a doc with Sprout', ask: `Help me write a document for ${m.name}.` },
  ];
}

/** Every move the space's facts call for, the highest first, and the one that leads. */
export function spaceMoves(m: MovesIn): SpaceMoves {
  const f = m.facts;
  const all = [...(f ? unstick(f, m) : []), ...decide(m), ...(f ? tidy(f, m) : [])];
  if (f && !m.lined && (m.holds.work || m.mirrored) && !m.holds.roadmap) all.push(roadmapMove(m));
  const ranked = all.sort((a, b) => b.weight - a.weight);
  const lead = ranked[0];
  const rest = ranked.slice(1);
  return { ...(lead ? { lead } : {}), lanes: { do: rest.filter((x) => x.lane === 'do'), decide: rest.filter((x) => x.lane === 'decide'), tidy: rest.filter((x) => x.lane === 'tidy') }, start: startActs(m) };
}

/** The story the hub drafts: what goes well, then what the lead move would change. */
export function headline(m: Pick<MovesIn, 'shipped' | 'mirrored' | 'holds'>, lead: Move | undefined, grade: Grade | undefined): string {
  const good = m.shipped >= 20 ? 'Shipping fast' : m.shipped ? `${plural(m.shipped, 'item')} shipped in two weeks` : '';
  if (m.mirrored) return `Quiet here. The work runs in another tracker${lead ? `, and ${lead.story}` : ''}.`;
  if (!lead || grade === 'on track') return good ? `${good}, and on track.` : 'Quiet here, and nothing waits.';
  const bad = lead.story;
  return good ? `${good}, but ${bad}.` : `${bad.charAt(0).toUpperCase()}${bad.slice(1)}.`;
}

/** The few counts under the story, the worst last, at most four; `f` is the program read of the whole tree under the space, which its health grades. */
export function whyChips(m: MovesIn, moves: SpaceMoves, f = m.facts): WhyChip[] {
  const out: WhyChip[] = [{ text: `${m.shipped} shipped in two weeks` }];
  if (f) {
    const building = f.next.filter((s) => s.running).length;
    if (f.next.length) out.push({ text: `${building} of ${plural(f.next.length, 'epic')} building`, ...(building ? {} : { tone: 'off' as const }) });
    if (f.overdue.total) out.push({ text: `${plural(f.overdue.total, 'item')} past due`, tone: 'off' });
    if (f.aging.total) out.push({ text: `${f.aging.total} with no move in two weeks`, tone: 'risk' });
  }
  if (m.rulingTotal) out.push({ text: `${plural(m.rulingTotal, 'decision')} ${are(m.rulingTotal, 'waits', 'wait')} on you`, tone: 'risk' });
  const behind = m.pace?.rows.filter((g) => g.behind).length ?? 0;
  if (m.pace && behind) out.push({ text: `${behind} of ${plural(m.pace.rows.length, 'goal')} behind`, tone: 'risk' });
  if (f && !f.roadmap.length && moves.lead?.id === 'roadmap') out.push({ text: 'No roadmap', tone: 'risk' });
  return out.slice(0, 4);
}
