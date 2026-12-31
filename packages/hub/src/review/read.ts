/**
 * The page of a finished sprint (VAN-3211), read fresh from what the hub
 * holds: nothing of it is kept apart. Its counts and its clock are the
 * plan's own history (plan-review.ts), each piece of work is told in its
 * item's words (pieces.ts), and what does not match was found by check.ts.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { accessibleWorkspaces } from '../authz.ts';
import { calendarDay, dayOf, minuteText } from '../day.ts';
import { recordUrl } from '../decisions/read.ts';
import { refOf } from '../decisions/repo.ts';
import { excerptOf } from '../desk/stage.ts';
import { showcasesMade } from '../jobs/showcase-queue.ts';
import { sproutConfigured } from '../sprout/credential.ts';
import { boundBy } from '../standards/inherit.ts';
import { anchorLabel, type PartAnchor } from '../page-comments/contract.ts';
import { reachOf, visibleWhere } from '../tracking/access.ts';
import { people } from '../tracking/item-turn.ts';
import { isOwner } from '../tracking/owner.ts';
import { planReview, type ReviewWork } from '../tracking/plan-review.ts';
import { carriedCounts, carriedText } from '../tracking/plans.ts';
import { showcasePath } from '../tracking/showcase-rules.ts';
import type { Showcase } from '../tracking/showcase-shape.ts';
import { stepPartSql } from '../tracking/sql-rules.ts';
import type { ItemState } from '../tracking/state.ts';
import { itemHref } from '../web/item-href.ts';
import { builtIn, clockPage, laneBars } from './clock.ts';
import type { Against, Region, ReviewCard, ReviewEpic, ReviewFinding, ReviewLeft, ReviewMade, ReviewPage, ReviewPicture, ReviewSaid } from './contract.ts';
import { piecesOf, whoAsked, type PieceItem } from './pieces.ts';
import { ruleHome } from './rule.ts';
import { fileSrc, PLAN_ORDER, refTo, SCREENS_MAX, screensOf, SHIPPED_SQL, type ShippedItem } from './screens.ts';

/** The page whose layer holds a review's comments: the plan's own, at its review, so they never mix with comments on the page itself. */
export const reviewLayer = (slug: string, key: string): string => `${itemHref(slug, key)}#review`;

/** Work still to do, as its Start reads it. */
const leftTo = (i: ShippedItem & { readonly class: string }): ReviewLeft => ({ ...refTo(i), ...(i.class === 'in-progress' ? { going: true as const } : {}) });

/** What the check wrote of one picture (check.ts). */
export interface KeptFinding {
  readonly says: string;
  readonly region?: Region;
  readonly against: { readonly item: string; readonly file: string; readonly region?: Region } | { readonly line: string; readonly ref: string; readonly program: string };
}

interface CheckRow {
  readonly item_id: string;
  readonly file_id: string;
  readonly screen: string;
  readonly ended: boolean;
  readonly outcome: string | null;
  readonly n: number;
  readonly findings: readonly KeptFinding[];
}

const checksOf = (db: Db, planId: string): Promise<CheckRow[]> => db.query<CheckRow>('select item_id, file_id, screen, ended_at is not null as ended, outcome, n, findings from review_checks where plan_id = $1 order by n, id', [planId]);

/** The findings on work the reader sees, in the order of the work. */
function findingsOf(rows: readonly CheckRow[], byId: ReadonlyMap<string, ShippedItem>): ReviewFinding[] {
  return rows.flatMap((r) => {
    const i = byId.get(r.item_id);
    if (!i) return [];
    return r.findings.map((f, n): ReviewFinding => {
      const against: Against = 'file' in f.against ? { drawing: { item: f.against.item, file: f.against.file, src: fileSrc(f.against.item, f.against.file), screen: r.screen }, ...(f.against.region ? { region: f.against.region } : {}) } : f.against;
      return { id: `${r.file_id}:${n}`, says: f.says, item: refTo(i), shipped: { item: i.key, file: r.file_id, src: fileSrc(i.key, r.file_id), screen: r.screen }, ...(f.region ? { region: f.region } : {}), against };
    });
  });
}

/** What a review comment sat on, as a page draws it again. */
export function placeOf(a: PartAnchor): { readonly place: string; readonly on?: { readonly picture: ReviewPicture; readonly region?: Region } } {
  if (a.kind === 'picture') return { place: a.screen, on: { picture: { item: a.item, file: a.file, src: fileSrc(a.item, a.file), screen: a.screen }, ...(a.region ? { region: a.region } : {}) } };
  return { place: a.kind === 'epic' ? a.title : anchorLabel(a) };
}

