/**
 * A person's own work across every workspace (VAN-3024): what they own,
 * what their agents work now, what waits on them (a review, a question, a
 * role's move, or a proposed record to rule on, VAN-3069), what they watch,
 * and what of theirs is overdue or due soon.
 * Each list reads through find, so it holds only items the person may see,
 * and answers its total beside a page of rows.
 */
import { jobActsIn } from '../jobs/triage.ts';
import { stepsIn } from './steps.ts';
import type { Elsewhere } from '../catalog/ask.ts';
import { waitingElsewhere } from '../catalog/waits.ts';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { find, type Row } from './read.ts';
import { awaitsTriage, membersOf, selfApprovalOffIn, type Members } from './gate.ts';
import { kindById, type KindDef, type KindRow } from './kinds.ts';
import { itemTurn } from './item-turn.ts';
import { turnIsReaders } from './turn.ts';
import type { ItemState } from './state.ts';
import { maybe } from '../db/db.ts';
import type { Snoozed } from '../desk/snooze.ts';
import { clockOf } from '../day.ts';
import { statesByIds } from './store.ts';
import { waitsOn } from './notices.ts';
import { changesOf, recordsWaitingOn, type WaitingRecord } from '../decisions/rule.ts';
import { conflictAsk, conflictsWaitingOn, type WaitingConflict } from '../conflicts/waiting.ts';
import { isInsight } from '../insights/insight.ts';
import { loadOf, loadsOf, loadText, type Load } from '../people/load.ts';

export interface MineList {
  readonly rows: readonly Row[];
  readonly total: number;
}

export interface Mine {
  /** Open items the person owns, newest first. */
  readonly owned: MineList;
  /** Items an agent acting for the person works now, under a live claim. */
  readonly running: MineList;
  /** Items an agent of theirs stopped on before it finished, held for it to resume (VAN-3080). */
  readonly stopped: MineList;
  /** Orders of theirs whose move is their machine's: a worker there must be opened or woken, and only it can (VAN-5049 point 13). */
  readonly machine: MineList;
  /** Items that wait on the person, each with what it waits for, and the proposed records they accept or decline. */
  readonly waiting: MineList & { readonly why: Readonly<Record<string, readonly string[]>>; /** The keys among them whose move the person makes is an approval: work waits on their yes. */ readonly approvals: readonly string[]; readonly records: { readonly rows: readonly WaitingRecord[]; readonly total: number }; readonly conflicts: { readonly rows: readonly WaitingConflict[]; readonly total: number }; readonly insights: readonly InsightGroup[] };
  /** Items the person watches. */
  readonly watched: MineList;
  /** Items the person owns, holds, or watches that are overdue, then those due soon. */
  readonly due: MineList;
  /** Their load (VAN-3088): open items, mirrored ones among them, and the pace they finish at. A fact to read, never an item. */
  readonly load: Load;
  /** What waits on them in the estate's approvals inbox from other systems (VAN-5013), when the hub reads one. */
  readonly elsewhere?: Elsewhere;
  /** What they snoozed, or what snoozed itself, soonest back first (VAN-3141); read with the page, never held. */
  readonly snoozed?: readonly Snoozed[];
}

/**
 * The insight cards of one detector that wait on a person in one workspace,
 * kept apart so a detector's first run never buries the other waits: how
 * many, and the first to open. Stale references (VAN-3072) are one detector
 * among them, with acts of their own.
 */
export interface InsightGroup {
  readonly workspace: string;
  readonly detector: string;
  readonly total: number;
  readonly first: Row;
}

/** The most rows each list answers; its total says how many more there are. */
export const MINE_PAGE = 20;

/** The most items read to find what waits on a person; past it the oldest go unread. */
const WAIT_SCAN = 200;
/** The most insight cards read to fold into their groups; a group counts at most these. */
const INSIGHT_SCAN = 1000;

/** What the Desk says of approved work nobody will start: the reader starts it, or hands it to agents (VANR-398). */
export const START_IT = 'start it, or hand it to your agents';

/** Approved and not started: a state a plan is approved into. Whether anyone will start it is its turn's to say. */
function idleApproved(def: KindDef, item: ItemState): boolean {
  return item.class === 'not-started' && def.moves.some((m) => m.to === item.state && (m.approval || m.step === 'plan'));
}

