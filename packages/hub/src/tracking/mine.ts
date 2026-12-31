/**
 * A person's own work across every workspace (VAN-3024): what they own,
 * what their agents work now, what waits on them (a review, a question, a
 * role's move, or a proposed record to rule on, VAN-3069), what they watch,
 * and what of theirs is overdue or due soon.
 * Each list reads through find, so it holds only items the person may see,
 * and answers its total beside a page of rows.
 */
import { isAsker } from './asker-shape.ts';
import { jobActsIn } from '../jobs/triage.ts';
import { stepsFor } from './lanes.ts';
import type { Elsewhere } from '../catalog/ask.ts';
import { waitingElsewhere } from '../catalog/waits.ts';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { publicWhere, reachOf, visibleWhere } from './access.ts';
import { find, type Row } from './read.ts';
import { GO_OPEN } from './go.ts';
import { membersOf, selfApprovalOffIn, type Members } from './gate.ts';
import { awaitsTriage } from './triage-states.ts';
import { kindById, stateOf, type KindRow } from './kinds.ts';
import { itemTurn } from './item-turn.ts';
import { allAtOnce } from './turn-reads.ts';
import { turnIsReaders, type Turn } from './turn.ts';
import { movesReader } from './mover.ts';
import { holdersOf, type Held, type Holder } from './holder.ts';
import type { ItemState } from './state.ts';
import { maybe } from '../db/db.ts';
import type { Snoozed } from '../desk/snooze.ts';
import { clockOf } from '../day.ts';
import { statesByIds } from './store.ts';
import { asks as asksReader } from './questions.ts';
import { waitsOn } from './notices.ts';
import { changesOf, recordsWaitingOn, type WaitingRecord } from '../decisions/rule.ts';
import { conflictAsk, conflictsSettledAlone, conflictsWaitingOn, NEWS_DAYS, type WaitingConflict } from '../conflicts/waiting.ts';
import { isInsight } from '../insights/insight.ts';
import { freesFor, type Frees } from './held-up.ts';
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
  /** Work they started whose move is their machine's: a worker there must be opened or woken, and only it can (VAN-3211). */
  readonly machine: MineList;
  /** Items that wait on the person, each with what it waits for, and the proposed records they accept or decline. */
  readonly waiting: MineList & { readonly why: Readonly<Record<string, readonly string[]>>; /** What started work waits behind the ones nobody started, by the key of each: starting it is the one act that frees them (held-up.ts). Absent in a row kept from before. */ readonly frees?: Readonly<Record<string, Frees>>; /** The keys among them whose move the person makes is an approval: work waits on their yes. */ readonly approvals: readonly string[]; readonly records: { readonly rows: readonly WaitingRecord[]; readonly total: number }; readonly conflicts: { readonly rows: readonly WaitingConflict[]; readonly total: number; /** Conflicts an agent settled alone: news, never an ask. */ readonly news?: readonly WaitingConflict[] }; readonly insights: readonly InsightGroup[]; /** Cards the hub took off this week by a rule of what may wait on a person: news, never an ask. */ readonly unasked?: readonly Unasked[] };
  /** Items the person moves next only by starting them, or handing them to agents: nobody holds them and none is delegated (ORC-4026). */
  readonly start: MineList;
  /** What the person owns or asked for that someone else moves next, the longest wait first, each with who holds it (ORC-4026 point 6). */
  readonly waits: MineList & { readonly holders: Readonly<Record<string, Holder>> };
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
  /** Every item of the group, by key, the first one first. */
  readonly keys: readonly string[];
}

/** A card the hub took off the person's Inbox by a standing rule (ask-rules.ts): the item, the rule, and what the hub did and how to go back. */
export interface Unasked {
  readonly key: string;
  readonly title: string;
  readonly workspace: string;
  readonly rule: string;
  readonly note: string;
  readonly at: string;
}

