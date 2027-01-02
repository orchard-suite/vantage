/**
 * The verbs that read (VAN-5001): get, find, changes, describe.
 * An item reads as a card of a fixed size; its notes, history, links, and
 * files are parts read in pages. A list is asked for by field and by page,
 * filled after the access check in its own query, and answers its total.
 */
import { contactsOf, type Contacts } from './contacts.ts';
import { teamsOn, type TeamRow } from './team-shares.ts';
import type { Mover } from './mover.ts';
import { readerOf } from '../authz.ts';
import { staleOfItem, type StaleCard } from './footing-read.ts';
import { TIME_SEEN, timeSeenBy } from './time-seen.ts';
export { eventLine, filesOf, history, linksOf } from './item-pages.ts';
export { notes } from './note-pages.ts';
import { PART_PAGE, underLabels } from './item-pages.ts';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { maybe, type Db } from '../db/db.ts';
import { badRequest, HttpError } from '../http.ts';
import { kindIsNamed, kindNamed, kindNames, kindsIn, onPeopleWork, stateOf, type KindRow } from './kinds.ts';
import { membersOf, moveText, openMoves } from './gate.ts';
import { laneName } from './lanes.ts';
import { resumeOf } from './resume.ts';
import { backOf, wakingOf, type ComesBack } from './waking.ts';
import { findReadable, publicWhere, reachOf, visibleWhere, type Found, type Reach } from './access.ts';
import { linkText } from './links.ts';
import { isWorked, readProof, type Proof } from './worked.ts';
import { NEXT_ROUND, type EventData, type ItemState, type LabelValue, type LinkRel } from './state.ts';
import { daysUnder, proofAtSql, spanFrom, spanSql, type PartDays, type Span } from './dates.ts';
import { isMilestone, rollupOf, type Rollup } from './milestone.ts';
import { goalOf, isGoal, type GoalView } from './goal.ts';
import { clockOf, dayOf, whenText } from '../day.ts';
import { agentLabels } from '../auth/agents.ts';
import { agentsShown, type AgentRef } from '../auth/agents-shown.ts';
import type { AgentShown } from '../auth/agent-shown.ts';
import { RUN_GONE_SQL } from './liveness.ts';
import { delegationText, ownerLabels } from './owner.ts';
import { publicView, type PublicView } from './public-view.ts';
import { publicChanges, publicRow } from './public-rows.ts';
import { itemWhere, type FindQuery } from './where.ts';
import { typedPage } from './typed.ts';
import { countsOf, type Count } from './counts.ts';

export type { FindQuery } from './where.ts';
import { dueOf, type Due } from './due.ts';
import { DELEGATIONS } from './standing.ts';
import { isProposal, proposalView, type ProposalView } from './proposal.ts';
import { exposureOf, exposureText, isRequest, isRisk } from './risk.ts';
import { askedFor, requestWork, type AskedWork } from './request-status.ts';
import { isOpen } from './request-types.ts';
import { sitedOf, type Sited } from '../catalog/features.ts';
import { isWork } from './proof-close.ts';
import { STAGE_WORDS, type WorkBehind } from './work-behind.ts';
import { filingOf } from './came-in.ts'; import type { Filing } from './came-words.ts';
import { cardForecast, type Outlook } from '../forecast/read.ts';
import { moneyOf, type MoneyView } from '../money/outcome.ts';
import { isInsight } from '../insights/insight.ts';
import { unreadableLines } from './tickets.ts';
import { relatedOf, type Related } from './related.ts';
import { mirrorFields, mirroredSource, type ItemSource, type MirrorFields } from './mirrored.ts';
import type { Grade } from './grade.ts';
import { hasFact, READINESS } from './facts.ts';
import { unmadeList } from './projects.ts';
import { horizonSql, READINESS_SQL } from './item-facts.ts';
import { releaseField, releaseUnder, showcaseLine } from './showcase-rules.ts';
import { orderOf } from './list-order.ts';
import type { Blank } from './look-shape.ts';
import { queueFacts, requestCard, type QueueFact, type TargetLine } from './request-queue.ts';
import { actingText, askText, bodyOf, itemTurn, moverLine, people, type Talking, type Working } from './item-turn.ts';
import { oneByOne } from './turn-reads.ts';
export { actingText, bodyOf, people, type Working } from './item-turn.ts';
import { jobsForAsker, type JobForAsker } from '../jobs/answers.ts';
import { suggestedOf } from './suggest.ts';
import { alignedLine, alignmentOn } from './align.ts';
import type { Criterion } from './criteria.ts';
import { planOfItem, type PlanReady } from './plan-ready.ts';
import { planPlace, type PlanPlace } from './plans.ts';
import { codeAt, namesProof, type CodeAt } from './proof-reach.ts';
import { feedBound } from './feed.ts';
import { releaseName } from './commit-target.ts';
import { workspaceById } from '../workspace-by-id.ts';
import { keptOut } from './masked.ts';