export async function waitingOnMe(ctx: AppContext, p: Principal, limit: number): Promise<{ keys: string[]; why: Record<string, string[]>; approvals: string[]; insights: string[] }> {
  // Candidates are the open items that name the person or a team of theirs as owner, asker, a role, or whom a question asks; the rules then say which wait on them.
  // Insight cards scan apart, so a detector's first run never pushes the other waits out of the scan.
  const scan = (insight: boolean, n: number): Promise<{ id: string }[]> =>
    ctx.dbRead.query<{ id: string }>(
      `select i.id from items i join item_kinds k on k.id = i.kind_id where i.org_id = $1 and i.class <> 'done' and (coalesce(k.definition ->> 'root', k.definition ->> 'base', '') = 'insight') = $4 and (
          (i.owner_kind = 'user' and i.owner_id = $2) or (i.owner_kind = 'team' and i.owner_id = any($3::text[])) or i.asker_id = $2
          or exists (select 1 from item_named n where n.item_id = i.id and (n.why like 'role:%' or n.why = 'asked') and ((n.subject_kind = 'user' and n.subject_id = $2) or (n.subject_kind = 'team' and n.subject_id = any($3::text[])))))
        order by i.updated_at desc limit ${n}`,
      [p.orgId, p.userId, [...p.teamIds], insight],
    );
  const ids = [...(await scan(false, WAIT_SCAN)), ...(await scan(true, INSIGHT_SCAN))];
  const kinds = new Map<string, { kind: KindRow; members: Members } | undefined>();
  let address: Promise<string | null> | undefined;
  const email = (): Promise<string | null> => (address ??= maybe<{ email: string | null }>(ctx.dbRead, 'select email from users where id = $1', [p.userId]).then((r) => r?.email ?? null));
  const keys: string[] = [];
  const insights: string[] = [];
  const why: Record<string, string[]> = {};
  const approvals: string[] = [];
  const states = await statesByIds(ctx.dbRead, ids.map((r) => r.id));
  const selfOff = await selfApprovalOffIn(ctx.dbRead, states.map((s) => s.workspaceId));
  const jobs = await jobActsIn(ctx.dbRead, states.map((s) => s.workspaceId));
  const steps = await stepsIn(ctx.dbRead, states.map((s) => s.workspaceId));
  for (const item of states) {
    if (!kinds.has(item.kindId)) {
      const kind = await kindById(ctx.dbRead, item.kindId);
      kinds.set(item.kindId, kind ? { kind, members: await membersOf(ctx.dbRead, p.orgId, kind.definition) } : undefined);
    }
    const k = kinds.get(item.kindId);
    if (!k) continue;
    const def = k.kind.definition;
    // Triage is an agent's job (VAN-3134): an item that waits on triage in a kind that names no job waits on no person (VANR-392).
    if (awaitsTriage(def, item.state)) continue;
    const moves = waitsOn(def, item, p, k.members, selfOff.has(item.workspaceId), jobs.get(item.workspaceId), steps.get(item.workspaceId));
    const approves = def.moves.some((m) => m.from === item.state && (m.approval || m.step === 'check') && moves.includes(m.label ?? ''));
    const owns = item.owner ? (item.owner.kind === 'user' ? item.owner.id === p.userId : p.teamIds.includes(item.owner.id)) : false;
    if (!moves.length && !idleApproved(def, item)) continue;
    // A move the reader may make is not one they must: the item's next turn says whose it is, as its card does (VANR-398).
    const { turn } = await itemTurn(ctx, item, def);
    const theirs = turnIsReaders(turn, { owns, answers: moves.includes('answer its question'), approves, email: await email() });
    const labels = theirs && moves.length ? moves : theirs && idleApproved(def, item) ? [START_IT] : [];
    if (!labels.length) continue;
    if (isInsight(def)) {
      insights.push(item.key);
      continue;
    }
    keys.push(item.key);
    why[item.key] = labels;
    if (approves) approvals.push(item.key);
    if (keys.length >= limit) break;
  }
  return { keys, why, approvals, insights };
}

