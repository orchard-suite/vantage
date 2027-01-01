/**
 * Worked-out state (VAN-3009). A kind whose lifecycle gives
 * moves to `proof` is moved by the hub, never by a person, when its proof
 * says so: its parts and the items it names as proof, by their state; the
 * boxes it names as proof, by whether a connector saw their real thing; and
 * the commits that name it (VAN-3026), which say work landed but never
 * start or finish it alone; and the releases that carried those
 * commits (VAN-3057), which ship an item reported done once they carry
 * every one; and the pipelines that passed release-damnit verify for a
 * commit named as a pipeline (VAN-3070), each a named piece of proof that
 * is done, as a finished part is. An item is under way only while someone
 * holds it, a part of it is under way, or every line of its Done when is met
 * and it waits on a release (VAN-3136); when none is true, the kind's `work
 * stops` move takes it back to where its work starts, keeping its progress.
 * A kind that draws a delivery path (VAN-3059) is walked
 * through its stages by the evidence they name instead (`delivery.ts`).
 * A move made from proof carries the time the newest proof landed, so work
 * proven late is placed when it happened.
 * A move into done by proof carries the grade its proof earns (VAN-3079):
 * proven, unless a part or an item named as proof is only approved or
 * attested, or a ticket another tracker closed is, and then the weakest of
 * them. An item a person made done in a state proof moves on from is
 * moved on when its proof is done, so its grade rises. An open item that
 * still waits on a run or on a record's ruling is never finished by proof:
 * code that landed is not the change its approval lets through. Every worked move is an event
 * like any other, made by the hub in the same transaction as the change
 * that caused it, and once that commits the people the item names are
 * told, as they are of any move (VAN-6001).
 */
import { maybe, type Db } from '../db/db.ts';
import { loadStored, type ImportMap } from '../documents/model.ts';
import { classOf, rootOf, type KindDef, type KindRow } from './kinds.ts';
import { syncApprovals } from './approvals.ts';
import { membersOf, namedBy, namesWork } from './gate.ts';
import { append, HUB, stateById } from './store.ts';
import { noticeWrite, type Appended } from './notify-items.ts';
import type { AppContext } from '../context.ts';
import type { ItemState } from './state.ts';
import { GRADES, weakest, type Grade } from './grade.ts';
import { isCarrierTarget, isCommitTarget, isReleaseTarget, isVerifiedTarget, parseCarrierTarget, parseCommitTarget, parseReleaseTarget, parseVerifiedTarget, type CarriedProof, type CarrierKind, type CommitProof, type ReleaseProof, type VerifiedProof } from './commit-target.ts';
import { deliverySteps, finishMove, hasDeliveryPath, liveStep, pastTheWork, stillCarried, type Step } from './delivery.ts';
import { allMet, criteriaOf } from './criteria.ts';
import { unmergedIn } from './unmerged.ts';
import { partsLines } from './parts-lines.ts';
import { ticketLines } from './ticket-lines.ts';
import { checkMoveFrom, notGreen, proofPass } from './proof-check.ts';
import { levelOf } from './steps.ts';
import { stepsOf } from './lanes.ts';
import type { StepLevel } from '@vantage/model';
import type { CheckResult, EvidenceContext, SwitchState } from './evidence.ts';
import { stepCheckName } from './question-shape.ts';
import { sendBack } from './failure.ts';
import { beforeMoving, showsProof } from './proof-shows.ts';
import { closedByCommit, keepReach } from './proof-reach.ts';
import { isVersionRef } from './version-ref.ts';
import { gateReader } from './pipeline-approvals.ts';
import { parseTicket, ticketClass, ticketState } from './tickets.ts';
import { isMessageTarget, messageItems } from './messages.ts';
import { stepPartSql, YES_OPEN } from './sql-rules.ts';
import { NEWEST_RELEASE } from './showcase-rules.ts';
import { ranNote, runItems, type RunWork } from './run-work.ts';
import { askDropped, backFromProof, mayAskToDrop, nothingLeft } from './request-work.ts';

/** Whether the hub moves items of this kind on from their proof; a `work stops` move back to the start alone is no proof of work (VAN-3136). */
export function isWorked(def: KindDef): boolean {
  return def.moves.some((m) => (m.who ?? []).includes('proof') && classOf(def, m.to) !== 'not-started');
}

/** Whether someone is on an item now (VAN-3136): a person holds it, or a run's claim has not run out. */
export function heldNow(s: Pick<ItemState, 'holders' | 'claim'>, now = Date.now()): boolean {
  return s.holders.length > 0 || (!!s.claim && Date.parse(s.claim.until) > now);
}

/**
 * Whether a state waits only on proof: every move out of it is a proof
 * move, as `reported` is, and as each stage of a delivery path after the
 * work is (VAN-3059). An item there is finished work that waits for a
 * machine to say where it has reached (VAN-3057), and is no work a lane
 * does (VAN-3058).
 */
export function waitsOnProof(def: KindDef, state: string): boolean {
  const out = def.moves.filter((m) => m.from === state);
  return out.length > 0 && out.every((m) => (m.who ?? []).includes('proof'));
}

/**
 * Whether a state waits on a person: every move out of it is an approval,
 * as a delivery path's gate is (VAN-3059). The work is done and submitted;
 * a lane has nothing to do there either.
 */