/** The cards the hub took off a person's Inbox this week, newest first: their own items, as the item rows show them. */
export async function unaskedOf(ctx: AppContext, p: Principal, limit: number): Promise<Unasked[]> {
  const rows = await ctx.dbRead.query<{ key: string; title: string; workspace: string; rule: string; note: string; at: Date }>(
    // From the person's items the hub wrote to this week, each read by its own history (VAN-3122).
    `select i.key, i.title, w.slug as workspace, e.data ->> 'rule' as rule, e.data ->> 'note' as note, e.at
       from items i join workspaces w on w.id = i.workspace_id
       cross join lateral (select x.data, x.at, x.position from item_events x where x.item_id = i.id and x.type = 'unasked' and x.at > now() - interval '${NEWS_DAYS} days' order by x.position desc limit 1) e
      where i.org_id = $1 and i.updated_at > now() - interval '${NEWS_DAYS} days'
        and ((i.owner_kind = 'user' and i.owner_id = $2) or (i.owner_kind = 'team' and i.owner_id = any($3::text[])))
      order by e.at desc limit ${limit}`,
    [p.orgId, p.userId, [...p.teamIds]],
  );
  // A key the person may no longer see is left out, as every list leaves it out.
  const seen = new Set((await find(ctx, p, { keys: rows.map((r) => r.key), limit: Math.max(1, rows.length) })).rows.map((r) => r.key));
  return rows.filter((r) => seen.has(r.key)).map((r) => ({ key: r.key, title: r.title, workspace: r.workspace, rule: r.rule, note: r.note, at: new Date(r.at).toISOString() }));
}

/** The most rows each list answers; its total says how many more there are. */
export const MINE_PAGE = 20;

/** The most asks the Inbox reads of each kind: every one a person has, not a page of them, since the badge counts them. */
export const ASKS_PAGE = 100;

/** The most rows a list of what waits on a person keeps. */
const WAIT_SCAN = 200;
/** The most rows the list of what a person waits on keeps. */
export const WAITS_PAGE = 50;
/** The most open items that name a person read to fold who moves each; past it the oldest go unread. */
const OWN_SCAN = 1000;
/** The most insight cards read to fold into their groups; a group counts at most these. */
const INSIGHT_SCAN = 1000;

/** What the Desk says of started work nobody holds, that waits on its owner: they carry it on, or hand it to agents (ORC-4026). */
export const CARRY_IT = 'carry it on, or hand it to your agents';

/** What the Desk says of approved work nobody will start: the reader starts it, or hands it to agents (VANR-398). */
export const START_IT = 'start it, or hand it to your agents';

/** What the reader does when the fold names them and no move of theirs says it: start it, or the next turn's own words. */
function askOfTurn(item: ItemState, turn: Turn): string {
  if (item.class === 'not-started') return START_IT;
  const to = turn.text.indexOf(', to ');
  return to >= 0 ? turn.text.slice(to + ', to '.length).split(':')[0]! : CARRY_IT;
}

/** What the fold says of the open items that name the reader (ORC-4026 point 6): theirs to move, theirs to start, and what they wait on. */
export interface WaitingOnMe {
  /** Every item the reader moves next, the asks first and then what they start; at most the limit. */
  readonly keys: string[];
  readonly why: Record<string, string[]>;
  readonly approvals: string[];
  readonly insights: string[];
  /** The keys among them the reader starts, or hands to agents: nobody holds them and none is delegated. */
  readonly start: string[];
  /** The ones among the asks that nobody started and that hold up started work, by key. */
  readonly frees: Record<string, Frees>;
  /** What the reader owns or asked for that someone else moves next, the longest wait first. */
  readonly held: Held[];
}

/** The keys that ask the reader for something, without what they only start. */
export const asksOf = (w: Pick<WaitingOnMe, 'keys' | 'start'>): string[] => w.keys.filter((k) => !w.start.includes(k));