export interface Card {
  readonly key: string;
  readonly kind: string; readonly kindName: string;
  readonly title: string;
  readonly state: string; readonly stateText: string;
  readonly class: ItemState['class'];
  /** The work a request waits on (VAN-3211): while it lives, that work carries the request, and nobody holds it. */ readonly behind?: WorkBehind;
  readonly since: string;
  /** The day it was filed. */
  readonly filed: string;
  readonly asker: string | null;
  /** On the base for people's work, its owner is its assignee and its asker its reporter, in those words on every surface (VAN-3154). */
  readonly trackerWords?: true;
  /** For a request, or an item someone other than the reader filed: how it came in, and how its asker stands in its space now (VAN-5039). */
  readonly filing?: Filing;
  /** The lane of its space's askers a request is in, worked out now, and the one work took from the request it came from (VAN-3155). */
  readonly lane?: string;
  /** For a request whose lane promises something: each target, and how it stands now (VAN-3155 point 16). */
  readonly targets?: readonly TargetLine[];
  /** For a request that needs a look: what its type asks and its words did not say (VAN-3163). */
  readonly look?: readonly Blank[];
  /** On a piece of work: everyone who asked for it, through each request it is the work of (VAN-3211). */
  readonly askedBy?: AskedWork;
  /** For a request: who else asked for it, after its first asker (VAN-3155). */ readonly askers?: readonly string[];
  /** Where it sits in the product: the features and the domain its labels name, by name where the catalog answers (VAN-3211). */
  readonly sited?: Sited;
  /** Who answers for it: a person's email, or team:<slug> (VAN-3024). */
  readonly owner: string | null; /** The scope it serves; its workspace's when it names none. */
  readonly scope: string | null;
  /** Who it is delegated to, and by whom. */
  readonly delegated?: string;
  readonly holders: readonly string[];
  /** The people who watch it (VAN-6001). */
  readonly watchers: readonly string[];
  /** Whether the caller watches it. */
  readonly watching: boolean;
  /** For a request (VAN-3155): kept to its asker and the team, rather than open to everyone who may file in its space. */
  readonly private?: boolean;
  readonly labels: Readonly<Record<string, LabelValue>>;
  /** A customer's contact details, by the name its tracker gives each, while its space may hold them (VAN-3155); no public view and no search has them. */
  readonly contacts?: Contacts;
  /** Its tags (VAN-3219), from its space's list. */
  readonly tags: readonly string[]; /** The share of it each team was given, in percent by scope, and each team on it with what it spent (VAN-3050). */ readonly shares: ItemState['shares']; readonly teams?: readonly TeamRow[];
  readonly ref: string | null;
  /** The tracker ticket it came from (VAN-3076), and whether a live mirror still writes it. */
  readonly source?: ItemSource;
  /** While its workspace mirrors a tracker: where it is kept, that it is read-only here, and where to change it (VAN-3076). */
  readonly mirrored?: MirrorFields;
  readonly revision: string | null;
  readonly parent: string | null;
  readonly counts: { readonly notes: number; readonly files: number; readonly links: number; readonly events: number };
  /** How many values shaped like a secret the hub masked in it (VANW-909), and in `secrets`, what it kept out and what to do about it. */
  readonly masked?: number; readonly secrets?: string;
  /** The moves open to this caller now, each as `label → state (needs …)`. */
  readonly moves: readonly string[];
  /** The item's version: the position of its last event. */
  readonly version: number;
  readonly hasBody: boolean;
  /** For a kind the hub moves from its proof: what the proof says, and how old it is. */
  readonly proof?: string;
  /** Where its proof only shows (VAN-3170): how far its code got. */ readonly code?: CodeAt;
  /** The day a person attested the work was done, on the move into its state (VAN-3038); never proof. */
  readonly attested?: string;
  /** For a done item: how sure it is, proven, approved, or attested (VAN-3079). */
  readonly grade?: Grade;
  /** Done on a person's word, and the proof it names has not certified it yet (VAN-3079). */
  readonly awaitsProof?: boolean;
  /** For a done item: the newest release that carries its work, which another hub's connector reads (VAN-3155). */
  readonly release?: { readonly repository: string; readonly tag: string };
  /** Its showcase (VAN-3143): the page made for it with its link, that it gets none and why, or that one is due. */
  readonly showcase?: string;
  /** The criteria of its Done when, each with the tick that met it (VAN-0007); absent for a body with none. */
  readonly criteria?: readonly Criterion[];
  /** Where its plan is approved: whether the plan is ready, what it lacks, and who wrote it (VAN-5043). */
  readonly plan?: PlanReady;
  /** The plan it is in (VAN-3211), a set of work in a person's order, and its place there. */
  readonly inPlan?: PlanPlace;
  /** What moved under an approved item since its approval (VAN-3111), each named with its link; absent while nothing did. */
  readonly stale?: StaleCard;
  /** Delivery that failed on a stage's evidence and sent it back (VAN-3064). */ readonly failed?: NonNullable<ItemState['failed']>;
  /** The live run: which agent works it, for whom, until when, while the claim holds. */
  readonly claim?: string;
  /** For an open item: whose move it is now (VAN-3129). */
  readonly turn?: string;
  /** For an open item: each question and step that waits on a person, whole (askText). */ readonly asks?: readonly string[];
  /** Who moves next, by the one fold, and since when (ORC-4026), as a line and as the fold names it. */
  readonly mover?: string;
  readonly moving?: Mover;
  /** For an item with a suggestion that stands: the values proposed for a move, in one line (VANR-391). */
  readonly suggested?: string;
  /** On an open request: the jobs that already do what it asks, as each stands for its first asker (VAN-3155 point 20). */
  readonly jobs?: readonly JobForAsker[];
  /** For an item weighed against its program's lines: the verdict, who wrote it, and whether it still stands (VAN-3151). */
  readonly aligned?: string;
  /** The same run for its page: who works it, the instant the claim ends, and, for a run whose bridge beats (VAN-3080), when it was last heard. */
  readonly working?: Working;
  /** The conversations that work it now, such as Sprout on its step (VAN-5085). */ readonly talking?: readonly Talking[];
  /** After a run ended unfinished: the agent it is held for, and until when (VAN-3080). */
  readonly resume?: { readonly agent: string; readonly shown: AgentShown; readonly until: string }; /** An agent is on its way back to it, and `mine` when the reader's own answer brought it. */ readonly waking?: { readonly mine: boolean; readonly answer: boolean; readonly away?: true };
  /** Its agent comes back by itself once what it waits on ends. */ readonly back?: ComesBack;
  readonly runs: number;
  /** For a parent: the span its parts give it, from the earliest start to the latest end. */
  readonly span?: Span;
  /** For a parent: the earliest day a part that waits on the date starts, and the latest day a part is due (VAN-3140). */
  readonly partDays?: PartDays;
  /** For a milestone: what links toward it, rolled up. */
  readonly milestone?: Rollup;
  /** The day it is owed, when it names one, and whether it is overdue or due soon today (VAN-3140). */
  readonly due?: Due;
  /** For a proposal: its changes read against the plan now (VAN-3028). */
  readonly proposal?: ProposalView;
  /** For a risk: likelihood times impact, in words (VAN-3029). */
  readonly exposure?: string;
  /** For a goal: its progress, measure, children by weight, what works toward it, and its weights (VAN-3085). */
  readonly goal?: GoalView;
  /** For open work and an open milestone: when it will finish, as a range from measured flow (VAN-3030). */
  readonly forecast?: string;
  /** For open work: the forecast's dates, where they come from, and what it waits on, for its page. */
  readonly outlook?: Outlook;
  /** For an outcome with a budget on it or under it, to a reader of numbers about people there: budget, spend, and forecast (VAN-0007). */
  readonly money?: MoneyView;
  /** The outside tickets it waits on or is proven by that their connector cannot read, one line each; such a wait stays held. */
  readonly unreadable?: readonly string[];
  /** Its parent chain, a page of its parts, and its links both ways (VAN-5011). */
  readonly related: Related;
}