export function waitsOnPerson(def: KindDef, state: string): boolean {
  const out = def.moves.filter((m) => m.from === state);
  return out.length > 0 && out.every((m) => m.approval === true);
}

export interface Proof {
  /** Parts and items named as proof, with their state's class, since when, and for one that is done how sure it is (VAN-3079); a closed ticket is attested, and a ticket keeps its tracker's status and link while it is read. */
  readonly items: readonly { readonly key: string; readonly class: ItemState['class']; readonly since: string; readonly grade?: Grade | null; readonly ticket?: { readonly status?: string; readonly url?: string }; readonly run?: RunWork }[];
  /** Boxes named as proof: seen when a connector read their real thing, unread when nothing binds them to one. */
  readonly boxes: readonly { readonly target: string; readonly seen: boolean | 'unread'; readonly at: string | null }[];
  /** Commits that name the item in a Work trailer, oldest first. */
  readonly commits: readonly CommitProof[];
  /** The releases that carried those commits, one per commit carried. */
  readonly releases: readonly ReleaseProof[];
  /** The branches that carry those commits (VAN-3059). */
  readonly branches: readonly CarriedProof[];
  /** The deployments that carried those commits, the first per environment and commit (VAN-3059). */
  readonly deployments: readonly CarriedProof[];
  /** The passed tests that carried those commits, the first per pipeline and commit (VAN-3171). */
  readonly tests: readonly CarriedProof[];
  /** The pipelines that passed release-damnit verify for a commit named as a pipeline (VAN-3070); each is done proof. */
  readonly verified: readonly VerifiedProof[];
  /** Each named check's newest answer on the item (VAN-3063). */
  readonly checks: readonly CheckResult[];
  /** Each feature switch's newest state per tier on the item (VAN-3171). */
  readonly switches: readonly SwitchState[];
  /** The newest release under the item, as `host/owner/name@tag`, when it was asked for. */
  readonly release?: string;
  /** When the newest piece of proof changed. */
  readonly at: string | null;
}

const iso = (d: Date | string): string => new Date(d).toISOString();

/** What an item's proof says now; a request's proof is also the work that came from it (VAN-3155). `released` also names the newest release under it, as its line does. */
export async function readProof(db: Db, item: Pick<ItemState, 'id' | 'links'>, request = false, released = false): Promise<Proof> {
  const named = item.links.filter((l) => l.rel === 'proof');
  const itemIds = named.filter((l) => !l.target.includes('#') && !l.target.startsWith('ticket:') && !isMessageTarget(l.target) && !isCommitTarget(l.target) && !isReleaseTarget(l.target) && !isCarrierTarget(l.target) && !isVerifiedTarget(l.target)).map((l) => l.target);
  // Its parts, the items it names as proof, and the items that link toward it, as a milestone's are; a step under it is waited on, never proof (VAN-3139).
  const rows = await db.query<{ key: string; class: ItemState['class']; state_since: Date; grade: Grade | null }>(
    `select i.key, i.class, i.state_since, i.grade from items i where i.id in (select c.id from items c where c.parent_id = $1 and not ${stepPartSql('$1')} union select unnest($2::text[]) union select item_id from item_links where rel = 'toward' and target = $1 union select item_id from item_links where $3::boolean and rel = 'came-from' and target = $1) order by i.key`,
    [item.id, itemIds, request],
  );
  const items: { key: string; class: ItemState['class']; since: string; grade?: Grade | null; ticket?: { status?: string; url?: string }; run?: RunWork }[] = rows.map((r) => ({ key: r.key, class: r.class, since: iso(r.state_since), grade: r.grade }));
  // A ticket a connector reads (VAN-3027): under way while it is open or unreadable, dropped when the tracker dropped it, not started before its first read, done once a read since the link no longer reports it.
  for (const l of named.filter((x) => x.target.startsWith('ticket:'))) {
    const t = await ticketState(db, item.id, 'proof', l.target);
    // A closed ticket takes the grade its tracker proved it with, where it says one (VAN-3206).
    items.push({ key: parseTicket(l.target)?.key ?? l.target, class: ticketClass(t.state), since: t.at, grade: t.state === 'closed' ? (t.proof?.grade ?? 'attested') : null, ticket: { ...(t.status ? { status: t.status } : {}), ...(t.url ? { url: t.url } : {}) } });
  }
  items.push(...(await messageItems(db, item)), ...(await runItems(db, item)));
  const boxes: { target: string; seen: boolean | 'unread'; at: string | null }[] = [];
  for (const l of named.filter((x) => x.target.includes('#') && !x.target.startsWith('run:'))) {
    const [docId, node] = l.target.split('#') as [string, string];
    const head = await maybe<{ yaml: string; imports: ImportMap }>(db, 'select v.yaml, v.imports from documents d join versions v on v.id = d.head_version_id where d.id = $1', [docId]);
    const bound = head ? loadStored(head.yaml, head.imports).model?.nodes.get(node)?.bind : undefined;
    if (!bound) {
      boxes.push({ target: l.target, seen: 'unread', at: null });
      continue;
    }
    const report = await maybe<{ report: { items: { kind: string; nodeId?: string }[] }; updated_at: Date }>(db, 'select report, updated_at from drift_reports where document_id = $1', [docId]);
    const missing = !report || report.report.items.some((i) => i.kind === 'declared-not-observed' && i.nodeId === node);
    boxes.push({ target: l.target, seen: !missing, at: report ? iso(report.updated_at) : null });
  }
  const commits = named.flatMap((l) => parseCommitTarget(l.target) ?? []).sort((a, b) => a.at.localeCompare(b.at));
  const releases = named.flatMap((l) => parseReleaseTarget(l.target) ?? []).map((r) => ({ ...r, at: iso(r.at) })).sort((a, b) => a.at.localeCompare(b.at));
  const carried = (kind: CarrierKind): CarriedProof[] => named.flatMap((l) => parseCarrierTarget(kind, l.target) ?? []).map((c) => ({ ...c, at: iso(c.at) })).sort((a, b) => a.at.localeCompare(b.at));
  const branches = carried('branch');
  const deployments = carried('deployed');
  const tests = carried('tested');
  const verified = named.flatMap((l) => parseVerifiedTarget(l.target) ?? []).map((v) => ({ ...v, at: iso(v.at) })).sort((a, b) => a.at.localeCompare(b.at));
  const { checks, switches, release } = await seenOn(db, item.id, released);
  const times = [...items.map((i) => i.since), ...boxes.flatMap((b) => (b.at ? [b.at] : [])), ...commits.map((c) => iso(c.at)), ...releases.map((r) => r.at), ...branches.map((b) => b.at), ...deployments.map((d) => d.at), ...tests.map((t) => t.at), ...verified.map((v) => v.at), ...checks.map((c) => c.at), ...switches.map((s) => s.at)].sort();
  return { items, boxes, commits, releases, branches, deployments, tests, verified, checks, switches, ...(release ? { release } : {}), at: times[times.length - 1] ?? null };
}