export async function waitingOnMe(ctx: AppContext, p: Principal, limit: number): Promise<WaitingOnMe> {
  // Candidates are the open items that name the person or a team of theirs as owner, an asker, a role, or whom a question asks; the fold then says who moves each.
  // Insight cards scan apart, so a detector's first run never pushes the other waits out of the scan.
  // Only what the reader may open waits on them: an ask in a deleted space would be counted and never shown.
  const vis = visibleWhere(await reachOf(ctx, p), 5);
  const scan = (insight: boolean, n: number): Promise<{ id: string }[]> =>
    ctx.dbRead.query<{ id: string }>(
      `select i.id from items i join item_kinds k on k.id = i.kind_id where i.org_id = $1 and i.class <> 'done' and (coalesce(k.root, '') = 'insight') = $4 and coalesce(k.root, '') <> 'follow-up' and (
          (i.owner_kind = 'user' and i.owner_id = $2) or (i.owner_kind = 'team' and i.owner_id = any($3::text[])) or i.asker_id = $2 or i.askers ? $2
          or exists (select 1 from item_named n where n.item_id = i.id and (n.why like 'role:%' or n.why = 'asked') and ((n.subject_kind = 'user' and n.subject_id = $2) or (n.subject_kind = 'team' and n.subject_id = any($3::text[])))))
          and ${vis.sql}
        order by i.updated_at desc limit ${n}`,
      [p.orgId, p.userId, [...p.teamIds], insight, ...vis.params],
    );
  // A finished plan asks for its review (VAN-3211): the one closed thing that waits on its owner, read through an index of its own.
  const reviews = await ctx.dbRead.query<{ id: string }>(
    `select i.id from items i where i.org_id = $1 and i.review is not null and not (i.review ? 'ended')
        and ((i.owner_kind = 'user' and i.owner_id = $2) or (i.owner_kind = 'team' and i.owner_id = any($3::text[]))) and ${visibleWhere(await reachOf(ctx, p), 4).sql}
      order by i.updated_at desc limit ${WAITS_PAGE}`,
    [p.orgId, p.userId, [...p.teamIds], ...vis.params],
  );
  // A request the person reads in public alone waits on them by its question or a move of theirs, never by what its team does next (VAN-3155).
  const pub = publicWhere(await reachOf(ctx, p), 2, false);
  const publicly = new Set(
    (
      await ctx.dbRead.query<{ id: string }>(
        `select i.id from items i where i.org_id = $1 and i.class <> 'done' and ${pub.sql} and not ${visibleWhere(await reachOf(ctx, p), 2 + pub.params.length).sql} order by i.updated_at desc limit ${WAIT_SCAN}`,
        [p.orgId, ...pub.params, ...vis.params],
      )
    ).map((r) => r.id),
  );
  // Work nobody started that holds up started work is theirs to start, though nothing on it may name them (held-up.ts).
  const holds = await freesFor(ctx, p);
  const ids = [...(await scan(false, OWN_SCAN)), ...(await scan(true, INSIGHT_SCAN)), ...reviews, ...[...publicly].map((id) => ({ id })), ...[...holds.keys()].map((id) => ({ id }))];
  const kinds = new Map<string, { kind: KindRow; members: Members } | undefined>();
  let address: Promise<string | null> | undefined;
  const email = (): Promise<string | null> => (address ??= maybe<{ email: string | null }>(ctx.dbRead, 'select email from users where id = $1', [p.userId]).then((r) => r?.email ?? null));
  const asks: string[] = [];
  const start: string[] = [];
  const frees: Record<string, Frees> = {};
  const insights: string[] = [];
  const why: Record<string, string[]> = {};
  const approvals: string[] = [];
  const held: (Held & { since: string })[] = [];
  const states = await statesByIds(ctx.dbRead, ids.map((r) => r.id));
  const selfOff = await selfApprovalOffIn(ctx.dbRead, states.map((s) => s.workspaceId));
  const jobs = await jobActsIn(ctx.dbRead, states.map((s) => s.workspaceId));
  const steps = await stepsFor(ctx.dbRead, states);
  // The fold reads what every item needs in a few queries for them all, never a few for each.
  const reads = await allAtOnce(ctx, states);
  // Every kind at once, so their reads go in one statement for them all.
  const unread = [...new Set(states.map((s) => s.kindId))].filter((id) => !kinds.has(id));
  await Promise.all(
    unread.map(async (id) => {
      const kind = await kindById(ctx.dbRead, id);
      kinds.set(id, kind ? { kind, members: await membersOf(ctx.dbRead, p.orgId, kind.definition) } : undefined);
    }),
  );
  for (const item of states) {
    const k = kinds.get(item.kindId);
    if (!k) continue;
    const def = k.kind.definition;
    const freed = holds.get(item.id);
    // Triage is an agent's job (VAN-3134): an item that waits on triage in a kind that names no job waits on no person (VANR-392).
    if (!freed && awaitsTriage(def, item.state) && !(publicly.has(item.id) && item.questions.some((q) => asksReader(q, p)))) continue;
    const moves = waitsOn(def, item, p, k.members, selfOff.has(item.workspaceId), jobs.get(item.workspaceId), steps.get(item.id));
    if (publicly.has(item.id)) {
      const theirs = moves.length > 0 && (item.questions.some((q) => asksReader(q, p)) || movesReader((await itemTurn(ctx, item, def, reads)).turn?.mover ?? { kind: 'nobody', fault: 'unowned', since: item.stateSince }, p));
      if (theirs) {
        asks.push(item.key);
        why[item.key] = moves;
      } else if (isAsker(item, p.userId) && item.owner) {
        // Whoever answers for it holds it, in the state the public view shows; who works it for them is the team's.
        const mover = item.owner.kind === 'team' ? { kind: 'queue' as const, who: `team:${item.owner.id}`, since: item.stateSince } : { kind: 'person' as const, who: item.owner.id, since: item.stateSince };
        held.push({ key: item.key, mover, line: stateOf(def, item.state)?.text ?? item.state, since: item.stateSince });
      }
      continue;
    }
    const approves = def.moves.some((m) => m.from === item.state && (m.approval || m.step === 'check') && moves.includes(m.label ?? ''));
    const owns = item.owner ? (item.owner.kind === 'user' ? item.owner.id === p.userId : p.teamIds.includes(item.owner.id)) : false;
    if (isInsight(def)) {
      // An insight card waits under its own fold, by detector; only one the reader must act on joins it.
      if (!moves.length) continue;
      const { turn } = await itemTurn(ctx, item, def, reads);
      if (turnIsReaders(turn, { owns, answers: moves.includes('answer its question'), approves, email: await email() })) insights.push(item.key);
      continue;
    }
    // One fold says who moves next (ORC-4026): the reader's own move is on their first list, anyone else's on what they wait on.
    const { turn, parts } = await itemTurn(ctx, item, def, reads);
    if (!turn && !freed) continue;
    const mover = turn?.mover ?? { kind: 'nobody' as const, fault: 'unowned' as const, since: item.stateSince };
    // A yes a start waits for is asked of everyone who may give it (VAN-2045), so each of them sees it, never only the first.
    if (freed || movesReader(mover, p) || item.questions.some((q) => q.gate && asksReader(q, p))) {
      // A turn a standing rule made is not the moves the kind draws for the reader (ask-rules.ts): it asks only what the rule says.
      const own = !turn || turn.ruled || turn.guess === 'review' ? [] : moves;
      const labels = own.length ? own : [turn && movesReader(mover, p) ? askOfTurn(item, turn) : freed ? START_IT : askOfTurn(item, turn!)];
      // Started work waits for this one, so it is an ask and never only something to start.
      (labels[0] === START_IT && !own.length && !freed ? start : asks).push(item.key);
      if (freed) frees[item.key] = freed;
      why[item.key] = labels;
      if (approves && own.length) approvals.push(item.key);
    } else if (mover.kind !== 'nobody' && ((item.owner?.kind === 'user' && item.owner.id === p.userId) || isAsker(item, p.userId))) {
      held.push({ key: item.key, mover, line: turn!.text, agent: parts.claim.claim?.split(' for ')[0], since: mover.since });
    }
  }
  const keys = [...asks, ...start].slice(0, limit);
  const kept = new Set(keys);
  return { keys, why, approvals: approvals.filter((a) => kept.has(a)), insights, start: start.filter((s) => kept.has(s)), frees, held: held.sort((a, b) => a.since.localeCompare(b.since)) };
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
  return [...by.values()].flatMap((g) => (row.has(g.keys[0]!) ? [{ workspace: g.workspace, detector: g.detector, total: g.keys.length, first: row.get(g.keys[0]!)!, keys: g.keys }] : []));
}