/** A worked item's proof line, as its card and every list say it. */
export async function proofLine(db: Db, item: Pick<ItemState, 'id' | 'links'>, request = false): Promise<string> {
  const proof = await readProof(db, item, request, true);
  return proofText(proof, releaseUnder(proof.release));
}

/** A worked item's proof in one line: its pieces by state, the newest release under it, and the age of the newest. */
export function proofText(p: Proof, release: ReturnType<typeof releaseUnder> = null): string {
  if (!p.items.length && !p.boxes.length && !p.commits.length && !p.verified.length) return 'none named; once it is reported done it stands on your word (attested), and nothing certifies it; name parts or proof for proof to certify it';
  const byClass = (c: string): number => p.items.filter((i) => i.class === c).length;
  const parts = p.items.length ? `${p.items.length} item${p.items.length === 1 ? '' : 's'} (${[['done', 'done'], ['in-progress', 'under way'], ['not-started', 'not started'], ['parked', 'parked']].flatMap(([c, w]) => (byClass(c!) ? [`${byClass(c!)} ${w}`] : [])).join(', ')})` : '';
  const seen = p.boxes.filter((b) => b.seen === true).length;
  const unread = p.boxes.filter((b) => b.seen === 'unread').length;
  const boxes = p.boxes.length ? `${p.boxes.length} box${p.boxes.length === 1 ? '' : 'es'} (${seen} seen${unread ? `, ${unread} bound to nothing a connector reads` : ''})` : '';
  const carried = p.releases.filter((r) => p.commits.some((c) => c.repository === r.repository && c.sha === r.sha));
  const released = p.commits.filter((c) => carried.some((r) => r.repository === c.repository && r.sha === c.sha)).length;
  const commits = p.commits.length ? `${p.commits.length} commit${p.commits.length === 1 ? '' : 's'} landed${carried.length ? `, ${released === p.commits.length ? 'all' : released} released` : ''}` : '';
  // The release a showcase of it names: the newest that carries its own work or a piece's.
  const under = release ? `newest release ${releaseName(release)}` : '';
  const verified = p.verified.length ? `${p.verified.length} pipeline${p.verified.length === 1 ? '' : 's'} passed release-damnit verify` : '';
  return `${[parts, boxes, commits, under, verified].filter(Boolean).join(', ')}; newest ${p.at ? dayOf(p.at) : 'never'}`;
}

/** An attested day in the words every surface uses for it (VAN-3038). */
export const attestedText = (day: string): string => `done on ${day}, attested`;