/**
 * Each named check's newest answer on an item (VAN-3063), each feature
 * switch's newest state per tier (VAN-3171), and, when asked, the newest
 * release under it, in one read. A look at a step is the step's own.
 */
async function seenOn(db: Db, itemId: string, released: boolean): Promise<{ readonly checks: CheckResult[]; readonly switches: SwitchState[]; readonly release: string | undefined }> {
  const rows = await db.query<{ type: 'checked' | 'switched' | 'released'; name: string; tier: string | null; yes: boolean; at: Date; error: string | null }>(
    `(select distinct on (type, coalesce(data ->> 'check', data ->> 'switch')) type, coalesce(data ->> 'check', data ->> 'name') as name, data ->> 'tier' as tier, coalesce(data ->> 'pass', data ->> 'on')::boolean as yes, at, data ->> 'error' as error
       from item_events where item_id = $1 and (type = 'switched' or (type = 'checked' and data ->> 'check' not like $2)) order by type, coalesce(data ->> 'check', data ->> 'switch'), position desc)${released ? `
     union all select 'released', r.release, null, null, null, null from (select ${NEWEST_RELEASE} as release from items i where i.id = $1) r where r.release is not null` : ''}`,
    [itemId, `${stepCheckName('')}%`],
  );
  return {
    checks: rows.filter((r) => r.type === 'checked').map((r) => ({ name: r.name, pass: r.yes, at: iso(r.at), ...(r.error ? { error: r.error } : {}) })),
    switches: rows.filter((r) => r.type === 'switched').map((r) => ({ name: r.name, tier: r.tier!, on: r.yes, at: iso(r.at) })),
    release: rows.find((r) => r.type === 'released')?.name,
  };
}

/**
 * The state the proof says an item is in, by class: done when every piece
 * of proof is done or seen. Short of that, it is under way only while it is
 * held, a part or an item named as proof is under way, or it waits only on
 * proof (`settled`), and otherwise not started (VAN-3136): landed commits,
 * done parts, and seen boxes are progress, never a start. Parked parts do
 * not count; a verified pipeline is a piece that is done (VAN-3070). A
 * commit never finishes an item: with commits and nothing else, an item
 * that waits only on proof, or is already done, is done once releases carry
 * every one of its commits (VAN-3057). With no proof at all, only whether
 * it is held speaks, and a settled item stays where it is.
 */
export function provenClass(p: Proof, settled = false, held = false): ItemState['class'] | undefined {
  const items = [...p.items.filter((i) => i.class !== 'parked'), ...p.verified.map((v) => ({ key: v.pipeline, class: 'done' as const, since: v.at }))];
  const boxes = p.boxes.filter((b) => b.seen !== 'unread');
  const started = settled || held;
  if (!items.length && !boxes.length) {
    if (!p.commits.length) return settled ? undefined : held ? 'in-progress' : 'not-started';
    const released = p.commits.every((c) => p.releases.some((r) => r.repository === c.repository && r.sha === c.sha));
    if (settled) return released ? 'done' : 'in-progress';
    return held ? 'in-progress' : 'not-started';
  }
  const done = items.every((i) => i.class === 'done') && boxes.every((b) => b.seen === true);
  if (done) return 'done';
  return started || items.some((i) => i.class === 'in-progress') ? 'in-progress' : 'not-started';
}

/** The grade proof earns an item it makes done (VAN-3079): the weakest of its done items, and proven for everything a machine read. */
export function proofGrade(p: Proof): Grade {
  return weakest(p.items.filter((i) => i.class === 'done').map((i) => i.grade ?? 'proven'));
}

