/**
 * The verbs that read (VAN-5001): get, find, changes, describe.
 * An item reads as a card of a fixed size; its notes, history, links, and
 * files are parts read in pages. A list is asked for by field and by page,
 * filled after the access check in its own query, and answers its total.
 */
import type { Mover } from './mover.ts';
import { EDITED, NOTE_EVENT, RESTATED, UNRETRACTED, withNote } from './note-sql.ts';
import { accessibleWorkspaces, readerOf } from '../authz.ts';
import { movedUnder, staleCard, type StaleCard } from './footing-read.ts';
import { TIME_SEEN, timeSeenBy } from './time-seen.ts';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { maybe, type Db } from '../db/db.ts';
import { badRequest } from '../http.ts';
import { kindIsNamed, kindNamed, kindNames, kindsIn, onPeopleWork, rootOf, stateOf, type KindRow } from './kinds.ts';
import { membersOf, moveText, openMoves } from './gate.ts';
import { findItem, reachOf, visibleWhere, type Found, type Reach } from './access.ts';
import { linkText } from './links.ts';
import { isWorked, readProof, type Proof } from './worked.ts';
import { NEXT_ROUND, type EventData, type ItemState, type LabelValue, type LinkRel, type Owner } from './state.ts';
import { partDaysOf, proofAtSql, spanFrom, spanOf, spanSql, type PartDays, type Span } from './dates.ts';
import { isMilestone, rollupOf, type Rollup } from './milestone.ts';
import { goalOf, isGoal, type GoalView } from './goal.ts';
import { clockOf, dayOf, whenText } from '../day.ts';
import { agentLabels } from '../auth/agents.ts';
import { RUN_GONE_SQL } from './liveness.ts';
import { delegationText, ownerLabels } from './owner.ts';
import { itemWhere, TOP_OF, type FindQuery } from './where.ts';

export type { FindQuery } from './where.ts';
import { dueOf, dueWhere, type Due, type DueFilter } from './due.ts';
import { DELEGATIONS } from './standing.ts';
import { isProposal, proposalView, type ProposalView } from './proposal.ts';
import { exposureOf, exposureText, isRequest, isRisk } from './risk.ts';
import { askedFor, requestStage } from './request-status.ts';
import { sitedOf, type Sited } from '../catalog/features.ts';
import { isWork } from './proof-close.ts';
import { STAGE_WORDS } from './work-behind.ts';
import { askerStanding, type AskerStanding } from '../filers.ts';
import { cardForecast, type Outlook } from '../forecast/read.ts';
import { moneyOf, type MoneyView } from '../money/outcome.ts';
import { isInsight } from '../insights/insight.ts';
import { unreadableLines } from './tickets.ts';
import { relatedOf, type Related } from './related.ts';
import { mirrorFields, mirroredSource, type ItemSource, type MirrorFields } from './mirrored.ts';
import type { Grade } from './grade.ts';
import { hasFact } from './facts.ts';
import { unmadeList } from './projects.ts';
import { READINESS_SQL } from './item-facts.ts';
import { releaseField, releaseOf, type releaseUnder, showcaseLine } from './showcase-rules.ts';
import type { Shot } from './showcase-shape.ts';
import { orderOf } from './list-order.ts';
import { RENEWALS_SQL, UNRENEWED_SQL, type Renewals } from './renewals.ts';
import { eventWhat } from './event-text.ts';
import { actingText, askText, bodyOf, itemTurn, moverLine, people, type Talking, type Working } from './item-turn.ts';
export { actingText, bodyOf, people, type Working } from './item-turn.ts';
import { suggestedOf } from './suggest.ts';
import { alignedLine, alignmentOn, type Alignment } from './align.ts';
import type { Criterion } from './criteria.ts';
import { planOfItem, type PlanReady } from './plan-ready.ts';
import { planPlace, type PlanPlace } from './plans.ts';
import { feedBound } from './feed.ts';
import { releaseName } from './commit-target.ts';
import { workspaceById } from '../workspace-by-id.ts';