/** One item's card; `parts` caps the parts it lists, a page by default. */
export async function cardOf(ctx: AppContext, p: Principal, f: Found, parts: number = PART_PAGE): Promise<Card> {
  const { item, kind } = f;
  const def = kind.definition;
  const parentId = item.links.find((l) => l.rel === 'part-of')?.target;
  // Every read the card makes is asked at once, so the loader sends what it can together (VAN-3123 point 6).
  const [who, members, { span, partDays }, delegated, scope, forecast, unreadable, related, source, { turn, parts: said }, plan, inPlan, showcased, behind, askedBy, sited, filing, lane, parent, proof, release, awaitsProof, stale, suggested, alignment, resume, waking, back, money, owed, contacts] = await Promise.all([
    people(ctx, [...item.watchers, ...item.askers]),
    membersOf(ctx.db, item.orgId, def),
    daysUnder(ctx.db, item.id),
    delegationText(ctx.db, item),
    item.scope ?? workspaceById(ctx.db, item.workspaceId).then((w) => w?.scope ?? null),
    cardForecast(ctx, p, item, def),
    unreadableLines(ctx.db, item),
    relatedOf(ctx, p, f, parts),
    mirroredSource(ctx.db, item),
    itemTurn(ctx, item, def, oneByOne(ctx, p)),
    planOfItem(ctx, def, item),
    planPlace(ctx, p, item),
    item.class === 'done' || item.showcase ? showcaseLine(ctx.db, ctx.config.PUBLIC_URL, item) : undefined,
    requestWork(ctx, p, def, item),
    isWork(def) ? askedFor(ctx, p, item) : undefined,
    sitedOf(ctx, p, item.labels),
    filingOf(ctx, f),
    isRequest(def) || item.links.some((l) => l.rel === 'came-from') ? laneName(ctx.db, item.id) : undefined,
    parentId ? linkText(ctx, 'part-of', parentId) : null,
    (isWorked(def) || namesProof(def, item)) && !isInsight(def) ? proofLine(ctx.db, item, isRequest(def)) : undefined,
    item.class === 'done' ? releaseField(ctx.db, item.id, isRequest(def)) : {},
    item.grade && item.grade !== 'proven' ? hasFact(ctx.db, item.id, 'unproven') : false,
    staleOfItem(ctx, p, item),
    suggestedOf(ctx.dbRead, item),
    alignmentOn(ctx.dbRead, item),
    resumeOf(ctx, item),
    wakingOf(ctx, item),
    backOf(ctx, item, f.caller.userId),
    moneyOf(ctx, p, item, def),
    requestCard(ctx.db, def, item),
    contactsOf(ctx.db, item.id),
  ]);
  const { owner, asker, holders, claim, criteria, talking } = said;
  const open = openMoves(def, item, f.caller, members);
  const [mover, milestone, goal, proposal, out, teams, jobs] = await Promise.all([
    turn ? moverLine(ctx, turn.mover) : undefined,
    isMilestone(def) ? rollupOf(ctx.db, item, forecast.range) : undefined,
    isGoal(def) ? goalOf(ctx, p, item) : undefined,
    isProposal(def) ? bodyOf(ctx, item).then((body) => proposalView(ctx, p, item, body)) : undefined,
    source || isRequest(def) ? keptOut(ctx.db, item.id) : undefined, forecast.outlook?.teams || Object.keys(item.shares).length || related.partsTotal ? teamsOn(ctx, item, forecast.outlook?.teams ?? []) : undefined,
    isRequest(def) ? bodyOf(ctx, item).then((body) => jobsForAsker(ctx, p, f, body, open)) : [],
  ]);
  return {
    key: item.key,
    kind: kind.address,
    kindName: kind.name,
    title: item.title,
    state: item.state,
    // A request that waits on its work reads that work's stage (VAN-3211).
    stateText: behind?.stage ? STAGE_WORDS[behind.stage] : (stateOf(def, item.state)?.text ?? item.state),
    class: item.class,
    ...(behind ? { behind } : {}),
    ...(askedBy ? { askedBy } : {}),
    ...(sited ? { sited } : {}),
    since: dayOf(item.stateSince),
    filed: dayOf(item.createdAt),
    asker,
    ...(item.askers.length ? { askers: item.askers.map((a) => who.get(a) ?? 'a person') } : {}),
    ...(onPeopleWork(def) ? { trackerWords: true as const } : {}),
    ...(filing ? { filing } : {}),
    ...(lane ? { lane } : {}),
    ...owed,
    ...(isRequest(def) ? { private: !isOpen(def, item) } : {}),
    owner,
    scope,
    ...(delegated ? { delegated } : {}),
    holders,
    watchers: item.watchers.map((w) => who.get(w) ?? 'a person'),
    watching: item.watchers.includes(f.caller.userId),
    labels: item.labels, ...(contacts ? { contacts } : {}),
    tags: item.tags, shares: item.shares, ...(teams ? { teams } : {}),
    ref: item.ref,
    ...(source ? { source } : {}),
    ...(mirrorFields(source) ? { mirrored: mirrorFields(source)! } : {}),
    revision: item.revision,
    parent,
    counts: { notes: item.notes, files: item.files, links: item.links.length, events: item.events },
    ...(out ?? {}),
    moves: open.map(moveText),
    version: item.position,
    hasBody: !def.owner,
    ...(proof !== undefined ? { proof: `${proof}${item.attested ? `; ${attestedText(item.attested)}` : ''}` } : {}),
    ...(item.attested ? { attested: item.attested } : {}), ...codeAt(def, item),
    ...(item.grade ? { grade: item.grade } : {}),
    ...release,
    ...(awaitsProof ? { awaitsProof: true } : {}),
    ...(showcased ? { showcase: showcased } : {}),
    ...criteria,
    ...(plan ? { plan } : {}),
    ...(inPlan ? { inPlan } : {}),
    ...stale,
    ...(item.failed ? { failed: item.failed } : {}),
    ...claim, ...talking,
    ...(turn ? { turn: turn.text, mover: mover!, moving: turn.mover } : {}),
    ...(item.class !== 'done' && item.questions.length ? { asks: item.questions.map(askText) } : {}),
    ...suggested,
    ...(jobs.length ? { jobs } : {}),
    ...alignedLine(item.key, alignment),
    ...resume, ...(waking ? { waking: { mine: waking.answeredBy === f.caller.userId, answer: !!waking.answeredBy, ...(waking.away ? { away: true as const } : {}) } } : {}), ...(back ? { back } : {}),
    runs: item.runs,
    ...(span ? { span } : {}),
    ...(partDays ? { partDays } : {}),
    ...(milestone ? { milestone } : {}), ...(goal ? { goal } : {}),
    ...(forecast.line ? { forecast: forecast.line } : {}),
    ...(forecast.outlook ? { outlook: forecast.outlook } : {}),
    ...(money ? { money } : {}),
    ...(unreadable.length ? { unreadable } : {}),
    ...withDue(dueOf(item.labels, item.class, dayOf(), ctx.config.DUE_SOON_DAYS)),
    ...(isRisk(def) && exposureText(item.labels) ? { exposure: exposureText(item.labels)! } : {}),
    ...(proposal ? { proposal } : {}),
    related,
  };
}