/**
 * The path of proof moves from where the item stands to a state of the
 * class the proof says; empty when none is drawn. An item already of that
 * class stays, unless it is done on a person's word (`onward`) and proof
 * moves it on to another done state (VAN-3079).
 */
export function provenPath(def: KindDef, from: string, want: ItemState['class'], onward = false): string[] {
  if (classOf(def, from) === want && !(onward && want === 'done')) return [];
  const proofMoves = def.moves.filter((m) => (m.who ?? []).includes('proof'));
  const seen = new Set([from]);
  let frontier: string[][] = [[from]];
  while (frontier.length) {
    const next: string[][] = [];
    for (const path of frontier) {
      for (const m of proofMoves.filter((x) => x.from === path[path.length - 1])) {
        if (seen.has(m.to)) continue;
        const p = [...path, m.to];
        // Rest is reached only by its own rule (VAN-3164), never as the way to a class.
        if (classOf(def, m.to) === want && m.to !== restOf(def)) return p.slice(1);
        seen.add(m.to);
        next.push(p);
      }
    }
    frontier = next;
  }
  return [];
}

/** How many levels up a chain of proof a change moves items in one transaction: a part, its parent, a milestone, and on. */
const CASCADE_MAX = 8;

/**
 * Moves each worked item the proof has moved, by the hub, inside the
 * caller's transaction, and then whatever names a moved item as proof, up
 * the chain: a part ships its parent, which meets its milestone. Each step
 * is a `moved` (or `graded`) event that names the proof, kept in `told`
 * for the caller to tell once its transaction commits. Answers the keys it
 * moved.
 */
export async function rework(tx: Db, orgId: string, itemIds: Iterable<string>, told: Appended[]): Promise<string[]> {
  const moved: string[] = [];
  let next = [...new Set(itemIds)];
  for (let level = 0; next.length && level < CASCADE_MAX; level++) {
    const changed = await reworkOnce(tx, orgId, next, told, moved);
    next = changed.length ? await dependents(tx, changed) : [];
  }
  return [...new Set(moved)];
}

/** Whether a workspace mirrors a tracker now (VAN-3076): its tracker holds every item in it, and the hub moves none of them back (VAN-3136). */
export async function mirrorsLive(tx: Db, workspaceId: string, seen = new Map<string, boolean>()): Promise<boolean> {
  const known = seen.get(workspaceId);
  if (known !== undefined) return known;
  const live = !!(await maybe(tx, 'select 1 as x from workspace_mirrors where workspace_id = $1 and live', [workspaceId]));
  seen.set(workspaceId, live);
  return live;
}