interface Visible {
  readonly sql: string;
  readonly params: readonly unknown[];
}

interface SaidRow extends ShippedItem {
  readonly comment: string;
  readonly anchor: PartAnchor;
  readonly body: string;
}

/** What the owner said in earlier reviews that this sprint did something about: work of theirs that shipped in it, or outside any plan while it ran. */
async function saidBefore(ctx: AppContext, plan: ItemState, vis: Visible): Promise<ReviewSaid[]> {
  if (plan.owner?.kind !== 'user') return [];
  const rows = await ctx.dbRead.query<SaidRow>(
    `select c.id as comment, c.anchor, c.body, i.id, i.key, i.title, w.slug as workspace, i.parent_id, i.ticks
       from page_comments c join items i on i.id = c.item_id join workspaces w on w.id = i.workspace_id
      where c.user_id = $1 and i.org_id = $2 and i.class = 'done' and (i.plan_id = $3 or (i.plan_id is null and i.state_since between $4 and $5)) and ${vis.sql} order by c.created_at, c.id`,
    [plan.owner.id, plan.orgId, plan.id, plan.began ?? plan.createdAt, plan.stateSince, ...vis.params],
  );
  const screens = [...(await screensOf(ctx.dbRead, rows)).values()].flat();
  return rows.map((r) => {
    const { place, on } = placeOf(r.anchor);
    const own = screens.filter((s) => s.after.item === r.key);
    const now = (own.find((s) => s.name.toLowerCase() === place.toLowerCase()) ?? own.at(-1))?.after;
    return { id: r.comment, words: r.body, ...(on ? { on } : {}), ...(now ? { now } : {}), by: refTo(r) };
  });
}

interface MadeRow {
  readonly comment: string;
  readonly anchor: PartAnchor;
  readonly body: string;
  readonly key: string | null;
  readonly title: string | null;
  readonly workspace: string | null;
  readonly class: string | null;
  readonly plan: string | null;
  readonly prefix: string | null;
  readonly number: number | null;
  readonly home: string | null;
}

/** The comments of this review with what each became: its work, as the reader may see it and where it waits now, and the rule that keeps it. */
async function madeOf(ctx: AppContext, p: Principal, plan: ItemState, vis: Visible): Promise<ReviewMade[]> {
  const { made = [], kept = [] } = plan.review?.ended ?? {};
  if (!made.length && !kept.length) return [];
  const [rows, open] = await Promise.all([
    ctx.dbRead.query<MadeRow>(
      `select c.id as comment, c.anchor, c.body, i.key, i.title, w.slug as workspace, i.class, pl.title as plan, r.prefix, d.number, r.workspace_id as home
         from page_comments c left join items i on i.id = c.item_id and i.org_id = $3 and ${vis.sql} left join workspaces w on w.id = i.workspace_id left join items pl on pl.id = i.plan_id
         left join decisions d on d.id = c.record_id left join decision_registries r on r.id = d.registry_id and r.org_id = $3
        where c.item_id = any($1::text[]) or c.record_id = any($2::text[]) order by c.n, c.id`,
      [[...made], [...kept], plan.orgId, ...vis.params],
    ),
    accessibleWorkspaces(ctx.dbRead, p),
  ]);
  const slugs = new Map(open.map((w) => [w.id, w.slug]));
  const homes = [...new Set(rows.flatMap((r) => (r.home && slugs.has(r.home) ? [r.home] : [])))];
  const bound = new Map(await Promise.all(homes.map(async (id): Promise<[string, string]> => [id, (await boundBy(ctx.dbRead, plan.orgId, id)).name])));
  return rows.flatMap((r): ReviewMade[] => {
    const work = r.key && r.title && r.workspace ? { ...refTo({ key: r.key, title: r.title, workspace: r.workspace }), ...(r.class === 'done' ? { done: true as const } : {}), ...(r.plan ? { plan: r.plan } : {}) } : undefined;
    const standard = r.home ? bound.get(r.home) : undefined;
    const rule = standard && r.prefix && r.number !== null ? { url: recordUrl(slugs.get(r.home!)!, refOf({ prefix: r.prefix, number: r.number })), standard } : undefined;
    return work || rule ? [{ id: r.comment, words: r.body, place: placeOf(r.anchor).place, ...(work ? { work } : {}), ...(rule ? { rule } : {}) }] : [];
  });
}