const withDue = (due: Due | undefined): { due?: Due } => (due ? { due } : {});

/** One or many items by key, as cards. An item the caller holds at `held` answers as unchanged. */
export async function get(ctx: AppContext, p: Principal, refs: readonly string[], held: Readonly<Record<string, number>> = {}): Promise<({ card: Card } | { view: PublicView } | { key: string; unchanged: number } | { key: string; error: string })[]> {
  if (refs.length > 50) throw badRequest('get reads at most 50 items in one call');
  const reach = await reachOf(ctx, p);
  const out: ({ card: Card } | { view: PublicView } | { key: string; unchanged: number } | { key: string; error: string })[] = [];
  for (const ref of refs) {
    try {
      const f = await findReadable(ctx, p, ref, reach);
      if (f.publicly) {
        const view = await publicView(ctx, p, f);
        out.push(held[ref] === view.version ? { key: view.key, unchanged: view.version } : { view });
      } else if (held[ref] === f.item.position) out.push({ key: f.item.key, unchanged: f.item.position });
      else out.push({ card: await cardOf(ctx, p, f) });
    } catch (err) {
      // Only a refusal is an answer about the item; a fault of the hub fails the read.
      if (!(err instanceof HttpError) || err.status >= 500) throw err;
      out.push({ key: ref, error: err.message });
    }
  }
  return out;
}

export interface Row {
  /** Its public view alone is the reader's (VAN-3155): the row says what that says, and no more. */ readonly public?: true;
  readonly key: string;
  /** Its kind (VAN-3144): the kind's address, and its name as a person reads it. */
  readonly kind: string; readonly kindName: string;
  readonly title: string;
  readonly state: string;
  readonly class: ItemState['class'];
  /** The slug of the workspace that holds it, for a link to its page. */
  readonly workspace: string;
  readonly holders: readonly string[];
  /** Who answers for it. */
  readonly owner?: string;
  /** The live run, while a claim holds: which agent works it, for whom, and until when, or `working now` while its bridge beats (VAN-3080). */
  readonly run?: string;
  /** After a run ended unfinished: the agent it is held for to resume, and until when. */
  readonly resume?: string;
  /** Delivery that failed on a stage's evidence (VAN-3064): the board marks it. */ readonly failed?: NonNullable<ItemState['failed']>;
  /** The live run's bridge beats, so it works now and its claim ends with it (VAN-3080). */
  readonly beats?: true;
  /** The agent of the live run, or the one it is held for, by its label; `agentFor` names who the live run's agent works for. */
  readonly agent?: string;
  readonly agentFor?: string;
  /** That agent as a page draws it. */
  readonly agentShown?: AgentShown;
  readonly labels: Readonly<Record<string, LabelValue>>;
  /** Its tags (VAN-3219). */ readonly tags: readonly string[];
  /** The days of its last activity (for an item a tracker brought, the tracker's own last change) and when it was filed, and who filed it, by their address; `asker` is absent when the hub made it. */
  readonly updated: string; readonly created: string; readonly asker?: string;
  /** When the newest of its parts and the items it names as proof last moved; absent when it has none. */
  readonly proofAt?: string;
  /** The day a person attested the work was done (VAN-3038). */
  readonly attested?: string;
  /** For a done item: how sure it is, proven, approved, or attested (VAN-3079). */
  readonly grade?: Grade;
  /** For a parent: the span its parts give it. */
  readonly span?: Span;
  /** For a kind that reads `due`: the day it is owed, and whether it is overdue or due soon. */
  readonly due?: Due;
  /** For a risk: likelihood times impact (VAN-3029). */
  readonly exposure?: number;
  /** For an open request: its lane, whose move it is, and the time its team has left. */
  readonly queue?: QueueFact;
}

export const FIND_LIMIT = 100;