/** One pass of `rework` over these items; answers the ids of the ones it moved. */
async function reworkOnce(tx: Db, orgId: string, itemIds: readonly string[], told: Appended[], moved: string[]): Promise<string[]> {
  const changed: string[] = [];
  const mirrors = new Map<string, boolean>();
  for (const id of new Set(itemIds)) {
    let s = await stateById(tx, id, true);
    if (!s) continue;
    const kind = await maybe<KindRow>(tx, 'select * from item_kinds where id = $1', [s.kindId]);
    if (!kind) continue;
    const def = kind.definition;
    const worked = isWorked(def);
    // The people a move names are read once, and only when it moves.
    let members: Awaited<ReturnType<typeof membersOf>> | undefined;
    const namer = async (): Promise<(x: ItemState) => ReturnType<typeof namedBy>> => {
      const m = (members ??= await membersOf(tx, orgId, def));
      return (x) => namedBy(def, x, m);
    };
    // Its parts meet or open its `(parts)` lines before its lines are read (VAN-3015), on every kind.
    s = await partsLines(tx, orgId, s, namer);
    s = await ticketLines(tx, orgId, s, namer);
    if (!(await mirrorsLive(tx, s.workspaceId, mirrors))) s = await syncApprovals(tx, orgId, def, s, namer, told);
    // On a kind whose proof only shows, how far its code got is kept beside it and people move it (VAN-3170).
    if (showsProof(def)) {
      const proof = await readProof(tx, s, rootOf(def) === 'request');
      s = await keepReach(tx, orgId, def, s, proof, namer);
      if (rootOf(def) === 'request') await askDropped(tx, orgId, def, s, proof, await nothingLeft(tx, def, s, proof), await namer());
      continue;
    }
    // A kind proof never moves on still finishes when its lines are met, and still stops when nobody is on it (VAN-3136); its tracker alone moves a mirrored one.
    // A free lifecycle has no state that waits on proof, so a commit's word that the item is done finishes it as met lines do (VAN-3170).
    const said = !!def.free && isOpen(s) && (await closedByCommit(tx, def, s.id));
    if (!worked && !mayStop(def, s) && !mayFinish(s) && !said && !checkMoveFrom(def, s.state) && !(await mayAskToDrop(tx, def, s))) continue;
    const tracked = await mirrorsLive(tx, s.workspaceId, mirrors);
    if (tracked && !worked) continue;
    const proof = await readProof(tx, s, rootOf(def) === 'request');
    // What was known before its owner turned moving on moves nothing (VAN-3170).
    if (await beforeMoving(tx, def, s, proof.at)) continue;
    const before: ItemState = s;
    // Work whose every part was dropped shipped nothing, so the hub never makes it done either: its owner says.
    const dropped = await nothingLeft(tx, def, s, proof);
    // Its tracker alone says a version it mirrors was released: proof starts one and never ships it.
    const version = tracked && isVersionRef(s.ref);
    const waits = s.class !== 'done' && (version || dropped || (await waitsOnYes(tx, s)));
    // A free lifecycle finishes by what its space's check level leaves open (VAN-3154).
    const check = def.free ? levelOf('check', def.steps, await stepsOf(tx, s)) : 'proof';
    // Proof and a met Done when take turns: proof starts it, every line met finishes it, and proof may then ship it (VAN-3128).
    for (let round = 0; round < 3; round++) {
      const at: ItemState = s;
      const lined = await linesMet(tx, s, said);
      // Work with a commit not merged yet is not done, whatever ticked its lines (VANW-1456).
      const unmerged = lined && s.class !== 'done' && (await unmergedIn(tx, [s])).has(s.id);
      const met = lined && !unmerged;
      const finish = waits || mayLand(s, proof) ? undefined : await metFinish(tx, orgId, def, s, proof, met, check);
      if (finish) s = await hubMove(tx, orgId, def, s, finish.to, proof, told, await namer(), s.ticks.length ? FINISHED : SAID);
      // Where proof checks built work, it passes the check too (VAN-3135).
      // On every kind that draws the check, the root's review too (VAN-3152).
      const pass = waits || unmerged ? undefined : await proofPass(tx, orgId, def, s, proof);
      if (pass) s = await hubMove(tx, orgId, def, s, pass.to, proof, told, await namer(), (await linesMet(tx, s)) ? PASSED : PASSED_UNLINED);
      const back = dropped && !tracked ? backFromProof(def, s) : undefined;
      if (back) s = await hubMove(tx, orgId, def, s, back, proof, told, await namer(), SENT_BACK);
      // Past its check with nothing to ship, it is done: no commit names it and no open part or proof box waits (VAN-3153).
      for (const to of worked && !tracked && !waits && !unmerged ? nothingToShip(def, s, proof) : []) {
        const was = s;
        const data = { type: 'moved', from: s.state, to, class: classOf(def, to)!, note: NOTHING_TO_SHIP, ...(classOf(def, to) === 'done' ? { grade: 'attested' as const } : {}) } as const;
        s = await append(tx, { orgId, itemId: s.id, before: s, data, actor: HUB, key: undefined, answer: `${s.key} moved ${was.state} → ${to}: ${NOTHING_TO_SHIP}`, named: await namer(), heard: (x) => told.push({ ...x, actor: HUB }) });
        told.push({ before: was, after: s, data, actor: HUB });
      }
      // Work whose every line is met and waits on its release is still under way, held or not.
      const held = (tracked && !version) || heldNow(s) || (met && s.class === 'in-progress');
      // Failed delivery sends work back to where it came from, marked failed (VAN-3064).
      const failed = worked && !tracked ? await sendBack(tx, orgId, def, s, [...new Set(proof.commits.map((c) => c.repository))], proof.checks) : undefined;
      if (failed) {
        const was = s;
        const data = { type: 'moved', from: s.state, to: failed.to, class: classOf(def, failed.to)!, note: `sent back: ${failed.failed.what}${failed.failed.link ? ` (${failed.failed.link})` : ''}`, proven: failed.at, failed: failed.failed } as const;
        s = await append(tx, { orgId, itemId: s.id, before: s, data, actor: HUB, key: undefined, answer: `${s.key} moved ${was.state} → ${failed.to}: ${failed.failed.what}`, named: await namer(), heard: (x) => told.push({ ...x, actor: HUB }) });
        told.push({ before: was, after: s, data, actor: HUB });
        break;
      }
      const due = worked ? await stepsFor(tx, orgId, def, s, proof, held, met && !tracked) : stopSteps(def, s, held, proof);
      const end = waits ? due.findIndex((x) => classOf(def, x.to) === 'done') : -1;
      const steps = end < 0 ? due : due.slice(0, end);
      if (!steps.length) {
        const regrade = s === before ? gradeNow(def, s, proof) : undefined;
        if (regrade) {
          const data = { type: 'graded', grade: regrade, note: `its proof now earns ${regrade}` } as const;
          const was = s;
          s = await append(tx, { orgId, itemId: s.id, before: s, data, actor: HUB, key: undefined, answer: `${s.key} is done, ${regrade}, by its proof`, named: await namer() });
          told.push({ before: was, after: s, data, actor: HUB });
        }
        break;
      }
      const summary = proofSummary(proof);
      for (const { to, at: when, approvedBy, skipped } of steps) {
        const was = s;
        const ran = rootOf(def) === 'request' && classOf(def, to) === 'done' ? ranNote(proof.items) : undefined;
        const why = `${approvedBy?.length ? `approved in the pipeline by ${approvedBy.join(', ')}; ` : ''}${skipped?.length ? `live in production before anyone made ${skipped.join(', ')}; ` : ''}`;
        const data = { type: 'moved', from: s.state, to, class: classOf(def, to)!, ...(ran ? { note: ran, audience: 'public' as const } : { note: `${why}worked out from its proof (${summary})` }), ...(when ? { proven: when } : {}), ...(classOf(def, to) === 'done' ? { grade: proofGrade(proof) } : {}) } as const;
        s = await append(tx, { orgId, itemId: s.id, before: s, data, actor: HUB, key: undefined, answer: `${s.key} moved ${s.state} → ${to} by its proof`, named: await namer(), heard: (x) => told.push({ ...x, actor: HUB }) });
        told.push({ before: was, after: s, data, actor: HUB });
      }
      if (s === at) break;
    }
    // A request whose work was all dropped asks its owner what becomes of it (VAN-3155), and so does work whose every part was; the question moves nothing.
    if (!tracked || rootOf(def) === 'request') await askDropped(tx, orgId, def, s, proof, dropped, await namer());
    if (s === before) continue;
    moved.push(s.key);
    changed.push(s.id);
  }
  return changed;
}