/** The owner's next draft plan, which a comment's work joins: the one that starts first, else the newest. */
export async function nextDraft(db: Db, orgId: string, ownerId: string): Promise<{ readonly key: string; readonly title: string } | undefined> {
  const rows = await db.query<{ key: string; title: string }>(
    `select i.key, i.title from items i join item_kinds k on k.id = i.kind_id
      where i.org_id = $1 and k.root = 'plan' and i.class = 'not-started' and i.state <> 'aside' and i.owner_kind = 'user' and i.owner_id = $2
      order by i.labels ->> 'start' nulls last, i.created_at desc limit 1`,
    [orgId, ownerId],
  );
  return rows[0];
}

/** What a piece of work says it did, in a sentence: its showcase's own, else the first of its body. */
export const saysOf = (r: { readonly showcase: Showcase | null; readonly body: string | null }): string | undefined => (r.showcase?.verdict === 'made' ? r.showcase.sentence : excerptOf(r.body ?? '') || undefined);

/** Work the plan held, with what the page reads from it. */
interface HeldRow extends PieceItem {
  readonly class: string;
  readonly showcase: Showcase | null;
}

const heldSql = (vis: Visible): string =>
  `select i.id, i.key, i.title, w.slug as workspace, i.parent_id, i.ticks, i.class, i.showcase, i.labels ->> 'type' as type, b.text as body
     from items i join workspaces w on w.id = i.workspace_id left join item_bodies b on b.id = i.body_id where i.org_id = $1 and i.id = any($2::text[]) and ${vis.sql} ${PLAN_ORDER}`;

interface PartRow {
  readonly parent_id: string;
  readonly done: number;
  readonly of: number;
}

/** How far each epic is: its parts that are done, and the open ones the reader may see. */
async function partsOf(db: Db, orgId: string, epics: readonly string[], vis: Visible): Promise<Map<string, NonNullable<ReviewEpic['parts']>>> {
  if (!epics.length) return new Map();
  const [counts, left] = await Promise.all([
    db.query<PartRow>(`select c.parent_id, (count(*) filter (where c.class = 'done'))::int as done, count(*)::int as of from items c where c.parent_id = any($1::text[]) and c.class <> 'parked' and not ${stepPartSql('c.parent_id')} group by 1`, [epics]),
    db.query<ShippedItem & { readonly class: string }>(
      `select i.id, i.key, i.title, w.slug as workspace, i.parent_id, i.ticks, i.class from items i join workspaces w on w.id = i.workspace_id join item_kinds k on k.id = i.kind_id
        where i.org_id = $1 and i.parent_id = any($2::text[]) and i.class not in ('done', 'parked') and coalesce(k.root, '') <> 'task' and ${vis.sql} order by i.rank collate "C" nulls last, i.key`,
      [orgId, epics, ...vis.params],
    ),
  ]);
  return new Map(counts.map((c) => [c.parent_id, { done: c.done, of: c.of, left: left.filter((l) => l.parent_id === c.parent_id).map(leftTo) }]));
}

/** The item a showcase of the sprint is asked of: its one epic or its one piece of work, once that is done, else the sprint itself: a page waits for its item to be done. None where no job `made` one. */
function showcaseOf(made: boolean, plan: ItemState, slug: string, solo: HeldRow | undefined): { readonly showcase?: ReviewPage['showcase']; readonly says?: string } {
  const of = solo?.class === 'done' ? solo : { key: plan.key, workspace: slug, showcase: plan.showcase, class: plan.class };
  const s = of.showcase;
  const page = s?.verdict === 'made' ? showcasePath(of.workspace, of.key) : undefined;
  const pending = s && s.verdict !== 'none' && s.ask && (s.verdict === 'asked' || s.ask.at > s.at);
  return {
    ...(of.class === 'done' && (made || page) ? { showcase: { item: of.key, ...(made ? { makes: true as const } : {}), ...(page ? { page } : {}), ...(pending ? { asked: s.ask!.audience ? { for: s.ask!.audience } : {} } : {}) } } : {}),
    ...(s?.verdict === 'made' ? { says: s.sentence } : {}),
  };
}

/** The work of a finished plan by epic: each piece under the epic that holds it, an epic the plan held itself before its parts, and last the work that is part of none. */
function groupsOf(shipped: readonly HeldRow[], epics: ReadonlyMap<string, HeldRow>): { readonly epic?: HeldRow; readonly items: readonly HeldRow[] }[] {
  const by = new Map<string, HeldRow[]>();
  const parents = new Set(shipped.map((i) => i.parent_id));
  for (const i of shipped) {
    const at = parents.has(i.id) ? i.id : i.parent_id && epics.has(i.parent_id) ? i.parent_id : '';
    by.set(at, at === i.id ? [i, ...(by.get(at) ?? [])] : [...(by.get(at) ?? []), i]);
  }
  return [...by].sort(([a], [b]) => (a ? 0 : 1) - (b ? 0 : 1)).map(([id, items]) => ({ ...(id ? { epic: epics.get(id)! } : {}), items }));
}