/** Lists or counts the items the caller may see that match. A page never holds a row the caller may not see. */
export async function find(ctx: AppContext, p: Principal, q: FindQuery, r?: Reach): Promise<{ rows: Row[]; total: number; counts?: Record<string, number>; others?: number; facets?: Record<string, Count> }> {
  const reach = r ?? (await reachOf(ctx, p));
  const { where, params, whole } = await itemWhere(ctx, p, q, reach);
  const today = dayOf();
  // Discarded items are read only when the query names them (VAN-3109); every other read is of the items view.
  const table = q.discarded ? 'item_rows' : 'items';
  const from = `from ${table} i join item_kinds k on k.id = i.kind_id where ${where.join(' and ')}`;
  // The order may add values of its own to params; the count reads only the filter's.
  const filtered = [...params];
  const count = async (): Promise<number> => Number((await ctx.dbRead.query<{ n: number }>(`select count(*)::int as n ${from}`, filtered))[0]?.n ?? 0);
  if (q.countsBy?.length) {
    const facets = await countsOf(ctx, from, params, q.countsBy, FIND_LIMIT);
    return { rows: [], total: Object.values(facets)[0]?.total ?? 0, facets };
  }
  if (q.countBy) {
    const { total, counts, others } = (await countsOf(ctx, from, params, [q.countBy], FIND_LIMIT))[q.countBy]!;
    return { rows: [], total, counts, ...(others !== undefined ? { others } : {}) };
  }
  const limit = Math.min(Math.max(1, q.limit ?? 20), FIND_LIMIT);
  const offset = Math.max(0, q.offset ?? 0);
  const order = await orderOf(ctx, p, q, params, [...reach.roles.keys()]);
  // By groups, the items are ranked within where they stand once, light, and only each group's first rows are read whole.
  const each = q.groupsOf?.each;
  const ranked = each ? `with ranked as (select i.id as id_, ${READINESS_SQL} as group_, (count(*) over (partition by ${READINESS_SQL}))::int as in_group_, row_number() over (partition by ${READINESS_SQL} order by ${order}) as at_ from ${table} i join item_kinds k on k.id = i.kind_id where ${where.join(' and ')}) ` : '';
  const typed = typedPage(q, where, order, limit);
  const rows = await ctx.dbRead.query<{ whole: boolean; id: string; kind_id: string; state_since: Date; group_?: string; in_group_?: number; key: string; kind: string; kind_name: string; title: string; state: string; class: ItemState['class']; holders: string[]; owner_kind: 'user' | 'team' | null; owner_id: string | null; claim_user: string | null; claim_agent: string | null; claim_until: Date | null; claim_beats: boolean | null; claim_run: string | null; resume_run: string | null; resume_agent: string | null; resume_until: Date | null; failed: ItemState['failed']; labels: Record<string, LabelValue>; tags: string[] | null; active_at: Date; created_at: Date; asker_id: string | null; proof_at: Date | null; attested: string | null; grade: Grade | null; span: Span | null; root: string | null; workspace: string }>(
    `${typed?.before ?? ranked}select ${whole ?? 'true'} as whole, i.id, i.kind_id, i.state_since, i.key, k.address as kind, k.name as kind_name, i.title, i.state, i.class, i.holders, (select w.slug from workspaces w where w.id = i.workspace_id) as workspace, i.owner_kind, i.owner_id, i.labels, i.tags, i.failed, i.active_at, i.created_at, i.asker_id, to_char(i.attested, 'YYYY-MM-DD') as attested, i.grade, k.root as root,
            case when i.claim_until > now() and not coalesce(gone.gone, false) then i.claim_user end as claim_user, case when i.claim_until > now() and not coalesce(gone.gone, false) then i.claim_agent end as claim_agent, i.claim_until, gone.beats as claim_beats, i.claim_run, i.resume_run,
            case when i.resume_until > now() and i.claim_user is null then i.resume_agent end as resume_agent, i.resume_until,
            ${proofAtSql('i.id', true)} as proof_at,
            ${spanSql('i.id')} as span${each ? ', ranked.group_, ranked.in_group_' : ''}
       from ${each ? `ranked join ${table} i on i.id = ranked.id_` : `${table} i`} join item_kinds k on k.id = i.kind_id left join lateral (select r.beats, ${RUN_GONE_SQL} as gone from runs r where r.org_id = i.org_id and r.id = i.claim_run) gone on true
      ${each ? `where ranked.at_ <= ${Math.min(Math.max(1, each), FIND_LIMIT)} order by array_position(array[${READINESS.map((r) => `'${r}'`).join(', ')}], ranked.group_), ranked.at_` : `where ${typed?.where ?? where.join(' and ')} order by ${order} limit ${limit} offset ${offset}`}`,
    params,
  );
  const groups = each ? Object.fromEntries(rows.map((x) => [x.group_!, x.in_group_!])) : undefined;
  // A page that came back short holds the last of the matches, so it is the count: only a full page, or an empty one past the start, is counted.
  const total = groups ? Object.values(groups).reduce((sum, n) => sum + n, 0) : q.uncounted || (rows.length < limit && (rows.length > 0 || offset === 0)) ? offset + rows.length : await count();
  const who = await people(ctx, [...rows.flatMap((x) => x.holders), ...rows.map((x) => x.claim_user), ...rows.map((x) => x.asker_id)]);
  const owners = await ownerLabels(ctx.dbRead, rows.map((x) => (x.owner_kind && x.owner_id ? { kind: x.owner_kind, id: x.owner_id } : null)));
  const claimRef = (x: (typeof rows)[number]): AgentRef => ({ agent: x.claim_agent, run: x.claim_run, user: x.claim_user });
  const resumeRef = (x: (typeof rows)[number]): AgentRef => ({ agent: x.resume_agent, run: x.resume_run });
  const agents = await agentsShown(ctx.dbRead, p.orgId, rows.flatMap((x) => [...(x.claim_agent ? [claimRef(x)] : []), ...(x.resume_agent ? [resumeRef(x)] : [])]));
  const queue = await queueFacts(ctx.dbRead, p.orgId, rows.flatMap((x) => (x.whole && x.root === 'request' && x.class !== 'done' && x.class !== 'parked' ? [x.id] : [])));
  return {
    rows: await Promise.all(rows.map(async (x) => {
      const span = spanFrom(x.span);
      const owner = x.owner_kind && x.owner_id ? owners.get(`${x.owner_kind}:${x.owner_id}`) : undefined;
      const run = x.claim_user && x.claim_until ? `${actingText(who.get(x.claim_user) ?? 'a person', x.claim_agent ? agents(claimRef(x)).label : undefined)} ${x.claim_beats ? 'working now' : `until ${clockOf(x.claim_until)}`}` : undefined;
      const resume = x.resume_agent && x.resume_until ? `${agents(resumeRef(x)).label} picks it up again by ${whenText(x.resume_until)}` : undefined;
      const row: Row = { key: x.key, kind: x.kind, kindName: x.kind_name, title: x.title, state: x.state, class: x.class, workspace: x.workspace, holders: x.holders.map((h) => who.get(h) ?? 'a person'), ...(owner ? { owner } : {}), ...(run ? { run } : {}), ...(run && x.claim_beats ? { beats: true as const } : {}), ...(resume ? { resume } : {}), ...(x.failed ? { failed: x.failed } : {}), ...(x.claim_agent && run ? { agent: agents(claimRef(x)).label, agentFor: who.get(x.claim_user!) ?? 'a person', agentShown: agents(claimRef(x)) } : x.resume_agent && resume ? { agent: agents(resumeRef(x)).label, agentShown: agents(resumeRef(x)) } : {}), labels: x.labels, tags: x.tags ?? [], updated: dayOf(x.active_at), created: dayOf(x.created_at), ...(x.asker_id && who.get(x.asker_id) ? { asker: who.get(x.asker_id)! } : {}), ...(x.proof_at ? { proofAt: dayOf(x.proof_at) } : {}), ...(x.attested ? { attested: x.attested } : {}), ...(x.grade ? { grade: x.grade } : {}), ...(span ? { span } : {}), ...withDue(dueOf(x.labels, x.class, today, ctx.config.DUE_SOON_DAYS)), ...(x.root === 'risk' && exposureOf(x.labels) !== undefined ? { exposure: exposureOf(x.labels)! } : {}), ...(queue.has(x.id) ? { queue: queue.get(x.id)! } : {}) };
      return x.whole ? row : publicRow(ctx.dbRead, row, x.kind_id, x.state_since, x.labels);
    })),
    total,
    ...(groups ? { counts: groups } : {}),
  };
}