/** Insight cards by workspace and detector, each group's first the one raised first; a card the person may not see is left out. */
async function insightGroups(ctx: AppContext, p: Principal, keys: readonly string[]): Promise<InsightGroup[]> {
  if (!keys.length) return [];
  const cards = await ctx.dbRead.query<{ key: string; workspace: string; detector: string | null; n: number }>(
    "select i.key, w.slug as workspace, i.labels ->> 'detector' as detector, i.number as n from items i join workspaces w on w.id = i.workspace_id where i.org_id = $1 and i.key = any($2::text[]) order by i.number",
    [p.orgId, [...keys]],
  );
  const by = new Map<string, { workspace: string; detector: string; keys: string[] }>();
  for (const c of cards) {
    const at = `${c.workspace} ${c.detector ?? ''}`;
    (by.get(at) ?? by.set(at, { workspace: c.workspace, detector: c.detector ?? '', keys: [] }).get(at)!).keys.push(c.key);
  }
  const firsts = await find(ctx, p, { keys: [...by.values()].map((g) => g.keys[0]!), limit: by.size });
  const row = new Map(firsts.rows.map((r) => [r.key, r]));
  return [...by.values()].flatMap((g) => (row.has(g.keys[0]!) ? [{ workspace: g.workspace, detector: g.detector, total: g.keys.length, first: row.get(g.keys[0]!)! }] : []));
}

/** The person's own work, each list a page of rows and its total. With elsewhere false, only what the hub holds, without the approvals of other systems. */
export async function mine(ctx: AppContext, p: Principal, limit = MINE_PAGE, opts: { readonly elsewhere?: boolean } = {}): Promise<Mine> {
  const page = { limit };
  // The approvals of other systems, as last read (VAN-5013).
  const asked = opts.elsewhere === false ? Promise.resolve(undefined) : waitingElsewhere(ctx, p);
  const list = async (rows: { rows: Row[]; total: number }): Promise<MineList> => ({ rows: rows.rows, total: rows.total });
  // Insight cards are owned too, but they wait under their own fold; here they would bury the work.
  const owned = await list(await find(ctx, p, { owner: 'me', open: true, not: [{ bases: ['insight'] }], ...page }));
  const running = await list(await find(ctx, p, { working: 'me', ...page }));
  const stopped = await list(await find(ctx, p, { resuming: 'me', ...page }));
  const machine = await list(await find(ctx, p, { owner: 'me', open: true, bases: ['order'], labels: { move: 'machine' }, ...page }));
  const w = await waitingOnMe(ctx, p, WAIT_SCAN);
  // A key it waits on that the person may not see is left out by find, as every list leaves it out.
  const waitRows = w.keys.length ? await find(ctx, p, { keys: w.keys, limit: Math.min(w.keys.length, 100) }) : { rows: [], total: 0 };
  const order = new Map(w.keys.map((k, i) => [k, i]));
  const records = await recordsWaitingOn(ctx, p, limit);
  const conflicts = await conflictsWaitingOn(ctx, p, limit);
  const waiting = { rows: [...waitRows.rows].sort((a, b) => order.get(a.key)! - order.get(b.key)!).slice(0, limit), total: waitRows.total, why: w.why, approvals: w.approvals, records, conflicts, insights: await insightGroups(ctx, p, w.insights) };
  const watched = await list(await find(ctx, p, { watcher: 'me', ...page }));
  // What is due among the person's own: owned, held, or watched, overdue first.
  const theirs = [...new Set([...owned.rows, ...(await find(ctx, p, { holder: 'me', open: true, limit: 100 })).rows, ...watched.rows].map((r) => r.key))];
  const overdue = theirs.length ? await find(ctx, p, { keys: theirs, due: 'overdue', limit }) : { rows: [], total: 0 };
  const soon = theirs.length ? await find(ctx, p, { keys: theirs, due: 'soon', limit }) : { rows: [], total: 0 };
  const due = { rows: [...overdue.rows, ...soon.rows].slice(0, limit), total: overdue.total + soon.total };
  const load = (await loadsOf(ctx.dbRead, p.orgId, new Date(), { users: [p.userId] }))[0] ?? loadOf({ userId: p.userId, name: 'you', email: null, open: 0, mirrored: 0, finished: 0 }, 1);
  const elsewhere = await asked;
  return { owned, running, stopped, machine, waiting, watched, due, load, ...(elsewhere ? { elsewhere } : {}) };
}

const rowLine = (r: Row, why?: readonly string[]): string => `  ${r.key}  ${r.state}  ${r.title}  in ${r.workspace}${r.owner ? `  owner ${r.owner}` : ''}${r.run ? `  working: ${r.run}` : ''}${r.resume ? `  ${r.resume}` : ''}${why?.length ? `  waits for you to ${why.join(' or ')}` : ''}${r.due?.overdue ? `  OVERDUE ${r.due.date}` : r.due?.soon ? `  due soon ${r.due.date}` : ''}`;