/** When a review ended, as a sentence reads it: at 2:14 PM today, on Dec 28 before. */
const endedWhen = (at: string, today: string): string => (dayOf(at) === today ? `at ${minuteText(at)}` : `on ${calendarDay(dayOf(at), today)}`);

/** A closed plan as its page reads it, for whoever may see it: open for its owner to review, over, or from before a plan asked for a review. None for one that is not closed. */
export async function reviewPageOf(ctx: AppContext, p: Principal, plan: ItemState, slug: string, today: string = dayOf()): Promise<ReviewPage | undefined> {
  if (plan.class !== 'done' && plan.class !== 'parked') return undefined;
  const db = ctx.dbRead;
  const [facts, reach] = await Promise.all([planReview(db, plan.id), reachOf(ctx, p)]);
  if (!facts) return undefined;
  const vis = visibleWhere(reach, 3);
  const ids = facts.work.map((w) => w.id);
  const rows = await db.query<HeldRow>(heldSql(vis), [plan.orgId, ids, ...vis.params]);
  const byId = new Map(rows.map((r) => [r.id, r]));
  const work = facts.work.flatMap((w) => (byId.has(w.id) ? [{ ...w, item: byId.get(w.id)! }] : []));
  const outcome = new Map(work.map((w) => [w.id, w]));
  // In the order they were begun, so the clock and the work under it read one way down.
  const begun = (id: string): number => Math.min(...(outcome.get(id)?.lane?.built ?? []).map((s) => s.from));
  const shipped = facts.never ? [] : rows.filter((r) => outcome.get(r.id)!.outcome === 'shipped').sort((a, b) => (begun(a.id) === begun(b.id) ? 0 : begun(a.id) - begun(b.id)));
  const { ended } = plan.review ?? {};
  const state = plan.review ? (ended ? 'over' : 'open') : 'past';
  const yours = isOwner(plan.owner, p) && !p.module && !p.viewAs;
  const parents = [...new Set(shipped.flatMap((i) => i.parent_id ?? []))];
  const [screens, checks, above, parts, said, made, next, home, asks, carries, writes] = await Promise.all([
    screensOf(db, shipped),
    checksOf(db, plan.id),
    parents.length ? db.query<HeldRow>(heldSql(vis), [plan.orgId, parents, ...vis.params]) : [],
    partsOf(db, plan.orgId, parents, vis),
    state === 'open' ? saidBefore(ctx, plan, visibleWhere(reach, 6)) : [],
    madeOf(ctx, p, plan, visibleWhere(reach, 4)),
    state === 'open' && plan.owner?.kind === 'user' ? nextDraft(db, plan.orgId, plan.owner.id) : undefined,
    yours && !facts.never ? ruleHome(ctx, p, plan) : undefined,
    db.query<{ item_id: string; at: string; to: unknown }>("select item_id, to_json(at) #>> '{}' as at, data -> 'to' as to from item_events where item_id = any($1::text[]) and type = 'asked' order by position", [rows.map((r) => r.id)]),
    carriedCounts(db, work.filter((w) => w.outcome === 'moved').map((w) => w.id)),
    showcasesMade(db, plan.orgId),
  ]);
  const askedIds = asks.flatMap((a) => (Array.isArray(a.to) ? (a.to as readonly { readonly kind: string; readonly id: string }[]).flatMap((o) => (o.kind === 'user' ? [o.id] : [])) : []));
  const names = await people(ctx, [...new Set([...(plan.owner?.kind === 'user' ? [plan.owner.id] : []), ...(ended ? [ended.by] : []), ...askedIds])]);
  const who = whoAsked(p.userId, names);
  const epicsById = new Map([...above, ...shipped].map((e) => [e.id, e]));
  const groups = groupsOf(shipped, epicsById);
  const all = [...screens.values()].flat();
  const pieces = await piecesOf(db, plan.orgId, shipped, all, new Map(work.map((w) => [w.id, { added: w.added === true, built: w.lane ? builtIn(w.lane) : 0 }])), facts.clock, who);
  const solo = groups.length === 1 ? (groups[0]!.epic ?? (shipped.length === 1 ? shipped[0] : undefined)) : undefined;
  const { showcase, says } = showcaseOf(writes, plan, slug, solo);
  const owner = plan.owner?.kind === 'user' ? names.get(plan.owner.id) : undefined;
  const waited = work.filter((w) => w.lane?.you.length);
  const waitedOn = [...new Set(asks.filter((a) => waited.some((w) => w.id === a.item_id) && facts.clock && Date.parse(a.at) < facts.clock.to).map((a) => who(a.to)))];
  const lanes = work.length > 1 || work.some((w) => w.outcome !== 'shipped') ? [...shipped.map((r) => outcome.get(r.id)!), ...work.filter((w) => w.outcome !== 'shipped')] : [];
  const { clock } = facts;
  const missed = checks.filter((c) => c.outcome === 'failed');
  const count = (o: ReviewWork['outcome']): number => facts.work.filter((w) => w.outcome === o).length;
  return {
    state,
    layer: reviewLayer(slug, plan.key),
    ...(ended ? { ended: { how: ended.how, by: ended.by === p.userId ? 'You' : (names.get(ended.by) ?? 'Someone'), when: endedWhen(ended.at, today) } } : {}),
    ...(yours ? { yours: true as const } : {}),
    ...(owner && !yours ? { owner } : {}),
    ...(says ? { says } : {}),
    counts: { held: facts.promised, added: facts.added, shipped: facts.shipped, moved: facts.moved, removed: facts.removed, dropped: count('dropped'), open: count('open'), ...(facts.next ? { next: facts.next } : {}) },
    ...(clock
      ? {
          clock: {
            ...clockPage(clock, today),
            ...(waited.length ? { asked: { pieces: waited.length, who: waitedOn.length === 1 ? waitedOn[0]! : 'people' } } : {}),
            lanes: lanes.map((w) => {
              const built = w.lane ? builtIn(w.lane) : 0;
              const times = carries.get(w.id) ?? 0;
              return { ...refTo(w.item), outcome: w.outcome, bars: w.lane ? laneBars(w.lane, clock) : [], ...(built ? { built } : {}), ...(w.outcome === 'moved' && times >= 2 ? { carried: carriedText(times) } : {}) };
            }),
          },
        }
      : {}),
    ...(facts.never ? { never: { todo: work.filter((w) => w.item.class !== 'done' && w.item.class !== 'parked').map((w) => leftTo(w.item)), shipped: work.filter((w) => w.item.class === 'done').map((w) => refTo(w.item)) } } : {}),
    ...(sproutConfigured(ctx.config) && checks.some((c) => !c.ended) ? { checking: true as const } : {}),
    ...(missed.length ? { unchecked: { n: missed.length, ...(state === 'open' && yours && sproutConfigured(ctx.config) && missed.some((c) => c.n <= SCREENS_MAX) ? { again: true as const } : {}) } } : {}),
    findings: findingsOf(checks, byId),
    said,
    epics: groups.map(({ epic, items }): ReviewEpic => {
      const page = epic?.showcase?.verdict === 'made' ? { page: showcasePath(epic.workspace, epic.key) } : {};
      const sentence = epic && epic !== solo && epic.showcase?.verdict === 'made' ? { says: epic.showcase.sentence } : {};
      return { ...(epic ? { epic: refTo(epic) } : {}), ...sentence, ...page, ...(epic && parts.has(epic.id) ? { parts: parts.get(epic.id)! } : {}), pieces: items.map((i) => pieces.get(i.id)!) };
    }),
    ...(next ? { goes: next.title } : {}),
    ...(home ? { rules: { of: home.of, url: home.url } } : {}),
    ...(showcase && !facts.never ? { showcase } : {}),
    ...(made.length ? { made } : {}),
  };
}

/** How many pictures an Inbox card shows. */
const CARD_PICTURES = 4;

/** The figures of each open review among these plans, by the plan's key, as its owner's Inbox says them. */
export async function reviewCards(db: Db, orgId: string, keys: readonly string[]): Promise<Map<string, ReviewCard>> {
  if (!keys.length) return new Map();
  const plans = await db.query<{ id: string; key: string; title: string; at: Date }>("select id, key, title, state_since as at from items where org_id = $1 and key = any($2::text[]) and review is not null and not (review ? 'ended')", [orgId, [...keys]]);
  const out = new Map<string, ReviewCard>();
  for (const plan of plans) {
    const items = await db.query<ShippedItem>(`${SHIPPED_SQL} ${PLAN_ORDER}`, [orgId, plan.id]);
    const screens = [...(await screensOf(db, items)).values()].flat();
    const off = (await checksOf(db, plan.id)).filter((c) => c.findings.length).length;
    out.set(plan.key, { plan: plan.title, finished: plan.at.toISOString(), shipped: items.length, screens: screens.length, off, pictures: screens.slice(0, CARD_PICTURES).map((s) => ({ name: s.name, src: s.after.src })) });
  }
  return out;
}