export interface Change {
  readonly position: number;
  readonly item: string;
  readonly kind: string;
  readonly type: EventData['type'];
  readonly at: string;
  readonly actor: string | null;
  /** The agent that acted for the actor; absent for a person's own act. */
  readonly agent?: string;
  /** The standing delegation an agent acted under (VAN-2010): `delegations/3 from ada@example.com`. */
  readonly under?: string;
  /** The proposal whose accepted change the event is (VAN-3028), by key. */
  readonly proposal?: string;
  readonly actorKind: string;
  /** The key the change came through (VAN-3102); absent for a sign-in. */
  readonly token?: string;
  readonly surface: string;
  readonly data: EventData;
}

export const CHANGES_LIMIT = 500;

/** Everything that changed after a position, in order, on items the caller may see. A reader carries on from the last position it got. */
export async function changes(ctx: AppContext, p: Principal, opts: { after?: number; limit?: number; kinds?: readonly string[] }): Promise<{ changes: Change[]; next: number }> {
  const reach = await reachOf(ctx, p);
  const params: unknown[] = [p.orgId, Math.max(0, opts.after ?? 0)];
  let kinds = '';
  if (opts.kinds?.length) {
    params.push(kindNames(opts.kinds));
    kinds = ` and ${kindIsNamed('k', params.length)}`;
  }
  params.push(await timeSeenBy(ctx.db, readerOf(p)));
  const seen = TIME_SEEN('e', params.length);
  const vis = visibleWhere(reach, params.length + 1);
  params.push(...vis.params);
  const pub = publicWhere(reach, params.length + 1, true);
  params.push(...pub.params);
  const limit = Math.min(Math.max(1, opts.limit ?? 100), CHANGES_LIMIT);
  // Up to the oldest write still open, so a reader that passed a position never finds an event before it (VAN-3120).
  params.push(await feedBound(ctx.db));
  const upTo = `e.position <= $${params.length}`;
  // The feed reads the primary: a reader that saw a position must never miss an event a replica has not caught up to.
  const rows = await ctx.db.query<{ whole: boolean; id: string; kind_id: string; asker_id: string | null; askers: string[]; labels: ItemState['labels']; position: string; key: string; address: string; type: EventData['type']; at: Date; actor_id: string | null; agent_id: string | null; under_delegation: string | null; proposal: string | null; actor_kind: string; token_id: string | null; surface: string; data: EventData }>(
    `select ${vis.sql} as whole, i.id, i.kind_id, i.asker_id, i.askers, i.labels, e.position, i.key, k.address, e.type, e.at, e.actor_id, e.agent_id, e.under_delegation, (select key from items p where p.id = e.proposal) as proposal, e.actor_kind, e.token_id, e.surface, e.data from item_events e join items i on i.id = e.item_id join item_kinds k on k.id = i.kind_id where e.org_id = $1 and e.position > $2 and ${upTo}${kinds} and ${seen} and (${vis.sql} or ${pub.sql}) order by e.position limit ${limit}`,
    params,
  );
  const who = await people(ctx, rows.map((x) => x.actor_id));
  const agents = await agentLabels(ctx.db, rows.map((x) => x.agent_id));
  const under = await underLabels(ctx.db, rows.map((x) => x.under_delegation));
  const asPublic = await publicChanges(ctx, reach, rows.filter((x) => !x.whole));
  const out = rows.flatMap((x): Change[] => (x.whole ? [{ position: Number(x.position), item: x.key, kind: x.address, type: x.type, at: new Date(x.at).toISOString(), actor: x.actor_id ? (who.get(x.actor_id) ?? 'a person') : null, ...(x.agent_id ? { agent: agents.get(x.agent_id) ?? 'an agent' } : {}), ...(x.under_delegation ? { under: under.get(x.under_delegation) ?? 'a delegation' } : {}), ...(x.proposal ? { proposal: x.proposal } : {}), actorKind: x.actor_kind, ...(x.token_id ? { token: x.token_id } : {}), surface: x.surface, data: x.data }] : (asPublic.get(Number(x.position)) ?? [])));
  // A page may hold nothing the reader is shown and still not be the last: they carry on from the last row read.
  return { changes: out, next: rows.length ? Number(rows[rows.length - 1]!.position) : Math.max(0, opts.after ?? 0) };
}