/** The person's own work, each list a page of rows and its total; `asks` is the page of what waits on them. With elsewhere false, only what the hub holds, without the approvals of other systems. */
export async function mine(ctx: AppContext, p: Principal, limit = MINE_PAGE, opts: { readonly elsewhere?: boolean; readonly asks?: number } = {}): Promise<Mine> {
  const page = { limit };
  const asks = opts.asks ?? limit;
  // The approvals of other systems, as last read (VAN-5013).
  const asked = opts.elsewhere === false ? Promise.resolve(undefined) : waitingElsewhere(ctx, p);
  // A list below that fails first never leaves this read unheard: a failure nobody hears ends the process.
  asked.catch(() => undefined);
  const list = async (rows: { rows: Row[]; total: number }): Promise<MineList> => ({ rows: rows.rows, total: rows.total });
  // Insight cards are owned too, but they wait under their own fold; here they would bury the work. An old order is closed, and its items are listed. The agent watchlist is the agents' own, never the person's work (VAN-3201).
  const owned = await list(await find(ctx, p, { owner: 'me', open: true, not: [{ bases: ['insight', 'order', 'plan', 'follow-up'] }], ...page }));
  const running = await list(await find(ctx, p, { working: 'me', ...page }));
  const stopped = await list(await find(ctx, p, { resuming: 'me', ...page }));
  const onMachine = await ctx.dbRead.query<{ id: string }>(`select g.id from items g where g.org_id = $1 and ${GO_OPEN} and g.go ->> 'by' = $2 and g.go ->> 'move' = 'machine' order by g.go ->> 'at' limit 100`, [p.orgId, p.userId]);
  const machine = onMachine.length ? await list(await find(ctx, p, { ids: onMachine.map((r) => r.id), ...page })) : { rows: [], total: 0 };
  const w = await waitingOnMe(ctx, p, WAIT_SCAN);
  const starts = new Set(w.start);
  const askKeys = w.keys.filter((k) => !starts.has(k));
  // A key that the person may not see is left out by find, as every list leaves it out.
  const inOrder = async (keys: readonly string[], n: number): Promise<MineList> => {
    if (!keys.length) return { rows: [], total: 0 };
    const at = new Map(keys.map((k, i) => [k, i]));
    const read = await find(ctx, p, { keys: [...keys], publicly: true, limit: Math.min(keys.length, 100) });
    return { rows: [...read.rows].sort((a, b) => at.get(a.key)! - at.get(b.key)!).slice(0, n), total: Math.max(read.total, keys.length) };
  };
  const waitRows = await inOrder(askKeys, asks);
  const start = await inOrder(w.start, limit);
  const heldPage = w.held.slice(0, WAITS_PAGE);
  const waits = { ...(await inOrder(heldPage.map((h) => h.key), WAITS_PAGE)), total: w.held.length, holders: await holdersOf(ctx, p.userId, heldPage) };
  const records = await recordsWaitingOn(ctx, p, asks);
  const conflicts = { ...(await conflictsWaitingOn(ctx, p, asks)), news: await conflictsSettledAlone(ctx, p) };
  const unasked = await unaskedOf(ctx, p, WAIT_SCAN);
  const waiting = { rows: waitRows.rows, total: askKeys.length, why: w.why, ...(Object.keys(w.frees).length ? { frees: w.frees } : {}), approvals: w.approvals, records, conflicts, insights: await insightGroups(ctx, p, w.insights), ...(unasked.length ? { unasked } : {}) };
  const watched = await list(await find(ctx, p, { watcher: 'me', publicly: true, ...page }));
  // What is due among the person's own: owned, held, or watched, overdue first.
  const theirs = [...new Set([...owned.rows, ...(await find(ctx, p, { holder: 'me', open: true, limit: 100 })).rows, ...watched.rows].map((r) => r.key))];
  const overdue = theirs.length ? await find(ctx, p, { keys: theirs, due: 'overdue', limit }) : { rows: [], total: 0 };
  const soon = theirs.length ? await find(ctx, p, { keys: theirs, due: 'soon', limit }) : { rows: [], total: 0 };
  const due = { rows: [...overdue.rows, ...soon.rows].slice(0, limit), total: overdue.total + soon.total };
  const load = (await loadsOf(ctx.dbRead, p.orgId, new Date(), { users: [p.userId] }))[0] ?? loadOf({ userId: p.userId, name: 'you', email: null, open: 0, mirrored: 0, finished: 0 }, 1);
  const elsewhere = await asked;
  return { owned, running, stopped, machine, waiting, start, waits, watched, due, load, ...(elsewhere ? { elsewhere } : {}) };
}

