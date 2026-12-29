/**
 * The marks of a person's conversations (VAN-5087): for each one opened on
 * an item, the job it was opened for, the item, and where the two stand.
 * Read with the list each time, for the reader: an item they may no longer
 * see gives no mark. Beside it, the space the conversation belongs to: its
 * item's, or that of the record, the document, or the space job's run it was
 * opened on. What only an open step's conversation at rest needs
 * (its plan, and whose press ends it) is read for those alone, by the same
 * gate the item's page asks.
 */
import type { Principal } from '../auth/principal.ts';
import { accessibleWorkspaces } from '../authz.ts';
import type { AppContext } from '../context.ts';
import { HttpError } from '../http.ts';
import { findItem, reachOf, visibleWhere, type Reach } from '../tracking/access.ts';
import { membersOf, openMoves } from '../tracking/gate.ts';
import { kindById, rootOf, stateOf, type KindDef } from '../tracking/kinds.ts';
import { listed, planMove, planOfItem, stepJob } from '../tracking/plan-ready.ts';
import type { Question } from '../tracking/state.ts';
import { itemHref } from '../web/item-href.ts';
import { spaceName } from '../web/library.ts';
import { ASKED, NO_TURN, OVER, OVER_AT, STEP_OPEN } from './chat-step.ts';
import type { ChatMark, ChatStand } from './mark-shape.ts';
import { summaryOf, type ConversationRow } from './store.ts';
import type { ConversationSummary } from './contract.ts';
import { GOES_AT, READY } from './tidy.ts';

/** The tag of a conversation Start began: it builds the item. */
const BUILDING = 'Building';

interface MarkRow {
  readonly id: string;
  readonly key: string;
  readonly title: string;
  readonly slug: string;
  readonly kind_id: string;
  readonly state: string;
  readonly discarded: boolean;
  readonly works: ConversationRow['works'];
  readonly step: string | null;
  /** The step still stands open, and the conversation is unsettled with no turn under way. */
  readonly resting: boolean;
  readonly waiting: boolean;
  /** The questions the conversation asked on the item that still wait. */
  readonly asked: readonly Question[];
  readonly over_at: Date | null;
  readonly goes_at: Date | null;
}

const read = (visible: string): string => `select c.id, i.key, i.title, w.slug, i.kind_id, i.state, i.discarded is not null as discarded, c.works, c.step,
    (c.settled_at is null and c.state not in ('failed') and ${NO_TURN} and ${STEP_OPEN}) as resting, c.state = 'waiting' as waiting,
    case when c.settled_at is null and ${STEP_OPEN} then (select coalesce(jsonb_agg(q), '[]') from jsonb_array_elements(i.questions) q where q ->> 'id' = any((${ASKED})::text[])) else '[]'::jsonb end as asked,
    case when ${OVER} then ${OVER_AT} end as over_at,
    case when c.settled_at is not null and c.pinned_at is null and ${READY} then ${GOES_AT} end as goes_at
  from sprout_conversations c join item_rows i on i.id = c.item_id and i.org_id = c.org_id join workspaces w on w.id = i.workspace_id
  where c.id = any($1::text[]) and ${visible}`;

/** Where an open step's conversation at rest stands for its reader. */
async function standOf(ctx: AppContext, p: Principal, r: MarkRow, reach: Reach): Promise<ChatStand> {
  const mine = r.asked.some((q) => q.to.some((o) => (o.kind === 'user' ? o.id === p.userId : p.teamIds.includes(o.id))));
  if (r.waiting || mine) return { kind: 'answer' };
  if (r.asked.length) return { kind: 'paused', needs: 'an answer', theirs: true };
  const f = await findItem(ctx, p, r.key, reach);
  const def = f.kind.definition;
  const may = async (to?: string): Promise<boolean> => openMoves(def, f.item, f.caller, await membersOf(ctx.db, p.orgId, def)).some((m) => (to === undefined ? !m.agents : m.to === to));
  // Whether work is taken on at all is its person's press, whatever was talked through here.
  if (stepJob(def, r.state)?.talks) return (await may()) ? { kind: 'approval' } : { kind: 'paused' };
  const plan = await planOfItem(ctx, def, f.item);
  if (!plan) return { kind: 'paused' };
  if (!plan.ready) return { kind: 'paused', needs: listed(plan.missing) };
  return (await may(plan.to)) ? { kind: 'approval' } : { kind: 'paused', needs: 'approval', theirs: true };
}