/** What an item's proof holds, in one line, for the note on a move it makes. */
function proofSummary(proof: Proof): string {
  return `${proof.items.length} item${proof.items.length === 1 ? '' : 's'}, ${proof.boxes.length} box${proof.boxes.length === 1 ? '' : 'es'}${proof.commits.length ? `, ${proof.commits.length} commit${proof.commits.length === 1 ? '' : 's'}` : ''}${proof.releases.length ? `, released in ${[...new Set(proof.releases.map((r) => r.tag))].join(', ')}` : ''}${proof.deployments.length ? `, deployed to ${[...new Set(proof.deployments.map((d) => d.name))].join(', ')}` : ''}${proof.verified.length ? `, verified in pipeline ${proof.verified.map((v) => v.pipeline).join(', ')}` : ''}`;
}

/** Why the hub made a move its proof did not walk: every line met finishes the work (VAN-3128), and proof passes its check (VAN-3135). */
const FINISHED = { note: 'every line of its Done when is met', submits: true } as const;
const SAID = { note: 'a commit says it is done, and its code is out', submits: true } as const;
const PASSED = { note: 'its proof passed the check: every line of its Done when is ticked with its evidence, its commits landed, and their pipeline is green', submits: false } as const;
const PASSED_UNLINED = { note: 'it has no Done when to check: it passes on the word of whoever asked for the check', submits: false } as const;

const SENT_BACK = { note: 'sent back: every part of it was dropped, so nothing will ship from here', submits: false } as const;

/** The hub's own move for an item whose lines and proof say so: a finish, a check passed, or a way back. */
async function hubMove(tx: Db, orgId: string, def: KindDef, s: ItemState, to: string, proof: Proof, told: Appended[], named: (x: ItemState) => ReturnType<typeof namedBy>, why: { readonly note: string; readonly submits: boolean }): Promise<ItemState> {
  const done = classOf(def, to) === 'done';
  const data = { type: 'moved', from: s.state, to, class: classOf(def, to)!, note: why.note, ...(proof.at ? { proven: proof.at } : {}), ...(why.submits ? { submits: { userId: null, agentId: null } } : {}), ...(done ? { grade: 'attested' as const } : {}) } as const;
  const after = await append(tx, { orgId, itemId: s.id, before: s, data, actor: HUB, key: undefined, answer: `${s.key} moved ${s.state} → ${to}: ${why.note}`, named });
  told.push({ before: s, after, data, actor: HUB });
  return after;
}

/** Whether an item still waits on a yes it named: a run not ended, or a record not ruled. */
export async function waitsOnYes(tx: Db, s: Pick<ItemState, 'id' | 'links'>): Promise<boolean> {
  if (!s.links.some((l) => l.rel === 'waits-on')) return false;
  return !!(await maybe(tx, `select 1 as x from item_links l where l.item_id = $1 and ${YES_OPEN} limit 1`, [s.id]));
}

/** Whether every line of an item's Done when is met; for an item with none, whether a commit's word stands for them (`said`). */
async function linesMet(tx: Db, s: ItemState, said = false): Promise<boolean> {
  if (!s.bodyId || (!s.ticks.length && !said)) return said;
  const body = (await maybe<{ text: string }>(tx, 'select text from item_bodies where id = $1', [s.bodyId]))?.text ?? '';
  const lines = criteriaOf(body, s.ticks);
  return lines.length ? allMet(lines) : said;
}

/** Whether an agent's live run is on an item no commit names yet: the run may still land one (VAN-3153), so the hub reports nothing done for it. */
const mayLand = (s: Pick<ItemState, 'claim'>, proof: Proof): boolean => !proof.commits.length && heldNow({ holders: [], claim: s.claim }) && !!s.claim?.agentId;

const NOTHING_TO_SHIP = 'nothing to ship: no commit names it';

/**
 * The states an item past its check walks to done when it has nothing to
 * ship (VAN-3153): it stands on its kind's delivery path after the check,
 * no commit names it, no part or proof item of it is open, it names no
 * proof box, and nobody holds or claims it. Empty otherwise.
 */
export function nothingToShip(def: KindDef, s: ItemState, proof: Pick<Proof, 'commits' | 'items' | 'boxes'>): string[] {
  if (!hasDeliveryPath(def) || s.class !== 'in-progress' || heldNow(s)) return [];
  if (proof.commits.length || proof.boxes.length || proof.items.some((i) => i.class !== 'done' && i.class !== 'parked')) return [];
  const past = def.moves.some((m) => m.step === 'check' && m.to === s.state) || (pastTheWork(def, s.state) && !checkMoveFrom(def, s.state));
  return past ? provenPath(def, s.state, 'done') : [];
}

/** Whether a met Done when may finish an item: it is open, under way or not, and someone ticked a line of it. */
const mayFinish = (s: Pick<ItemState, 'class' | 'ticks'>): boolean => isOpen(s) && s.ticks.length > 0;