const rowLine = (r: Row, why?: readonly string[]): string => `  ${r.key}  ${r.state}  ${r.title}  in ${r.workspace}${r.owner ? `  owner ${r.owner}` : ''}${r.run ? `  working: ${r.run}` : ''}${r.resume ? `  ${r.resume}` : ''}${why?.length ? `  waits for you to ${why.join(' or ')}` : ''}${r.due?.overdue ? `  OVERDUE ${r.due.date}` : r.due?.soon ? `  due soon ${r.due.date}` : ''}`;

const recordLine = (r: WaitingRecord, root: string): string => `  ${r.ref}  ${r.revision?.clash ? 'accepted, your revision clashes' : r.revision ? 'accepted, revision waits' : r.promotion ? 'accepted, move waits' : 'proposed'}  ${r.title}  in ${r.workspace}${changesOf(r) ? `  ${changesOf(r)}` : ''}  waits for you to ${r.revision?.clash ? 'write it again or drop it' : 'accept or decline it'}  ${root}${r.url}`;

/** Approvals from other systems, for an agent to read and name: only its person decides one, at its link or on the Desk. */
function elsewhereText(e: Elsewhere | undefined): string[] {
  if (!e) return [];
  const head = `Approvals that wait on you in other systems (${e.total}); only your person decides one, in the Inbox or at its link:`;
  if (e.error) return [head, `  unknown: ${e.error}`];
  return [head, ...(e.rows.length ? e.rows.map((a) => `  ${a.source}  ${a.title}${a.requester ? `  asked by ${a.requester}` : ''}${a.url ? `  ${a.url}` : ''}`) : ['  none'])];
}