const recordLine = (r: WaitingRecord, root: string): string => `  ${r.ref}  ${r.revision ? 'accepted, revision waits' : r.promotion ? 'accepted, move waits' : 'proposed'}  ${r.title}  in ${r.workspace}${changesOf(r) ? `  ${changesOf(r)}` : ''}  waits for you to accept or decline it  ${root}${r.url}`;

/** Approvals from other systems, for an agent to read and name: only its person decides one, at its link or on the Desk. */
function elsewhereText(e: Elsewhere | undefined): string[] {
  if (!e) return [];
  const head = `Approvals that wait on you in other systems (${e.total}); only your person decides one, on the Desk or at its link:`;
  if (e.error) return [head, `  unknown: ${e.error}`];
  return [head, ...(e.rows.length ? e.rows.map((a) => `  ${a.source}  ${a.title}${a.requester ? `  asked by ${a.requester}` : ''}${a.url ? `  ${a.url}` : ''}`) : ['  none'])];
}

/** The person's own work as text, for an agent: each list with its total, and the read that goes on. `root` makes a record's link absolute. */
export function mineText(m: Mine, root = ''): string {
  const rec = m.waiting.records;
  const section = (title: string, l: MineList, more: string, why?: Readonly<Record<string, readonly string[]>>): string[] => [
    `${title} (${l.total}):`,
    ...(l.rows.length ? l.rows.map((r) => rowLine(r, why?.[r.key])) : ['  none']),
    ...(l.total > l.rows.length ? [`  ${l.total - l.rows.length} more. more: ${more}`] : []),
  ];
  return [
    'Your work across every workspace. Act with vantage_item; read one with vantage_read <key>.',
    `Your load: ${loadText(m.load)}${m.load.over ? '; more than you can finish soon at your pace' : ''}. A fact to read, not an item (VAN-3088).`,
    '',
    ...section('Waits on you: reviews, questions, and moves a role of yours makes', m.waiting, 'GET /api/v1/items?list=mine', m.waiting.why),
    `Records that wait on you to accept or decline them (${rec.total}); only your person rules, at the link or POST /api/v1/decisions/<ref>/rule:`,
    ...(rec.rows.length ? rec.rows.map((r) => recordLine(r, root)) : ['  none']),
    ...(rec.total > rec.rows.length ? [`  ${rec.total - rec.rows.length} more. more: GET /api/v1/items?list=mine`] : []),
    `Conflicts between records that wait on you to settle them (${m.waiting.conflicts.total}); only your person settles one, read it with vantage_read conflicts/<n>:`,
    ...(m.waiting.conflicts.rows.length ? m.waiting.conflicts.rows.map((c) => `  conflicts/${c.number}  ${c.records.join(' and ')}  ${conflictAsk(c)}  ${root}${c.url}`) : ['  none']),
    `Insights that wait on you, by workspace and detector; act on each or dismiss it, or hand them to a program agent (vantage_read one for its evidence and act):`,
    ...(m.waiting.insights.length ? m.waiting.insights.map((g) => `  ${g.workspace}  ${g.detector}  ${g.total} card${g.total === 1 ? '' : 's'}  first ${g.first.key} ${g.first.title}  more: vantage_outline "?label: detector=${g.detector} state: open"`) : ['  none']),
    ...elsewhereText(m.elsewhere),
    '',
    ...section('Your agents work now', m.running, 'GET /api/v1/items?working=me'),
    ...(m.stopped.total ? ['', ...section('Your agents stopped before they finished, held for them to resume', m.stopped, 'GET /api/v1/items?resuming=me')] : []),
    ...(m.machine.total ? ['', ...section('Your orders wait on your machine: open or wake the worker for each', m.machine, 'vantage_outline "?base: order owner: me label: move=machine state: open"')] : []),
    '',
    ...section('You own, not done', m.owned, 'GET /api/v1/items?owner=me'),
    '',
    ...section('Overdue or due soon, of yours', m.due, 'GET /api/v1/items?owner=me&due=overdue'),
    '',
    ...section('You watch', m.watched, 'GET /api/v1/items?watcher=me'),
    ...(m.snoozed?.length
      ? ['', `Snoozed, off your Desk and lists until the time each names; unsnooze with {"item": "<key>", "snooze": false} (${m.snoozed.length}):`, ...m.snoozed.map((s) => `  ${s.key}  ${s.title}  in ${s.workspace}  until ${clockOf(s.until)}${s.auto ? '  snoozed itself: every open part waits on its start day' : ''}`)]
      : []),
  ].join('\n');
}
