/**
 * The review page of a finished sprint (VAN-3211), read fresh from what the
 * hub holds: nothing of it is kept apart. What does not match comes first
 * (check.ts finds it), then what its owner said last time beside what was
 * done about it, then each finished epic with its screens, then what
 * changed with no picture to show it.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { dayOf, nearDay, calendarDay } from '../day.ts';
import { excerptOf } from '../desk/stage.ts';
import { sproutConfigured } from '../sprout/credential.ts';
import { anchorLabel, type PartAnchor } from '../page-comments/contract.ts';
import { reachOf, visibleWhere } from '../tracking/access.ts';
import { people } from '../tracking/item-turn.ts';
import { isOwner } from '../tracking/owner.ts';
import { showcasePath } from '../tracking/showcase-rules.ts';
import type { Showcase } from '../tracking/showcase-shape.ts';
import type { ItemState } from '../tracking/state.ts';
import { itemHref } from '../web/item-href.ts';
import type { Against, Region, ReviewCard, ReviewEpic, ReviewFinding, ReviewMade, ReviewPage, ReviewPicture, ReviewSaid } from './contract.ts';
import { fileSrc, PLAN_ORDER, refTo, screensOf, SHIPPED_SQL, unseenOf, type ShippedItem } from './screens.ts';

/** The page whose layer holds a review's comments: the plan's own, at its review, so they never mix with comments on the page itself. */
export const reviewLayer = (slug: string, key: string): string => `${itemHref(slug, key)}#review`;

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
  readonly findings: readonly KeptFinding[];
}

const checksOf = (db: Db, planId: string): Promise<CheckRow[]> => db.query<CheckRow>('select item_id, file_id, screen, ended_at is not null as ended, outcome, findings from review_checks where plan_id = $1 order by n, id', [planId]);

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
export function placeOf(a: PartAnchor): { readonly place: string; readonly epic?: string; readonly on?: { readonly picture: ReviewPicture; readonly region?: Region } } {
  if (a.kind === 'picture') return { place: a.screen, on: { picture: { item: a.item, file: a.file, src: fileSrc(a.item, a.file), screen: a.screen }, ...(a.region ? { region: a.region } : {}) } };
  if (a.kind === 'epic') return { place: anchorLabel(a), epic: a.key };
  return { place: '' };
}

interface MadeRow extends ShippedItem {
  readonly comment: string;
  readonly anchor: PartAnchor;
  readonly body: string;
  readonly plan: string | null;
  readonly plan_class: string | null;
}

const MADE_SQL = `select c.id as comment, c.anchor, c.body, i.id, i.key, i.title, w.slug as workspace, i.parent_id, i.ticks, pl.title as plan, pl.class as plan_class
  from page_comments c join items i on i.id = c.item_id join workspaces w on w.id = i.workspace_id left join items pl on pl.id = i.plan_id`;