const isOpen = (s: Pick<ItemState, 'class'>): boolean => s.class === 'in-progress' || s.class === 'not-started';

/** The state a kind's started work rests in when nobody is on it (VAN-3164); none for a kind whose work goes back to where it starts. */
export const restOf = (def: Pick<KindDef, 'states'>): string | undefined => def.states.find((x) => x.rest)?.id;

/** The proof move a kind draws from one state straight to another, if any. */
const proofMove = (def: KindDef, from: string, to: string | undefined): boolean => !!to && def.moves.some((m) => m.from === from && m.to === to && (m.who ?? []).includes('proof'));

/** Whether a state of a kind draws a `work stops` move out: back to where its work starts (VAN-3136), or to rest (VAN-3164). */
export const stopsIn = (def: KindDef, state: string): boolean => classOf(def, state) === 'in-progress' && state !== restOf(def) && def.moves.some((m) => m.from === state && (m.who ?? []).includes('proof') && (classOf(def, m.to) === 'not-started' || m.to === restOf(def)));

/** Whether proof says work landed: a commit, a part or a named item done, a box seen, or a pipeline verified. */
const progressed = (p: Proof): boolean => p.commits.length > 0 || p.verified.length > 0 || p.items.some((i) => i.class === 'done') || p.boxes.some((b) => b.seen === true);

/**
 * Where a kind with a rest state takes started work (VAN-3164): an item
 * under way that nobody is on rests; one paused that someone is on again
 * resumes; one never started whose work landed, or that began and went
 * back under an older rule, rests. Undefined when the rest rule says
 * nothing and the class rule decides.
 */
function restStep(def: KindDef, s: ItemState, want: ItemState['class'], proof: Proof): string[] | undefined {
  const rest = restOf(def);
  if (!rest) return undefined;
  if (s.state === rest) {
    if (want === 'not-started') return [];
    if (want !== 'in-progress') return undefined;
    const resume = def.moves.find((m) => m.from === rest && (m.who ?? []).includes('proof') && classOf(def, m.to) === 'in-progress');
    return resume ? [resume.to] : [];
  }
  if (want !== 'not-started' || !proofMove(def, s.state, rest)) return undefined;
  return s.class === 'in-progress' || s.began !== null || progressed(proof) ? [rest] : undefined;
}

/** Whether an item stands where its kind draws a `work stops` move out. */
const mayStop = (def: KindDef, s: Pick<ItemState, 'class' | 'state'>): boolean => s.class === 'in-progress' && stopsIn(def, s.state);

/**
 * The finish the hub makes for an open item whose every Done when line is
 * met and whose every commit a release carries (VAN-3128), held or not
 * (VAN-3136), unless a commit made for it waits to be merged or its run may
 * still land one (VANW-1456); none for an item with no Done when, or whose kind draws no
 * finish from where it stands. On a free lifecycle, code in a repository
 * that releases nothing is out once it lands (VAN-3170).
 */
async function metFinish(tx: Db, orgId: string, def: KindDef, s: ItemState, proof: Proof, met: boolean, check: StepLevel<'check'>): Promise<ReturnType<typeof finishMove>> {
  if (!met || !isOpen(s)) return undefined;
  if (def.free) return (await notGreen(tx, orgId, proof)).length ? undefined : finishMove(def, s.state, check);
  if (!proof.commits.every((c) => proof.releases.some((r) => r.repository === c.repository && r.sha === c.sha))) return undefined;
  return finishMove(def, s.state, check);
}

/** For a kind proof never moves on: back to where its work starts once nobody is on it, by the `work stops` move it draws (VAN-3136). */
function stopSteps(def: KindDef, s: ItemState, held: boolean, proof: Proof): Step[] {
  if (held || !mayStop(def, s) || waitsOnProof(def, s.state)) return [];
  const to = proofMove(def, s.state, restOf(def)) ? [restOf(def)!] : provenPath(def, s.state, 'not-started');
  return to.map((x) => ({ to: x, at: proof.at ?? '' }));
}

/**
 * The grade a done item's proof earns it now, when that differs from the
 * grade it has and no move is due (VAN-3079): its proof is all done, and
 * the grade is stronger, or the item stands where only proof brings it,
 * so the proof alone says how sure it is. Undefined when nothing changes.
 */
export function gradeNow(def: KindDef, s: Pick<ItemState, 'state' | 'class' | 'grade'>, proof: Proof): Grade | undefined {
  if (s.class !== 'done' || provenClass(proof, true) !== 'done') return undefined;
  const earned = proofGrade(proof);
  if (earned === s.grade) return undefined;
  const byProofOnly = def.moves.filter((m) => m.to === s.state).every((m) => (m.who ?? []).includes('proof'));
  return byProofOnly || GRADES.indexOf(earned) < GRADES.indexOf(s.grade ?? 'attested') ? earned : undefined;
}

/** The repositories the catalog shows a deployment for, among an item's commits (VAN-3059), and who approved those deployments' runs, for a gate (VAN-3171). */
export async function evidenceContext(db: Db, orgId: string, commits: readonly CommitProof[], gate?: { readonly def: KindDef; readonly item: ItemState }): Promise<EvidenceContext> {
  const repositories = [...new Set(commits.map((c) => c.repository))];
  if (!repositories.length) return { deployed: new Set() };
  const rows = await db.query<{ repository: string }>("select distinct repository from deployments where org_id = $1 and repository = any($2::text[]) and status = 'succeeded'", [orgId, repositories]);
  return { deployed: new Set(rows.map((r) => r.repository)), gate: gate && rows.length ? await gateReader(db, orgId, gate.def, gate.item, commits) : undefined };
}