/** The person's work with only the first `limit` of each kind of ask, each total as it was: a list answers a page where the Inbox reads them all. */
export function asksPage(m: Mine, limit: number): Mine {
  const { waiting: w } = m;
  const cut = <L extends { readonly rows: readonly unknown[] }>(l: L): L => ({ ...l, rows: l.rows.slice(0, limit) });
  return { ...m, waiting: { ...cut(w), records: cut(w.records), conflicts: cut(w.conflicts) } };
}

/** The person's own work as text, for an agent: each list with its total, and the read that goes on. `root` makes a record's link absolute; `asked` is what they asked for, as asked.ts says it. */
export function mineText(m: Mine, root = '', asked = ''): string {
  const rec = m.waiting.records;
  const section = (title: string, l: MineList, more: string, why?: Readonly<Record<string, readonly string[]>>): string[] => [
    `${title} (${l.total}):`,
    ...(l.rows.length ? l.rows.map((r) => rowLine(r, why?.[r.key])) : ['  none']),
    ...(l.total > l.rows.length ? [`  ${l.total - l.rows.length} more. more: ${more}`] : []),
  ];
  return [
    'Your work across every space. Act with vantage_item; read one with vantage_read <key>.',
    `Your load: ${loadText(m.load)}${m.load.over ? '; more than you can finish soon at your pace' : ''}. A fact to read, not an item (VAN-3088).`,
    '',
    ...section('Waits on you: reviews, questions, and moves a role of yours makes', m.waiting, 'GET /api/v1/items?list=mine', m.waiting.why),
    `Records that wait on you to accept or decline them (${rec.total}); only your person rules, at the link or POST /api/v1/decisions/<ref>/rule:`,
    ...(rec.rows.length ? rec.rows.map((r) => recordLine(r, root)) : ['  none']),
    ...(rec.total > rec.rows.length ? [`  ${rec.total - rec.rows.length} more. more: GET /api/v1/items?list=mine`] : []),
    `Conflicts between records, and challenges to one, that wait on you to settle them (${m.waiting.conflicts.total}); only your person settles one, read it with vantage_read conflicts/<n>:`,
    ...(m.waiting.conflicts.rows.length ? m.waiting.conflicts.rows.map((c) => `  conflicts/${c.number}  ${c.records.join(' and ')}  ${conflictAsk(c)}  ${root}${c.url}`) : ['  none']),
    `Insights that wait on you, by space and detector; act on each or dismiss it, or hand them to a program agent (vantage_read one for its evidence and act):`,
    ...(m.waiting.insights.length ? m.waiting.insights.map((g) => `  ${g.workspace}  ${g.detector}  ${g.total} card${g.total === 1 ? '' : 's'}  first ${g.first.key} ${g.first.title}  more: vantage_outline "?label: detector=${g.detector} state: open"`) : ['  none']),
    ...elsewhereText(m.elsewhere),
    ...(asked ? ['', asked] : []),
    ...(m.start?.total ? ['', ...section('Yours to start, or hand to your agents: nobody holds them and none is delegated', m.start, 'vantage_outline @me')] : []),
    '',
    `You wait on, each with who moves it next and since when (${m.waits?.total ?? 0}):`,
    ...(m.waits?.rows.length ? m.waits.rows.map((r) => {
      const h = m.waits.holders[r.key];
      return `  ${r.key}  ${r.title}  in ${r.workspace}${h ? `  held by ${h.name} (${h.kind}) since ${clockOf(h.since)}: ${h.line}` : ''}`;
    }) : ['  none']),
    ...((m.waits?.total ?? 0) > (m.waits?.rows.length ?? 0) ? [`  ${m.waits.total - m.waits.rows.length} more. more: GET /api/v1/items?list=mine`] : []),
    '',
    ...section('Your agents work now', m.running, 'GET /api/v1/items?working=me'),
    ...(m.stopped.total ? ['', ...section('Your agents stopped before they finished, held for them to resume', m.stopped, 'GET /api/v1/items?resuming=me')] : []),
    ...(m.machine.total ? ['', ...section('Work you started waits on your machine: open or wake the worker for each', m.machine, 'vantage_read <key> for each')] : []),
    '',
    ...section('You own, not done', m.owned, 'GET /api/v1/items?owner=me'),
    '',
    ...section('Overdue or due soon, of yours', m.due, 'GET /api/v1/items?owner=me&due=overdue'),
    '',
    ...section('You watch', m.watched, 'GET /api/v1/items?watcher=me'),
    ...(m.snoozed?.length
      ? ['', `Snoozed, out of your Inbox and lists until the time each names; unsnooze with {"item": "<key>", "snooze": false} (${m.snoozed.length}):`, ...m.snoozed.map((s) => `  ${s.key}  ${s.title}  in ${s.workspace}  ${s.until ? `until ${clockOf(s.until)}` : `until ${s.follows?.key} moves to now`}${s.auto ? '  snoozed itself: every open part waits on its start day' : s.follows ? '  snoozed itself: a task follows the work it frees' : ''}`)]
      : []),
  ].join('\n');
}