/** A kind's states and labels, with a live count of items in each state the caller may see. */
export async function describeKind(ctx: AppContext, p: Principal, prefix: string): Promise<{ kind: KindRow; counts: Record<string, number>; /** The caller does not open its space, and reads the requests there in public. */ outside?: true }> {
  const kind = await kindNamed(ctx.db, p.orgId, prefix);
  const reach = await reachOf(ctx, p);
  if (!kind) throw badRequest((await unmadeList(ctx.dbRead, p.orgId, prefix)) ?? `no kind ${prefix}`);
  const counts = (await find(ctx, p, { kinds: [kind.address], countBy: 'state', publicly: true }, reach)).counts ?? {};
  const outside = !reach.roles.has(kind.workspace_id) && !reach.appKinds?.includes(kind.id);
  if (outside && !Object.keys(counts).length) throw badRequest(`no kind ${prefix}`);
  return { kind, counts, ...(outside ? { outside: true as const } : {}) };
}

/** The kinds in the workspaces the caller may open. */
export async function kindsFor(ctx: AppContext, p: Principal): Promise<KindRow[]> {
  const reach = await reachOf(ctx, p);
  return kindsIn(ctx.db, p.orgId, [...reach.roles.keys()]);
}

/** One item's part in a document's plan: what it does to which boxes and views, and where it stands. */
export interface PlanEntry {
  readonly key: string;
  readonly title: string;
  readonly state: string;
  readonly stateText: string;
  readonly class: ItemState['class'];
  readonly horizon: string | null;
  readonly workspace: string;
  readonly effects: readonly { readonly rel: 'adds' | 'changes' | 'retires'; readonly id: string }[];
}

/** The items the caller may see that add, change, or retire a box or a view of this document. */
export async function planOf(ctx: AppContext, p: Principal, documentId: string): Promise<PlanEntry[]> {
  const reach = await reachOf(ctx, p);
  const vis = visibleWhere(reach, 3);
  const rows = await ctx.dbRead.query<{ key: string; kind: string; kind_name: string; title: string; state: string; class: ItemState['class']; labels: Record<string, LabelValue>; kind_id: string; slug: string; rel: 'adds' | 'changes' | 'retires'; target: string; horizon: string | null }>(
    `select i.key, i.title, i.state, i.class, i.labels, i.kind_id, ${horizonSql('i')} as horizon, w.slug, l.rel, l.target
       from item_links l join items i on i.id = l.item_id join workspaces w on w.id = i.workspace_id
      where i.org_id = $1 and l.rel in ('adds', 'changes', 'retires') and l.target like $2 and ${vis.sql}
      order by i.key, l.rel, l.target`,
    [p.orgId, `${documentId}#%`, ...vis.params],
  );
  const kinds = new Map<string, KindRow>();
  const out = new Map<string, PlanEntry & { effects: { rel: 'adds' | 'changes' | 'retires'; id: string }[] }>();
  for (const r of rows) {
    if (!kinds.has(r.kind_id)) kinds.set(r.kind_id, (await ctx.db.query<KindRow>('select * from item_kinds where id = $1', [r.kind_id]))[0]!);
    const def = kinds.get(r.kind_id)!.definition;
    const e = out.get(r.key) ?? { key: r.key, title: r.title, state: r.state, stateText: stateOf(def, r.state)?.text ?? r.state, class: r.class, horizon: r.horizon, workspace: r.slug, effects: [] };
    e.effects.push({ rel: r.rel, id: r.target.slice(r.target.indexOf('#') + 1) });
    out.set(r.key, e);
  }
  return [...out.values()];
}