/**
 * The moves an item's proof makes now, each with when its proof landed. A
 * kind with a delivery path walks its stages for an item proven by commits
 * alone (VAN-3059); an item standing at a stage whose evidence no longer
 * carries every commit goes back by the proof move the kind draws. Every
 * other item moves by the class its proof says. Proof never takes a done
 * item out of done (VAN-3130): a later commit is linked as its proof, and
 * the item stays.
 */
async function stepsFor(tx: Db, orgId: string, def: KindDef, s: ItemState, proof: Proof, held: boolean, met: boolean): Promise<Step[]> {
  const steps = await proofSteps(tx, orgId, def, s, proof, held, met);
  if (s.class !== 'done') return steps;
  const out = steps.findIndex((x) => classOf(def, x.to) !== 'done');
  return out < 0 ? steps : steps.slice(0, out);
}

async function proofSteps(tx: Db, orgId: string, def: KindDef, s: ItemState, proof: Proof, held: boolean, met: boolean): Promise<Step[]> {
  const byCommits = proof.commits.length > 0 && !proof.items.some((i) => i.class !== 'parked') && !proof.boxes.some((b) => b.seen !== 'unread') && !proof.verified.length;
  const path = (want: ItemState['class']): Step[] => provenPath(def, s.state, want).map((to) => ({ to, at: proof.at ?? '' }));
  if (hasDeliveryPath(def) && byCommits) {
    const ctx = await evidenceContext(tx, orgId, proof.commits, { def, item: s });
    // Work live in production with every line met is done, from wherever it stands (VAN-3184); a tracker's mirror is its tracker's.
    const live = met ? liveStep(def, s.state, proof.commits, proof, ctx) : undefined;
    if (live) {
      // Where the walk itself reaches done, it keeps the stages on the way.
      const walked = pastTheWork(def, s.state) ? deliverySteps(def, s, proof.commits, proof, ctx) : [];
      return walked.some((x) => x.to === live.to) ? walked : [live];
    }
    // Commits start nothing: the walk begins once someone is on it (VAN-3136).
    if (classOf(def, s.state) === 'not-started') return held ? path('in-progress') : [];
    if (!stillCarried(def, s.state, proof.commits, proof, ctx)) return path('in-progress');
    const walked = deliverySteps(def, s, proof.commits, proof, ctx);
    if (walked.length || held || s.class !== 'in-progress' || waitsOnProof(def, s.state)) return walked;
    return path('not-started');
  }
  // A state entered by naming the work waits on that work (VAN-3155): a request under way is done once what it became is.
  const settled = waitsOnProof(def, s.state) || s.class === 'done' || def.moves.some((m) => m.to === s.state && namesWork(m));
  const want = provenClass(proof, settled, held);
  if (!want) return [];
  // Done by a person's move: proof only certifies it, moving it on to a done state; it never undoes their word.
  if (doneByPerson(def, s)) return want === 'done' ? provenPath(def, s.state, want, true).map((to) => ({ to, at: proof.at ?? '' })) : [];
  return (restStep(def, s, want, proof) ?? provenPath(def, s.state, want)).map((to) => ({ to, at: proof.at ?? '' }));
}

/** Whether an item is done because a person or an agent moved it there, not proof (VAN-3079): the move it came in by is not a proof move. */
export function doneByPerson(def: KindDef, s: Pick<ItemState, 'class' | 'state' | 'enteredFrom'>): boolean {
  if (s.class !== 'done') return false;
  return def.moves.some((m) => m.from === s.enteredFrom && m.to === s.state && !(m.who ?? []).includes('proof'));
}

/** The worked items a change to these items may move: their parents, the items that name them as proof, the milestones they link toward, and the requests they came from. */
export async function dependents(tx: Db, itemIds: readonly string[]): Promise<string[]> {
  if (!itemIds.length) return [];
  const rows = await tx.query<{ id: string }>(
    "select parent_id as id from items where id = any($1::text[]) and parent_id is not null union select item_id as id from item_links where rel = 'proof' and target = any($1::text[]) union select target as id from item_links where rel = 'toward' and item_id = any($1::text[]) union select l.target as id from item_links l join items r on r.id = l.target join item_kinds k on k.id = r.kind_id where l.rel = 'came-from' and l.item_id = any($1::text[]) and k.root = 'request'",
    [[...itemIds]],
  );
  return rows.map((r) => r.id);
}

/** The worked items that name a box of this document as proof: a connector's run may have moved them. */
export async function boxDependents(tx: Db, documentId: string): Promise<string[]> {
  return (await tx.query<{ item_id: string }>("select item_id from item_links where rel = 'proof' and target like $1", [`${documentId}#%`])).map((r) => r.item_id);
}

/** Tells the people each worked move names, once the transaction that made it has committed; telling never fails what moved. */
export async function tellReworked(ctx: AppContext, told: readonly Appended[]): Promise<void> {
  if (told.length) await noticeWrite(ctx, HUB, told);
}