export interface Card {
  readonly key: string;
  readonly kind: string; readonly kindName: string;
  readonly title: string;
  readonly state: string;
  readonly stateText: string;
  readonly class: ItemState['class'];
  readonly since: string;
  /** The day it was filed. */
  readonly filed: string;
  readonly asker: string | null;
  /** On the base for people's work, its owner is its assignee and its asker its reporter, in those words on every surface (VAN-3154). */
  readonly trackerWords?: true;
  /** For a request: how its asker stands in its space now, a member, a filer, or neither (VAN-2027). */
  readonly askerStands?: AskerStanding;
  /** On a piece of work: everyone who asked for it, through each request it is the work of (VAN-3211). */
  readonly askedBy?: readonly string[];
  /** Where it sits in the product: the features and the domain its labels name, by name where the catalog answers (VAN-3211). */
  readonly sited?: Sited;
  /** Who answers for it: a person's email, or team:<slug> (VAN-3024). */
  readonly owner: string | null;
  /** The scope it serves; its workspace's when it names none. */
  readonly scope: string | null;
  /** Who it is delegated to, and by whom. */
  readonly delegated?: string;
  readonly holders: readonly string[];
  /** The people who watch it (VAN-6001). */
  readonly watchers: readonly string[];
  /** Whether the caller watches it. */
  readonly watching: boolean;
  readonly labels: Readonly<Record<string, LabelValue>>;
  /** Its tags (VAN-3219), from its space's list. */
  readonly tags: readonly string[];
  readonly ref: string | null;
  /** The tracker ticket it came from (VAN-3076), and whether a live mirror still writes it. */
  readonly source?: ItemSource;
  /** While its workspace mirrors a tracker: where it is kept, that it is read-only here, and where to change it (VAN-3076). */
  readonly mirrored?: MirrorFields;
  readonly revision: string | null;
  readonly parent: string | null;
  readonly counts: { readonly notes: number; readonly files: number; readonly links: number; readonly events: number };
  /** How many values shaped like a secret the hub masked in what its source brought in (VANW-909): the item is flagged until they are rotated at the source. */
  readonly masked?: number;
  /** The moves open to this caller now, each as `label → state (needs …)`. */
  readonly moves: readonly string[];
  /** The item's version: the position of its last event. */
  readonly version: number;
  readonly hasBody: boolean;
  /** For a kind the hub moves from its proof: what the proof says, and how old it is. */
  readonly proof?: string;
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
  /** For an item weighed against its program's lines: the verdict, who wrote it, and whether it still stands (VAN-3151). */
  readonly aligned?: string;
  /** The same run for its page: who works it, the instant the claim ends, and, for a run whose bridge beats (VAN-3080), when it was last heard. */
  readonly working?: Working;
  /** The conversations that work it now, such as Sprout on its step (VAN-5085). */ readonly talking?: readonly Talking[];
  /** After a run ended unfinished: the agent it is held for, and until when (VAN-3080). */
  readonly resume?: { readonly agent: string; readonly until: string };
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
  return proofText(await readProof(db, item, request), await releaseOf(db, item.id));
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

/** Who an item is held for after a run ended unfinished, while the hold lasts. */
async function resumeOf(ctx: AppContext, item: ItemState): Promise<{ resume: { agent: string; until: string } } | Record<string, never>> {
  const r = item.resume;
  if (!r || Date.parse(r.until) <= Date.now() || item.claim) return {};
  return { resume: { agent: (await agentLabels(ctx.dbRead, [r.agentId])).get(r.agentId) ?? 'its agent', until: r.until } };
}

/** What moved under a stale item, as its card says it. */
async function staleOf(ctx: AppContext, p: Principal, item: ItemState): Promise<{ stale?: StaleCard }> {
  if (!item.footing) return {};
  const m = await movedUnder(ctx, item, new Set((await accessibleWorkspaces(ctx.db, p)).map((w) => w.id)));
  return m.moved.length || m.hidden ? { stale: staleCard(m) } : {};
}

/** One item's card; `parts` caps the parts it lists, a page by default, and `known` carries what its caller already read of the item, so it is read once. */
export async function cardOf(ctx: AppContext, p: Principal, f: Found, parts: number = PART_PAGE, known?: { readonly alignment: Alignment | undefined }): Promise<Card> {
  const { item, kind } = f;
  const def = kind.definition;
  const who = await people(ctx, item.watchers);
  const parentId = item.links.find((l) => l.rel === 'part-of')?.target;
  const members = await membersOf(ctx.db, item.orgId, def);
  const span = await spanOf(ctx.db, item.id);
  const partDays = await partDaysOf(ctx.db, item.id);
  const delegated = await delegationText(ctx.db, item);
  const scope = item.scope ?? (await workspaceById(ctx.db, item.workspaceId))?.scope ?? null;
  const forecast = await cardForecast(ctx, p, item, def);
  const unreadable = await unreadableLines(ctx.db, item);
  const related = await relatedOf(ctx, p, f, parts);
  const source = await mirroredSource(ctx.db, item);
  const { turn, parts: said } = await itemTurn(ctx, item, def);
  const { owner, asker, holders, claim, criteria, talking } = said;
  const plan = await planOfItem(ctx, def, item);
  const inPlan = await planPlace(ctx, p, item);
  const showcased = item.class === 'done' || item.showcase ? await showcaseLine(ctx.db, ctx.config.PUBLIC_URL, item) : undefined;
  const stage = await requestStage(ctx, p, def, item);
  const askedBy = isWork(def) ? await askedFor(ctx, p, item) : [];
  const sited = await sitedOf(ctx, p, item.labels);
  const masked = source ? Number((await maybe<{ n: string | null }>(ctx.db, "select sum((data ->> 'count')::int) as n from item_events where item_id = $1 and type = 'masked'", [item.id]))?.n ?? 0) : 0;
  return {
    key: item.key,
    kind: kind.address,
    kindName: kind.name,
    title: item.title,
    state: item.state,
    // A request that waits on its work reads that work's stage (VAN-3211).
    stateText: stage ? STAGE_WORDS[stage] : (stateOf(def, item.state)?.text ?? item.state),
    class: item.class,
    ...(askedBy.length ? { askedBy } : {}),
    ...(sited ? { sited } : {}),
    since: dayOf(item.stateSince),
    filed: dayOf(item.createdAt),
    asker,
    ...(onPeopleWork(def) ? { trackerWords: true as const } : {}),
    ...(isRequest(def) && item.askerId ? { askerStands: await askerStanding(ctx.db, item.workspaceId, item.askerId) } : {}),
    owner,
    scope,
    ...(delegated ? { delegated } : {}),
    holders,
    watchers: item.watchers.map((w) => who.get(w) ?? 'a person'),
    watching: item.watchers.includes(f.caller.userId),
    labels: item.labels,
    tags: item.tags,
    ref: item.ref,
    ...(source ? { source } : {}),
    ...(mirrorFields(source) ? { mirrored: mirrorFields(source)! } : {}),
    revision: item.revision,
    parent: parentId ? await linkText(ctx, 'part-of', parentId) : null,
    counts: { notes: item.notes, files: item.files, links: item.links.length, events: item.events },
    ...(masked ? { masked } : {}),
    moves: openMoves(def, item, f.caller, members).map(moveText),
    version: item.position,
    hasBody: !def.owner,
    ...(isWorked(def) && !isInsight(def) ? { proof: `${await proofLine(ctx.db, item, isRequest(def))}${item.attested ? `; ${attestedText(item.attested)}` : ''}` } : {}),
    ...(item.attested ? { attested: item.attested } : {}),
    ...(item.grade ? { grade: item.grade } : {}),
    ...(item.class === 'done' ? await releaseField(ctx.db, item.id, isRequest(def)) : {}),
    ...(item.grade && item.grade !== 'proven' && (await hasFact(ctx.db, item.id, 'unproven')) ? { awaitsProof: true } : {}),
    ...(showcased ? { showcase: showcased } : {}),
    ...criteria,
    ...(plan ? { plan } : {}),
    ...(inPlan ? { inPlan } : {}),
    ...(await staleOf(ctx, p, item)),
    ...(item.failed ? { failed: item.failed } : {}),
    ...claim, ...talking,
    ...(turn ? { turn: turn.text, mover: await moverLine(ctx, turn.mover), moving: turn.mover } : {}),
    ...(item.class !== 'done' && item.questions.length ? { asks: item.questions.map(askText) } : {}),
    ...(await suggestedOf(ctx.dbRead, item)),
    ...alignedLine(item.key, known ? known.alignment : await alignmentOn(ctx.dbRead, item)),
    ...(await resumeOf(ctx, item)),
    runs: item.runs,
    ...(span ? { span } : {}),
    ...(partDays ? { partDays } : {}),
    ...(isMilestone(def) ? { milestone: await rollupOf(ctx.db, item, forecast.range) } : {}),
    ...(isGoal(def) ? { goal: await goalOf(ctx, p, item) } : {}),
    ...(forecast.line ? { forecast: forecast.line } : {}),
    ...(forecast.outlook ? { outlook: forecast.outlook } : {}),
    ...(await moneyOf(ctx, p, item, def).then((money) => (money ? { money } : {}))),
    ...(unreadable.length ? { unreadable } : {}),
    ...withDue(dueOf(item.labels, item.class, dayOf(), ctx.config.DUE_SOON_DAYS)),
    ...(isRisk(def) && exposureText(item.labels) ? { exposure: exposureText(item.labels)! } : {}),
    ...(isProposal(def) ? { proposal: await proposalView(ctx, p, item, await bodyOf(ctx, item)) } : {}),
    related,
  };
}

const withDue = (due: Due | undefined): { due?: Due } => (due ? { due } : {});

/** One or many items by key, as cards. An item the caller holds at `held` answers as unchanged. */
export async function get(ctx: AppContext, p: Principal, refs: readonly string[], held: Readonly<Record<string, number>> = {}): Promise<({ card: Card } | { key: string; unchanged: number } | { key: string; error: string })[]> {
  if (refs.length > 50) throw badRequest('get reads at most 50 items in one call');
  const reach = await reachOf(ctx, p);
  const out: ({ card: Card } | { key: string; unchanged: number } | { key: string; error: string })[] = [];
  for (const ref of refs) {
    try {
      const f = await findItem(ctx, p, ref, reach);
      if (held[ref] === f.item.position) out.push({ key: f.item.key, unchanged: f.item.position });
      else out.push({ card: await cardOf(ctx, p, f) });
    } catch (err) {
      out.push({ key: ref, error: (err as Error).message });
    }
  }
  return out;
}

export interface Row {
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
}

export const FIND_LIMIT = 100;

/** An owner counted as `user:<id>` or `team:<id>`, back to the owner; none for an item with no owner. */
const ownerOfKey = (v: string): Owner | null => (v.startsWith('user:') ? { kind: 'user', id: v.slice(5) } : v.startsWith('team:') ? { kind: 'team', id: v.slice(5) } : null);

/** Lists or counts the items the caller may see that match. A page never holds a row the caller may not see. */
export async function find(ctx: AppContext, p: Principal, q: FindQuery, r?: Reach): Promise<{ rows: Row[]; total: number; counts?: Record<string, number>; others?: number }> {
  const reach = r ?? (await reachOf(ctx, p));
  const { where, params } = await itemWhere(ctx, p, q, reach);
  const today = dayOf();
  // Discarded items are read only when the query names them (VAN-3109); every other read is of the items view.
  const table = q.discarded ? 'item_rows' : 'items';
  const from = `from ${table} i join item_kinds k on k.id = i.kind_id where ${where.join(' and ')}`;
  // The order may add values of its own to params; the count reads only the filter's.
  const filtered = [...params];
  const count = async (): Promise<number> => Number((await ctx.dbRead.query<{ n: number }>(`select count(*)::int as n ${from}`, filtered))[0]?.n ?? 0);
  if (q.countBy) {
    // Each value as the query names it, so a count's value is the clause that narrows to it; an epic itself sits in none and is left out (VAN-3211).
    const col = {
      state: 'i.state',
      class: 'i.class',
      kind: 'k.address',
      holder: "coalesce(i.holders ->> 0, 'nobody')",
      asker: "coalesce(i.asker_id, 'nobody')",
      owner: "coalesce(i.owner_kind::text || ':' || i.owner_id, 'none')",
      type: "coalesce(nullif(i.labels ->> 'type', ''), 'none')",
      plan: "coalesce((select x.key from items x where x.id = i.plan_id), 'none')",
      epic: `case when i.parent_id is not null then (select x.key from items x where x.id = ${TOP_OF}) when not exists (select 1 from items c where c.parent_id = i.id) then 'none' end`,
      readiness: READINESS_SQL,
    }[q.countBy];
    // A count answers its largest groups, never more than a page of them; the rest are counted as one. The total is of every group, read in the same pass.
    const all = await ctx.dbRead.query<{ v: string | null; n: number; total_: number }>(`select ${col} as v, count(*)::int as n, (sum(count(*)) over ())::int as total_ ${from} group by 1 order by 2 desc, 1 limit ${FIND_LIMIT + 1}`, params);
    const total = Number(all[0]?.total_ ?? 0);
    const grouped = all.filter((x): x is { v: string; n: number; total_: number } => x.v !== null);
    const rows = grouped.slice(0, FIND_LIMIT);
    const holders = q.countBy === 'holder' || q.countBy === 'asker' ? await people(ctx, rows.map((x) => x.v)) : q.countBy === 'owner' ? await ownerLabels(ctx.dbRead, rows.map((x) => ownerOfKey(x.v))) : new Map<string, string>();
    const counts = Object.fromEntries(rows.map((x) => [holders.get(x.v) ?? x.v, Number(x.n)]));
    const counted = rows.reduce((sum, x) => sum + Number(x.n), 0);
    return { rows: [], total, counts, ...(grouped.length > FIND_LIMIT ? { others: total - counted } : {}) };
  }
  const limit = Math.min(Math.max(1, q.limit ?? 20), FIND_LIMIT);
  const offset = Math.max(0, q.offset ?? 0);
  const order = await orderOf(ctx, p, q, params);
  const rows = await ctx.dbRead.query<{ key: string; kind: string; kind_name: string; title: string; state: string; class: ItemState['class']; holders: string[]; owner_kind: 'user' | 'team' | null; owner_id: string | null; claim_user: string | null; claim_agent: string | null; claim_until: Date | null; claim_beats: boolean | null; resume_agent: string | null; resume_until: Date | null; failed: ItemState['failed']; labels: Record<string, LabelValue>; tags: string[] | null; active_at: Date; created_at: Date; asker_id: string | null; proof_at: Date | null; attested: string | null; grade: Grade | null; span: Span | null; root: string | null; workspace: string }>(
    `select i.key, k.address as kind, k.name as kind_name, i.title, i.state, i.class, i.holders, (select w.slug from workspaces w where w.id = i.workspace_id) as workspace, i.owner_kind, i.owner_id, i.labels, i.tags, i.failed, i.active_at, i.created_at, i.asker_id, to_char(i.attested, 'YYYY-MM-DD') as attested, i.grade, k.root as root,
            case when i.claim_until > now() and not coalesce(gone.gone, false) then i.claim_user end as claim_user, case when i.claim_until > now() and not coalesce(gone.gone, false) then i.claim_agent end as claim_agent, i.claim_until, gone.beats as claim_beats,
            case when i.resume_until > now() and i.claim_user is null then i.resume_agent end as resume_agent, i.resume_until,
            ${proofAtSql('i.id', true)} as proof_at,
            ${spanSql('i.id')} as span
       from ${table} i join item_kinds k on k.id = i.kind_id left join lateral (select r.beats, ${RUN_GONE_SQL} as gone from runs r where r.org_id = i.org_id and r.id = i.claim_run) gone on true where ${where.join(' and ')} order by ${order} limit ${limit} offset ${offset}`,
    params,
  );
  // A page that came back short holds the last of the matches, so it is the count: only a full page, or an empty one past the start, is counted.
  const total = rows.length < limit && (rows.length > 0 || offset === 0) ? offset + rows.length : await count();
  const who = await people(ctx, [...rows.flatMap((x) => x.holders), ...rows.map((x) => x.claim_user), ...rows.map((x) => x.asker_id)]);
  const owners = await ownerLabels(ctx.dbRead, rows.map((x) => (x.owner_kind && x.owner_id ? { kind: x.owner_kind, id: x.owner_id } : null)));
  const agents = await agentLabels(ctx.dbRead, rows.flatMap((x) => [x.claim_agent, x.resume_agent]));
  return {
    rows: rows.map((x) => {
      const span = spanFrom(x.span);
      const owner = x.owner_kind && x.owner_id ? owners.get(`${x.owner_kind}:${x.owner_id}`) : undefined;
      const run = x.claim_user && x.claim_until ? `${actingText(who.get(x.claim_user) ?? 'a person', x.claim_agent ? agents.get(x.claim_agent) : undefined)} ${x.claim_beats ? 'working now' : `until ${clockOf(x.claim_until)}`}` : undefined;
      const resume = x.resume_agent && x.resume_until ? `${agents.get(x.resume_agent) ?? 'Its agent'} picks it up again by ${whenText(x.resume_until)}` : undefined;
      return { key: x.key, kind: x.kind, kindName: x.kind_name, title: x.title, state: x.state, class: x.class, workspace: x.workspace, holders: x.holders.map((h) => who.get(h) ?? 'a person'), ...(owner ? { owner } : {}), ...(run ? { run } : {}), ...(run && x.claim_beats ? { beats: true as const } : {}), ...(resume ? { resume } : {}), ...(x.failed ? { failed: x.failed } : {}), ...(x.claim_agent && run ? { agent: agents.get(x.claim_agent) ?? 'an agent', agentFor: who.get(x.claim_user!) ?? 'a person' } : x.resume_agent && resume ? { agent: agents.get(x.resume_agent) ?? 'an agent' } : {}), labels: x.labels, tags: x.tags ?? [], updated: dayOf(x.active_at), created: dayOf(x.created_at), ...(x.asker_id && who.get(x.asker_id) ? { asker: who.get(x.asker_id)! } : {}), ...(x.proof_at ? { proofAt: dayOf(x.proof_at) } : {}), ...(x.attested ? { attested: x.attested } : {}), ...(x.grade ? { grade: x.grade } : {}), ...(span ? { span } : {}), ...withDue(dueOf(x.labels, x.class, today, ctx.config.DUE_SOON_DAYS)), ...(x.root === 'risk' && exposureOf(x.labels) !== undefined ? { exposure: exposureOf(x.labels)! } : {}) };
    }),
    total,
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
  const limit = Math.min(Math.max(1, opts.limit ?? 100), CHANGES_LIMIT);
  // Up to the oldest write still open, so a reader that passed a position never finds an event before it (VAN-3120).
  params.push(await feedBound(ctx.db));
  const upTo = `e.position <= $${params.length}`;
  // The feed reads the primary: a reader that saw a position must never miss an event a replica has not caught up to.
  const rows = await ctx.db.query<{ position: string; key: string; address: string; type: EventData['type']; at: Date; actor_id: string | null; agent_id: string | null; under_delegation: string | null; proposal: string | null; actor_kind: string; token_id: string | null; surface: string; data: EventData }>(
    `select e.position, i.key, k.address, e.type, e.at, e.actor_id, e.agent_id, e.under_delegation, (select key from items p where p.id = e.proposal) as proposal, e.actor_kind, e.token_id, e.surface, e.data from item_events e join items i on i.id = e.item_id join item_kinds k on k.id = i.kind_id where e.org_id = $1 and e.position > $2 and ${upTo}${kinds} and ${seen} and ${vis.sql} order by e.position limit ${limit}`,
    params,
  );
  const who = await people(ctx, rows.map((x) => x.actor_id));
  const agents = await agentLabels(ctx.db, rows.map((x) => x.agent_id));
  const under = await underLabels(ctx.db, rows.map((x) => x.under_delegation));
  const out = rows.map((x) => ({ position: Number(x.position), item: x.key, kind: x.address, type: x.type, at: new Date(x.at).toISOString(), actor: x.actor_id ? (who.get(x.actor_id) ?? 'a person') : null, ...(x.agent_id ? { agent: agents.get(x.agent_id) ?? 'an agent' } : {}), ...(x.under_delegation ? { under: under.get(x.under_delegation) ?? 'a delegation' } : {}), ...(x.proposal ? { proposal: x.proposal } : {}), actorKind: x.actor_kind, ...(x.token_id ? { token: x.token_id } : {}), surface: x.surface, data: x.data }));
  return { changes: out, next: out.length ? out[out.length - 1]!.position : Math.max(0, opts.after ?? 0) };
}

/** One line of an event, for an item's history; a claim carries the renewals folded into it. */
export function eventLine(c: Pick<Change, 'type' | 'data' | 'actor' | 'agent' | 'under' | 'proposal' | 'at'> & { readonly renewals?: Renewals | null }): string {
  return `${clockOf(c.at)} ${c.actor ? actingText(c.actor, c.agent) : 'the hub'}${c.under ? ` under ${c.under}` : ''}${c.proposal ? ` accepting ${c.proposal}` : ''}: ${eventWhat(c.data, c.renewals)}`;
}

export async function underLabels(db: AppContext['db'], ids: readonly (string | null)[]): Promise<Map<string, string>> {
  const want = [...new Set(ids.filter((x): x is string => !!x))];
  if (!want.length) return new Map();
  const rows = await db.query<{ id: string; number: number; grantor: string }>("select d.id, d.number, coalesce(u.email, u.display_name, u.subject, 'a person') as grantor from standing_delegations d left join users u on u.id = d.granted_by where d.id = any($1::text[])", [want]);
  return new Map(rows.map((r) => [r.id, `${DELEGATIONS}/${r.number} from ${r.grantor}`]));
}

export const PART_PAGE = 20;

/** An item's history, newest first, a page at a time, with each claim's renewals folded into its line (VAN-3074). */
export async function history(ctx: AppContext, f: Found, opts: { before?: number; limit?: number } = {}): Promise<{ lines: string[]; total: number; next?: number }> {
  const limit = Math.min(Math.max(1, opts.limit ?? PART_PAGE), 100);
  const rows = await ctx.db.query<{ position: string; type: EventData['type']; at: Date; actor_id: string | null; agent_id: string | null; under_delegation: string | null; proposal: string | null; data: EventData; renewals: Renewals | null }>(
    `select e.position, e.type, e.at, e.actor_id, e.agent_id, e.under_delegation, (select key from items p where p.id = e.proposal) as proposal, e.data, ${RENEWALS_SQL('e')} as renewals from item_events e where e.item_id = $1 and ${UNRENEWED_SQL('e')} and ${TIME_SEEN('e', 2)}${opts.before ? ' and e.position < $3' : ''} order by e.position desc limit ${limit}`,
    [f.item.id, await timeSeenBy(ctx.db, { orgId: f.item.orgId, userId: f.caller.userId, teamIds: f.caller.teamIds, estate: f.caller.estate === true }), ...(opts.before ? [opts.before] : [])],
  );
  const who = await people(ctx, rows.map((x) => x.actor_id));
  const agents = await agentLabels(ctx.db, rows.map((x) => x.agent_id));
  const under = await underLabels(ctx.db, rows.map((x) => x.under_delegation));
  const lines = rows.map((x) => eventLine({ type: x.type, data: x.data, actor: x.actor_id ? (who.get(x.actor_id) ?? 'a person') : null, ...(x.agent_id ? { agent: agents.get(x.agent_id) ?? 'an agent' } : {}), ...(x.under_delegation ? { under: under.get(x.under_delegation) ?? 'a delegation' } : {}), ...(x.proposal ? { proposal: x.proposal } : {}), renewals: x.renewals, at: new Date(x.at).toISOString() }));
  const last = rows[rows.length - 1];
  return { lines, total: f.item.events, ...(rows.length === limit && last ? { next: Number(last.position) } : {}) };
}

/** An item's notes, newest first: the notes, the notes a move, a measure, or an attestation carried, and of the notes from one place only the newest; each with its id and its newest words, and none that was retracted. */
export async function notes(ctx: AppContext, f: Found, opts: { before?: number; limit?: number } = {}): Promise<{ lines: string[]; total: number; next?: number }> {
  const limit = Math.min(Math.max(1, opts.limit ?? PART_PAGE), 100);
  const rows = await ctx.db.query<{ position: string; at: Date; actor_id: string | null; agent_id: string | null; data: EventData; edited: string | null }>(
    `select position, at, actor_id, agent_id, data, ${EDITED('e')} as edited from item_events e where item_id = $1 and ${NOTE_EVENT('e')} and ${UNRETRACTED('e')} and not ${RESTATED}${opts.before ? ' and position < $2' : ''} order by position desc limit ${limit}`,
    opts.before ? [f.item.id, opts.before] : [f.item.id],
  );
  const who = await people(ctx, rows.map((x) => x.actor_id));
  const agents = await agentLabels(ctx.db, rows.map((x) => x.agent_id));
  const said = await people(ctx, rows.map((x) => (x.data.type === 'noted' ? (x.data.said?.by ?? null) : null)));
  const lines = rows.map((x) => {
    const d = withNote(x.data, x.edited);
    // Each note names its id, so its author or the item's owner can edit or retract it.
    const id = ` (note ${x.position}${x.edited !== null ? ', edited' : ''})`;
    const to = d.type === 'noted' && d.to ? `To ${d.to === NEXT_ROUND ? 'its next run' : `run ${d.to}`}: ` : '';
    const text = d.type === 'noted' ? `${to}${d.text}${d.from ? `\n\nFrom ${d.from}` : ''}` : d.type === 'moved' ? `${d.question ? 'Asked' : d.answer !== undefined ? `Answered ${d.answer}, back` : 'Moved'} from ${d.from} to ${d.to}${d.note ? `: ${d.note}` : '.'}${d.options ? ` Answers: ${d.options.join(' / ')}.` : ''}` : d.type === 'measured' ? `Measured ${d.value}${d.note ? `: ${d.note}` : '.'}` : d.type === 'attested' ? `Attested ${d.points > 0 ? '+' : ''}${d.points} points: ${d.note}` : '';
    // A note an import brought across says who wrote it and when, there; the importer is only who carried it.
    if (d.type === 'noted' && d.said) return `### ${clockOf(new Date(d.said.at))} ${d.said.by ? (said.get(d.said.by) ?? d.said.name) : d.said.name}${id}\n\n${text}`;
    return `### ${clockOf(x.at)} ${x.actor_id ? actingText(who.get(x.actor_id) ?? 'a person', x.agent_id ? (agents.get(x.agent_id) ?? 'an agent') : undefined) : 'the hub'}${id}\n\n${text}`;
  });
  const last = rows[rows.length - 1];
  return { lines, total: f.item.notes, ...(rows.length === limit && last ? { next: Number(last.position) } : {}) };
}

export async function linksOf(ctx: AppContext, f: Found): Promise<string[]> {
  return Promise.all(f.item.links.map(async (l) => `${l.rel}: ${await linkText(ctx, l.rel as LinkRel, l.target)}`));
}

export async function filesOf(ctx: AppContext, f: Found): Promise<{ id: string; name: string; size: number; contentType: string; shot: Shot | null }[]> {
  return ctx.db.query('select id, name, size, content_type as "contentType", shot from item_files where item_id = $1 order by created_at', [f.item.id]);
}

/** A kind's states and labels, with a live count of items in each state the caller may see. */
export async function describeKind(ctx: AppContext, p: Principal, prefix: string): Promise<{ kind: KindRow; counts: Record<string, number> }> {
  const kind = await kindNamed(ctx.db, p.orgId, prefix);
  const reach = await reachOf(ctx, p);
  if (!kind) throw badRequest(unmadeList(prefix) ?? `no kind ${prefix}`);
  const counts = (await find(ctx, p, { kinds: [kind.address], countBy: 'state' }, reach)).counts ?? {};
  if (!reach.roles.has(kind.workspace_id) && !Object.keys(counts).length) throw badRequest(`no kind ${prefix}`);
  return { kind, counts };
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
  const rows = await ctx.dbRead.query<{ key: string; kind: string; kind_name: string; title: string; state: string; class: ItemState['class']; labels: Record<string, LabelValue>; kind_id: string; slug: string; rel: 'adds' | 'changes' | 'retires'; target: string }>(
    `select i.key, i.title, i.state, i.class, i.labels, i.kind_id, w.slug, l.rel, l.target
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
    const e = out.get(r.key) ?? { key: r.key, title: r.title, state: r.state, stateText: stateOf(def, r.state)?.text ?? r.state, class: r.class, horizon: typeof r.labels['horizon'] === 'string' ? (r.labels['horizon'] as string) : null, workspace: r.slug, effects: [] };
    e.effects.push({ rel: r.rel, id: r.target.slice(r.target.indexOf('#') + 1) });
    out.set(r.key, e);
  }
  return [...out.values()];
}
