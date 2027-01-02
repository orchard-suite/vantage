/**
 * An item's current state as a read takes it (VAN-3006): its row and its
 * links, in one statement. A read asks through the request's loader, so the
 * states and keys asked side by side are read together (VAN-3123); a write
 * reads its own inside its transaction.
 */
import type { Go } from './go.ts';
import type { Review } from './review-shape.ts';
import type { Failed } from './failed-shape.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { byId } from '../load/loader.ts';
import { KEY_SHAPE } from './keys.ts';
import type { Discarded, ItemLink, ItemState, LabelValue, LinkRel, LiveRun, Question, Submitted } from './state.ts';
import type { AnswerFor, Waiter } from './wake-shape.ts';
import type { Grade } from './grade.ts';
import type { Footing } from './footing.ts';
import type { Tick } from './criteria.ts';
import type { StandingStep } from './next-step.ts';
import type { SelfStart } from './plan-auto.ts';
import type { TicketPlay } from './ticket-play.ts';

export interface ItemRow {
  readonly id: string;
  readonly org_id: string;
  readonly kind_id: string;
  readonly workspace_id: string;
  readonly series_id: string;
  readonly number: number;
  readonly key: string;
  readonly ref: string | null;
  readonly title: string;
  readonly state: string;
  readonly class: ItemState['class'];
  readonly asker_id: string | null;
  readonly askers: string[];
  readonly next: StandingStep | null;
  readonly play: TicketPlay | null;
  readonly auto: SelfStart | null;
  readonly asker_agent: string | null;
  readonly submitted: Submitted | null;
  readonly entered_from: string | null;
  readonly holders: string[];
  readonly labels: Record<string, LabelValue>;
  readonly revision: string | null;
  readonly body_id: string | null;
  readonly claim_user: string | null;
  readonly claim_until: Date | null;
  readonly claim_agent: string | null;
  readonly claim_run: string | null;
  readonly resume_agent: string | null;
  readonly resume_run: string | null;
  readonly resume_until: Date | null;
  readonly resume_woke: boolean;
  readonly waiter: Waiter | null;
  readonly answer: AnswerFor | null;
  readonly failed: Failed | null;
  readonly reached: ItemState['reached'];
  readonly showcase: ItemState['showcase'];
  readonly live: LiveRun | null;
  readonly owner_kind: 'user' | 'team' | null;
  readonly owner_id: string | null;
  readonly delegated_agent: string | null;
  readonly delegated_user: string | null;
  readonly delegated_by: string | null;
  readonly held_back: boolean;
  readonly scope: string | null;
  readonly worked_by: string[];
  readonly worked_in: Record<string, string> | null;
  readonly watchers: string[];
  readonly runs: number;
  readonly rank: string | null;
  readonly plan_id: string | null;
  readonly plan_rank: string | null;
  readonly tags: string[] | null;
  readonly open: boolean;
  readonly shares: Record<string, number> | null;
  readonly go: Go | null;
  readonly review: Review | null;
  readonly position: string | number;
  readonly events: number;
  readonly notes: number;
  readonly files: number;
  readonly state_since: Date;
  readonly began: Date | null;
  /** The attested day, read as text so no time zone touches it. */
  readonly attested_day: string | null;
  readonly grade: Grade | null;
  readonly discarded: Discarded | null;
  readonly footing: Footing | null;
  readonly ticks: readonly Tick[] | null;
  readonly questions: readonly Question[] | null;
  readonly created_at: Date;
  readonly updated_at: Date;
  readonly tracked_at: Date | null;
  readonly active_at: Date;
}

const iso = (d: Date | string): string => (d instanceof Date ? d.toISOString() : new Date(d).toISOString());

type LinkRow = { item_id: string; rel: LinkRel; target: string; share: number | null };
const linkOf = (l: LinkRow): ItemLink => ({ rel: l.rel, target: l.target, ...(l.share !== null ? { share: Number(l.share) } : {}) });

export async function stateById(db: Db, id: string, lock = false): Promise<ItemState | undefined> {
  const row = await maybe<ItemRow>(db, `select *, to_char(attested, 'YYYY-MM-DD') as attested_day from item_rows where id = $1${lock ? ' for update' : ''}`, [id]);
  if (!row) return undefined;
  const links = await db.query<LinkRow>('select item_id, rel, target, share from item_links where item_id = $1 order by ord', [id]);
  return stateOf(row, links.map(linkOf));
}

/** One item's state, read with the request's other states in one statement (VAN-3123). A read's state: a write reads its own inside its transaction. */
export async function stateRead(db: Db, id: string): Promise<ItemState | undefined> {
  return byId('item-state', id, STATE_TABLES, async (ids) => new Map((await statesByIds(db, ids)).map((s) => [s.id, s])));
}