/** What the owner said in earlier reviews that this sprint did something about: work of theirs that shipped in it, or outside any plan while it ran. */
async function saidBefore(ctx: AppContext, plan: ItemState, vis: { readonly sql: string; readonly params: readonly unknown[] }): Promise<ReviewSaid[]> {
  if (plan.owner?.kind !== 'user') return [];
  const rows = await ctx.dbRead.query<MadeRow>(
    `${MADE_SQL} where c.user_id = $1 and i.org_id = $2 and i.class = 'done' and (i.plan_id = $3 or (i.plan_id is null and i.state_since between $4 and $5)) and ${vis.sql} order by c.created_at, c.id`,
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

/** The comments of this review with the work each became, and where that work waits now. */
async function madeOf(ctx: AppContext, plan: ItemState, vis: { readonly sql: string; readonly params: readonly unknown[] }): Promise<ReviewPage['made']> {
  const ids = plan.review?.ended?.made ?? [];
  if (!ids.length) return undefined;
  const rows = await ctx.dbRead.query<MadeRow>(`${MADE_SQL} where c.item_id = any($1::text[]) and i.org_id = $2 and ${vis.sql} order by c.n, c.id`, [[...ids], plan.orgId, ...vis.params]);
  if (!rows.length) return undefined;
  const plans = [...new Set(rows.map((r) => r.plan))];
  const [one] = plans;
  const where = plans.length > 1 || !one ? 'In the backlog. Nothing starts until you start it.' : rows[0]!.plan_class === 'not-started' ? `In ${one}, which has not started. Nothing starts until you start it.` : `In ${one}.`;
  return { rows: rows.map((r): ReviewMade => ({ id: r.comment, words: r.body, ...placeOf(r.anchor), item: refTo(r) })), where };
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

interface EpicRow {
  readonly id: string;
  readonly key: string;
  readonly title: string;
  readonly workspace: string;
  readonly showcase: Showcase | null;
  readonly body: string | null;
}

/** What a piece of work says it did, in a sentence: its showcase's own, else the first of its body. */
export const saysOf = (r: Pick<EpicRow, 'showcase' | 'body'>): string | undefined => (r.showcase?.verdict === 'made' ? r.showcase.sentence : excerptOf(r.body ?? '') || undefined);

/** The review of a finished plan as the reader may see it; none for a plan that asks for none. */
export async function reviewPageOf(ctx: AppContext, p: Principal, plan: ItemState, slug: string, today: string = dayOf()): Promise<ReviewPage | undefined> {
  if (!plan.review) return undefined;
  const reach = await reachOf(ctx, p);
  const vis = visibleWhere(reach, 3);
  const items = await ctx.dbRead.query<ShippedItem>(`${SHIPPED_SQL} and ${vis.sql} ${PLAN_ORDER}`, [plan.orgId, plan.id, ...vis.params]);
  const groups = [...new Set(items.map((i) => i.parent_id ?? i.id))];
  const yours = isOwner(plan.owner, p) && !p.module && !p.viewAs;
  const seen = visibleWhere(reach, 2);
  const [screens, unseen, checks, epics, said, made, next, names] = await Promise.all([
    screensOf(ctx.dbRead, items),
    unseenOf(ctx.dbRead, plan.orgId, items),
    checksOf(ctx.dbRead, plan.id),
    ctx.dbRead.query<EpicRow>(`select i.id, i.key, i.title, w.slug as workspace, i.showcase, b.text as body from items i join workspaces w on w.id = i.workspace_id left join item_bodies b on b.id = i.body_id where i.id = any($1::text[]) and ${seen.sql}`, [groups, ...seen.params]),
    saidBefore(ctx, plan, visibleWhere(reach, 6)),
    madeOf(ctx, plan, visibleWhere(reach, 3)),
    plan.owner?.kind === 'user' && !plan.review.ended ? nextDraft(ctx.dbRead, plan.orgId, plan.owner.id) : undefined,
    people(ctx, [plan.owner?.kind === 'user' ? plan.owner.id : null, plan.review.ended?.by ?? null]),
  ]);
  const byId = new Map(items.map((i) => [i.id, i]));
  const epicOf = new Map(epics.map((e) => [e.id, e]));
  const drawn = groups.flatMap((g): ReviewEpic[] => {
    const e = epicOf.get(g);
    const own = screens.get(g) ?? [];
    // Work in no epic shows when it changed a screen; the rest of it is in how the sprint went.
    if (!e || (byId.has(g) && !own.length)) return [];
    const says = saysOf(e);
    return [{ ...refTo(e), ...(says ? { says } : {}), ...(e.showcase?.verdict === 'made' ? { page: showcasePath(e.workspace, e.key) } : {}), ...(byId.has(g) ? { alone: true as const } : {}), screens: own }];
  });
  const { ended } = plan.review;
  const owner = plan.owner?.kind === 'user' ? names.get(plan.owner.id) : undefined;
  return {
    layer: reviewLayer(slug, plan.key),
    ...(ended ? { ended: { how: ended.how, by: ended.by === p.userId ? 'You' : (names.get(ended.by) ?? 'Someone'), when: nearDay(dayOf(ended.at), today) } } : {}),
    ...(yours ? { yours: true as const } : {}),
    ...(owner && !yours ? { owner } : {}),
    finished: calendarDay(dayOf(plan.stateSince), today),
    shipped: items.length,
    screens: [...screens.values()].flat().length,
    ...(sproutConfigured(ctx.config) && checks.some((c) => !c.ended) ? { checking: true as const } : {}),
    ...(checks.some((c) => c.outcome === 'failed') ? { unchecked: checks.filter((c) => c.outcome === 'failed').length } : {}),
    findings: findingsOf(checks, byId),
    said,
    epics: drawn,
    unseen,
    ...(next ? { goes: next.title } : {}),
    ...(made ? { made } : {}),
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