/** One conversation's mark, from its row and its item's kind. */
function markOf(r: MarkRow, def: KindDef, stand: ChatStand | undefined): ChatMark {
  const works = r.works === 'refresh' ? null : r.works;
  const tag = works === 'start' ? BUILDING : works === 'step' && r.step ? (stateOf(def, r.step)?.text ?? r.step) : undefined;
  return {
    key: r.key,
    title: r.title,
    href: itemHref(r.slug, r.key),
    ...(works ? { works } : {}),
    ...(tag ? { tag } : {}),
    ...(works === 'step' && r.step && !stepJob(def, r.step)?.talks && planMove(def, r.step) ? { approves: rootOf(def) === 'plan' ? ('plan' as const) : ('design' as const) } : {}),
    ...(stand ? { stand } : {}),
    ...(r.over_at ? { finished: { at: r.over_at.toISOString(), now: r.discarded ? 'Discarded' : (stateOf(def, r.state)?.text ?? r.state) } } : {}),
    ...(r.goes_at ? { goesAt: r.goes_at.toISOString() } : {}),
  };
}

/** The marks of these conversations, by conversation, for this reader. */
async function marksOf(ctx: AppContext, p: Principal, conversations: readonly ConversationRow[]): Promise<Map<string, ChatMark>> {
  const ids = conversations.filter((c) => c.item_id).map((c) => c.id);
  if (!ids.length) return new Map();
  const reach = await reachOf(ctx, p);
  const visible = visibleWhere(reach, 2);
  const rows = await ctx.db.query<MarkRow>(read(visible.sql), [ids, ...visible.params]);
  const kinds = new Map(await Promise.all([...new Set(rows.map((r) => r.kind_id))].map(async (id) => [id, (await kindById(ctx.db, id))?.definition] as const)));
  const marks = await Promise.all(
    rows.map(async (r) => {
      const def = kinds.get(r.kind_id);
      if (!def) return undefined;
      // An item that left the reader's reach between the two reads has no stand to say.
      const stand = r.resting ? await standOf(ctx, p, r, reach).catch((err: unknown) => (err instanceof HttpError ? undefined : Promise.reject(err))) : undefined;
      return [r.id, markOf(r, def, stand)] as const;
    }),
  );
  return new Map(marks.filter((m) => m !== undefined));
}

/** Each conversation's space, by the lasting key of the thing it was opened on (thing-chat.ts). A run a job made for one person belongs to no space. */
const SPACES = `select c.id, coalesce(i.workspace_id, c.space_id, d.workspace_id, g.workspace_id, j.workspace_id) as space
  from sprout_conversations c
    left join item_rows i on i.id = c.item_id and i.org_id = c.org_id
    left join documents d on c.about_key like 'doc:%' and d.id = substr(c.about_key, 5)
    left join decisions r on c.about_key like 'record:%' and r.id = substr(c.about_key, 8)
    left join decision_registries g on g.id = r.registry_id
    left join job_fires f on c.about_key like 'run:%' and f.run = substr(c.about_key, 5) and f.org_id = c.org_id and f.person is null
    left join job_installs j on j.id = f.install_id
  where c.id = any($1::text[])`;

/** The spaces of these conversations, by conversation: only one the reader may open is named. */
export async function spacesOf(ctx: AppContext, p: Principal, conversations: readonly ConversationRow[]): Promise<Map<string, NonNullable<ConversationSummary['space']>>> {
  const ids = conversations.filter((c) => c.item_id ?? c.about_key ?? c.space_id).map((c) => c.id);
  if (!ids.length) return new Map();
  const [rows, open] = await Promise.all([ctx.db.query<{ id: string; space: string | null }>(SPACES, [ids]), accessibleWorkspaces(ctx.db, p)]);
  const byId = new Map(open.map((w) => [w.id, { slug: w.slug, name: spaceName(w, p.userId) }]));
  return new Map(rows.flatMap((r) => (r.space && byId.has(r.space) ? [[r.id, byId.get(r.space)!] as const] : [])));
}

/** These conversations as the reader's list holds them, each with its mark and its space. */
export async function markedSummaries(ctx: AppContext, p: Principal, rows: readonly ConversationRow[]): Promise<ConversationSummary[]> {
  const [marks, spaces] = await Promise.all([marksOf(ctx, p, rows), spacesOf(ctx, p, rows)]);
  return rows.map((r) => summaryOf(r, marks.get(r.id), spaces.get(r.id)));
}

/** One conversation as its reader's list holds it, with its mark and its space. */
export const markedSummary = async (ctx: AppContext, p: Principal, row: ConversationRow): Promise<ConversationSummary> => (await markedSummaries(ctx, p, [row]))[0]!;