/** The item a key names, now or once (keys.ts), read with the request's other keys in one statement that reads its state too (VAN-3123). */
export async function stateByKeyRead(db: Db, orgId: string, key: string): Promise<ItemState | undefined> {
  const k = key.trim().toUpperCase();
  if (!KEY_SHAPE.test(k)) return undefined;
  return byId(`item-state-key\n${orgId}`, k, [...STATE_TABLES, 'item_keys'], async (keys) => {
    const rows = await db.query<StateRow & { asked: string }>(`select k.key as asked, ${STATE_COLUMNS} from item_keys k join item_rows r on r.id = k.item_id where k.org_id = $1 and k.key = any($2::text[])`, [orgId, [...keys]]);
    return new Map(rows.map((r) => [r.asked, stateOfRow(r)]));
  });
}

const STATE_TABLES = ['item_rows', 'item_links'];
/** An item's row with its links in their order, as one row. */
const STATE_COLUMNS = `r.*, to_char(r.attested, 'YYYY-MM-DD') as attested_day, coalesce((select json_agg(json_build_object('item_id', l.item_id, 'rel', l.rel, 'target', l.target, 'share', l.share) order by l.ord) from item_links l where l.item_id = r.id), '[]') as links_of`;
type StateRow = ItemRow & { links_of: LinkRow[] };
const stateOfRow = (r: StateRow): ItemState => stateOf(r, r.links_of.map(linkOf));

/** Many items' states in one read, in the order of the ids asked; an id with no item is left out. */
export async function statesByIds(db: Db, ids: readonly string[]): Promise<ItemState[]> {
  if (!ids.length) return [];
  const byId = new Map((await db.query<StateRow>(`select ${STATE_COLUMNS} from item_rows r where r.id = any($1::text[])`, [[...ids]])).map((r) => [r.id, r]));
  return ids.flatMap((id) => {
    const row = byId.get(id);
    return row ? [stateOfRow(row)] : [];
  });
}

function stateOf(row: ItemRow, links: ItemLink[]): ItemState {
  return {
    id: row.id,
    orgId: row.org_id,
    kindId: row.kind_id,
    workspaceId: row.workspace_id,
    series: row.series_id,
    number: Number(row.number),
    key: row.key,
    ref: row.ref,
    title: row.title,
    state: row.state,
    class: row.class,
    askerId: row.asker_id,
    askers: row.askers ?? [],
    next: row.next ?? null,
    play: row.play ?? null,
    auto: row.auto ?? null,
    askerAgent: row.asker_agent,
    submitted: row.submitted,
    enteredFrom: row.entered_from,
    holders: row.holders,
    labels: row.labels,
    revision: row.revision,
    bodyId: row.body_id,
    claim: row.claim_user && row.claim_until ? { userId: row.claim_user, agentId: row.claim_agent, run: row.claim_run ?? `user:${row.claim_user}`, until: iso(row.claim_until) } : null,
    resume: row.resume_agent && row.resume_run && row.resume_until ? { agentId: row.resume_agent, run: row.resume_run, until: iso(row.resume_until), ...(row.resume_woke ? { woke: true as const } : {}) } : null,
    waiter: row.waiter,
    answer: row.answer ?? null,
    failed: row.failed ?? null,
    reached: row.reached ?? null,
    showcase: row.showcase ?? null,
    owner: row.owner_kind && row.owner_id ? { kind: row.owner_kind, id: row.owner_id } : null,
    delegate: row.delegated_by ? { agentId: row.delegated_agent, userId: row.delegated_user, by: row.delegated_by } : null,
    heldBack: row.held_back,
    live: row.live ?? null,
    scope: row.scope,
    workedBy: row.worked_by ?? [],
    workedIn: row.worked_in ?? {},
    watchers: row.watchers ?? [],
    runs: Number(row.runs),
    rank: row.rank,
    plan: row.plan_id ? { id: row.plan_id, rank: row.plan_rank ?? '' } : null,
    tags: row.tags ?? [],
    open: row.open,
    shares: row.shares ?? {},
    go: row.go ?? null,
    review: row.review ?? null,
    links,
    position: Number(row.position),
    events: Number(row.events),
    notes: Number(row.notes),
    files: Number(row.files),
    stateSince: iso(row.state_since),
    began: row.began ? iso(row.began) : null,
    attested: row.attested_day,
    grade: row.grade,
    discarded: row.discarded ?? null,
    footing: row.footing ?? null,
    ticks: row.ticks ?? [],
    questions: row.questions ?? [],
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
    trackedAt: row.tracked_at ? iso(row.tracked_at) : null,
    activeAt: iso(row.active_at),
  };
}
