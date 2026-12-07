/**
 * Worked-out state (VAN-3009). A kind whose lifecycle gives
 * moves to `proof` is moved by the hub, never by a person, when its proof
 * says so: its parts and the items it names as proof, by their state; the
 * boxes it names as proof, by whether a connector saw their real thing; and
 * the commits that name it (VAN-3026), which say work landed and so put it
 * under way, but never finish it alone; and the releases that carried those
 * commits (VAN-3057), which ship an item reported done once they carry
 * every one; and the pipelines that passed release-damnit verify for a
 * commit named as a pipeline (VAN-3070), each a named piece of proof that
 * is done, as a finished part is. A kind that draws a delivery path (VAN-3059) is walked
 * through its stages by the evidence they name instead (`delivery.ts`).
 * A move made from proof carries the time the newest proof landed, so work
 * proven late is placed when it happened.
 * A move into done by proof carries the grade its proof earns (VAN-3079):
 * proven, unless a part or an item named as proof is only approved or
 * attested, or a ticket another tracker closed is, and then the weakest of
 * them. An item a person made done in a state proof moves on from is
 * moved on when its proof is done, so its grade rises. Every worked move is an event
 * like any other, made by the hub in the same transaction as the change
 * that caused it, and once that commits the people the item names are
 * told, as they are of any move (VAN-6001).
 */
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { loadStored } from '../documents/model.ts';
import type { ImportMap } from '../documents/model.ts';
import { classOf, type KindDef, type KindRow } from './kinds.ts';
import { membersOf, namedBy } from './gate.ts';
import { append, HUB, stateById } from './store.ts';
import { noticeWrite, type Appended } from './notify-items.ts';
import type { AppContext } from '../context.ts';
import type { ItemState } from './state.ts';
import { GRADES, weakest, type Grade } from './grade.ts';
import { isCarrierTarget, isCommitTarget, isReleaseTarget, isVerifiedTarget, parseCarrierTarget, parseCommitTarget, parseReleaseTarget, parseVerifiedTarget, type CarriedProof, type CommitProof, type ReleaseProof, type VerifiedProof } from './commit-target.ts';
import { deliverySteps, finishMove, hasDeliveryPath, stillCarried, type Step } from './delivery.ts';
import { allMet, criteriaOf } from './criteria.ts';
import { proofPass } from './proof-check.ts';
import type { EvidenceContext } from './evidence.ts';
import { parseTicket, ticketState } from './tickets.ts';
import { itemTransaction, lockItems } from './feed.ts';

/** Whether the hub moves items of this kind from their proof. */
export function isWorked(def: KindDef): boolean {
  return def.moves.some((m) => (m.who ?? []).includes('proof'));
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
  /** Parts and items named as proof, with their state's class, since when, and for one that is done how sure it is (VAN-3079); a closed ticket is attested. */
  readonly items: readonly { readonly key: string; readonly class: ItemState['class']; readonly since: string; readonly grade?: Grade | null }[];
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
  /** The pipelines that passed release-damnit verify for a commit named as a pipeline (VAN-3070); each is done proof. */
  readonly verified: readonly VerifiedProof[];
  /** When the newest piece of proof changed. */
  readonly at: string | null;
}

const iso = (d: Date | string): string => new Date(d).toISOString();

/** What an item's proof says now. */
export async function readProof(db: Db, item: Pick<ItemState, 'id' | 'links'>): Promise<Proof> {
  const named = item.links.filter((l) => l.rel === 'proof');
  const itemIds = named.filter((l) => !l.target.includes('#') && !l.target.startsWith('ticket:') && !isCommitTarget(l.target) && !isReleaseTarget(l.target) && !isCarrierTarget(l.target) && !isVerifiedTarget(l.target)).map((l) => l.target);
  // Its parts, the items it names as proof, and the items that link toward it, as a milestone's are.
  // A part not started whose own commits have landed is under way: a parent reads the work on its parts.
  const rows = await db.query<{ key: string; class: ItemState['class']; state_since: Date; landed: Date | null; grade: Grade | null }>(
    "select i.key, i.class, i.state_since, i.grade, (select max(substring(l.target from '@([^@]+)$'))::timestamptz from item_links l where l.item_id = i.id and l.rel = 'proof' and l.target like 'commit:%') as landed from items i where i.id in (select id from items where parent_id = $1 union select unnest($2::text[]) union select item_id from item_links where rel = 'toward' and target = $1) order by i.key",
    [item.id, itemIds],
  );
  const items: { key: string; class: ItemState['class']; since: string; grade?: Grade | null }[] = rows.map((r) => (r.class === 'not-started' && r.landed ? { key: r.key, class: 'in-progress', since: iso(r.landed) } : { key: r.key, class: r.class, since: iso(r.state_since), grade: r.grade }));
  // A ticket a connector reads (VAN-3027): under way while it is open or unreadable, not started before its first read, done once a read since the link no longer reports it.
  for (const l of named.filter((x) => x.target.startsWith('ticket:'))) {
    const t = await ticketState(db, item.id, 'proof', l.target);
    items.push({ key: parseTicket(l.target)?.key ?? l.target, class: t.state === 'closed' ? 'done' : t.state === 'unread' ? 'not-started' : 'in-progress', since: t.at, grade: t.state === 'closed' ? 'attested' : null });
  }
  const boxes: { target: string; seen: boolean | 'unread'; at: string | null }[] = [];
  for (const l of named.filter((x) => x.target.includes('#'))) {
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
  const carried = (kind: 'branch' | 'deployed'): CarriedProof[] => named.flatMap((l) => parseCarrierTarget(kind, l.target) ?? []).map((c) => ({ ...c, at: iso(c.at) })).sort((a, b) => a.at.localeCompare(b.at));
  const branches = carried('branch');
  const deployments = carried('deployed');
  const verified = named.flatMap((l) => parseVerifiedTarget(l.target) ?? []).map((v) => ({ ...v, at: iso(v.at) })).sort((a, b) => a.at.localeCompare(b.at));
  const times = [...items.map((i) => i.since), ...boxes.flatMap((b) => (b.at ? [b.at] : [])), ...commits.map((c) => iso(c.at)), ...releases.map((r) => r.at), ...branches.map((b) => b.at), ...deployments.map((d) => d.at), ...verified.map((v) => v.at)].sort();
  return { items, boxes, commits, releases, branches, deployments, verified, at: times[times.length - 1] ?? null };
}

/**
 * The state the proof says an item is in, by class: done when every piece
 * of proof is done or seen, in progress when any is, not started when none
 * is. Parked parts do not count; a verified pipeline is a piece that is done
 * (VAN-3070). A commit puts an item under way and never
 * finishes it: with commits and nothing else, it is in progress, unless the
 * item waits only on proof, or is already done, and releases carry every one
 * of its commits (VAN-3057). No proof says nothing.
 */
export function provenClass(p: Proof, settled = false): ItemState['class'] | undefined {
  const items = [...p.items.filter((i) => i.class !== 'parked'), ...p.verified.map((v) => ({ key: v.pipeline, class: 'done' as const, since: v.at }))];
  const boxes = p.boxes.filter((b) => b.seen !== 'unread');
  if (!items.length && !boxes.length) {
    if (!p.commits.length) return undefined;
    const released = p.commits.every((c) => p.releases.some((r) => r.repository === c.repository && r.sha === c.sha));
    return settled && released ? 'done' : 'in-progress';
  }
  const done = items.every((i) => i.class === 'done') && boxes.every((b) => b.seen === true);
  if (done) return 'done';
  if (p.commits.length || items.some((i) => i.class !== 'not-started') || boxes.some((b) => b.seen === true)) return 'in-progress';
  return 'not-started';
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
        if (classOf(def, m.to) === want) return p.slice(1);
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

/** One pass of `rework` over these items; answers the ids of the ones it moved. */
async function reworkOnce(tx: Db, orgId: string, itemIds: readonly string[], told: Appended[], moved: string[]): Promise<string[]> {
  const changed: string[] = [];
  for (const id of new Set(itemIds)) {
    let s = await stateById(tx, id, true);
    if (!s) continue;
    const kind = await maybe<KindRow>(tx, 'select * from item_kinds where id = $1', [s.kindId]);
    if (!kind || !isWorked(kind.definition)) continue;
    const def = kind.definition;
    const proof = await readProof(tx, s);
    // The people a move names are read once, and only when it moves.
    let members: Awaited<ReturnType<typeof membersOf>> | undefined;
    const namer = async (): Promise<(x: ItemState) => ReturnType<typeof namedBy>> => {
      const m = (members ??= await membersOf(tx, orgId, def));
      return (x) => namedBy(def, x, m);
    };
    const before: ItemState = s;
    // Proof and a met Done when take turns: proof starts it, every line met finishes it, and proof may then ship it (VAN-3128).
    for (let round = 0; round < 3; round++) {
      const at: ItemState = s;
      const finish = await metFinish(tx, def, s, proof);
      if (finish) s = await hubMove(tx, orgId, def, s, finish.to, proof, told, await namer(), FINISHED);
      // Where proof checks built work, it passes the check too (VAN-3135).
      const pass = await proofPass(tx, orgId, def, s, proof);
      if (pass) s = await hubMove(tx, orgId, def, s, pass.to, proof, told, await namer(), PASSED);
      const steps = await stepsFor(tx, orgId, def, s, proof);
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
      for (const { to, at: when } of steps) {
        const was = s;
        const data = { type: 'moved', from: s.state, to, class: classOf(def, to)!, note: `worked out from its proof (${summary})`, ...(when ? { proven: when } : {}), ...(classOf(def, to) === 'done' ? { grade: proofGrade(proof) } : {}) } as const;
        s = await append(tx, { orgId, itemId: s.id, before: s, data, actor: HUB, key: undefined, answer: `${s.key} moved ${s.state} → ${to} by its proof`, named: await namer() });
        told.push({ before: was, after: s, data, actor: HUB });
      }
      if (s === at) break;
    }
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
const PASSED = { note: 'its proof passed the check: every line of its Done when is ticked with its evidence, its commits landed, and their pipeline is green', submits: false } as const;

/** The hub's own move for an item whose lines and proof say so: a finish, or a check passed. */
async function hubMove(tx: Db, orgId: string, def: KindDef, s: ItemState, to: string, proof: Proof, told: Appended[], named: (x: ItemState) => ReturnType<typeof namedBy>, why: typeof FINISHED | typeof PASSED): Promise<ItemState> {
  const done = classOf(def, to) === 'done';
  const data = { type: 'moved', from: s.state, to, class: classOf(def, to)!, note: why.note, ...(proof.at ? { proven: proof.at } : {}), ...(why.submits ? { submits: { userId: null, agentId: null } } : {}), ...(done ? { grade: 'attested' as const } : {}) } as const;
  const after = await append(tx, { orgId, itemId: s.id, before: s, data, actor: HUB, key: undefined, answer: `${s.key} moved ${s.state} → ${to}: ${why.note}`, named });
  told.push({ before: s, after, data, actor: HUB });
  return after;
}

/**
 * The finish the hub makes for an item in progress whose every Done when
 * line is met and whose every commit a release carries (VAN-3128); none for
 * an item with no Done when, or whose kind draws no finish from where it
 * stands.
 */
async function metFinish(tx: Db, def: KindDef, s: ItemState, proof: Proof): Promise<ReturnType<typeof finishMove>> {
  if (s.class !== 'in-progress' || !s.bodyId) return undefined;
  if (!proof.commits.every((c) => proof.releases.some((r) => r.repository === c.repository && r.sha === c.sha))) return undefined;
  const move = finishMove(def, s.state);
  if (!move) return undefined;
  const body = (await maybe<{ text: string }>(tx, 'select text from item_bodies where id = $1', [s.bodyId]))?.text ?? '';
  return allMet(criteriaOf(body, s.ticks)) ? move : undefined;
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

/** The repositories the catalog shows a deployment for, among an item's commits (VAN-3059). */
export async function evidenceContext(db: Db, orgId: string, commits: readonly CommitProof[]): Promise<EvidenceContext> {
  const repositories = [...new Set(commits.map((c) => c.repository))];
  if (!repositories.length) return { deployed: new Set() };
  const rows = await db.query<{ repository: string }>("select distinct repository from deployments where org_id = $1 and repository = any($2::text[]) and status = 'succeeded'", [orgId, repositories]);
  return { deployed: new Set(rows.map((r) => r.repository)) };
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
async function stepsFor(tx: Db, orgId: string, def: KindDef, s: ItemState, proof: Proof): Promise<Step[]> {
  const steps = await proofSteps(tx, orgId, def, s, proof);
  if (s.class !== 'done') return steps;
  const out = steps.findIndex((x) => classOf(def, x.to) !== 'done');
  return out < 0 ? steps : steps.slice(0, out);
}

async function proofSteps(tx: Db, orgId: string, def: KindDef, s: ItemState, proof: Proof): Promise<Step[]> {
  const byCommits = proof.commits.length > 0 && !proof.items.some((i) => i.class !== 'parked') && !proof.boxes.some((b) => b.seen !== 'unread') && !proof.verified.length;
  if (hasDeliveryPath(def) && byCommits) {
    const ctx = await evidenceContext(tx, orgId, proof.commits);
    if (classOf(def, s.state) === 'not-started') return provenPath(def, s.state, 'in-progress').map((to) => ({ to, at: proof.at ?? '' }));
    if (!stillCarried(def, s.state, proof.commits, proof, ctx)) return provenPath(def, s.state, 'in-progress').map((to) => ({ to, at: proof.at ?? '' }));
    return deliverySteps(def, s, proof.commits, proof, ctx);
  }
  const settled = waitsOnProof(def, s.state) || s.class === 'done';
  const want = provenClass(proof, settled);
  if (!want) return [];
  // Done by a person's move: proof only certifies it, moving it on to a done state; it never undoes their word.
  if (doneByPerson(def, s)) return want === 'done' ? provenPath(def, s.state, want, true).map((to) => ({ to, at: proof.at ?? '' })) : [];
  return provenPath(def, s.state, want).map((to) => ({ to, at: proof.at ?? '' }));
}

/** Whether an item is done because a person or an agent moved it there, not proof (VAN-3079): the move it came in by is not a proof move. */
export function doneByPerson(def: KindDef, s: Pick<ItemState, 'class' | 'state' | 'enteredFrom'>): boolean {
  if (s.class !== 'done') return false;
  return def.moves.some((m) => m.from === s.enteredFrom && m.to === s.state && !(m.who ?? []).includes('proof'));
}

/** The worked items a change to these items may move: their parents, the items that name them as proof, and the milestones they link toward. */
export async function dependents(tx: Db, itemIds: readonly string[]): Promise<string[]> {
  if (!itemIds.length) return [];
  const rows = await tx.query<{ id: string }>(
    "select parent_id as id from items where id = any($1::text[]) and parent_id is not null union select item_id as id from item_links where rel = 'proof' and target = any($1::text[]) union select target as id from item_links where rel = 'toward' and item_id = any($1::text[])",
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

/** Works out these items again in a transaction of their own, then tells the people each move names. */
async function reworkAlone(ctx: AppContext, orgId: string, ids: (tx: Db) => Promise<string[]>): Promise<string[]> {
  const told: Appended[] = [];
  const moved = await itemTransaction(ctx.db, async (tx) => {
    const which = await ids(tx);
    if (!which.length) return [];
    await lockItems(tx, which);
    return rework(tx, orgId, which, told);
  });
  await tellReworked(ctx, told);
  return moved;
}

/** After a connector run changed what a document's boxes saw: moves the worked items that name one of them as proof. */
export async function reworkDocument(ctx: AppContext, orgId: string, documentId: string): Promise<string[]> {
  return reworkAlone(ctx, orgId, (tx) => boxDependents(tx, documentId));
}

/** The nightly review's pass: every worked item in a workspace, worked out again from its proof. */
export async function reworkWorkspace(ctx: AppContext, orgId: string, workspaceId: string): Promise<string[]> {
  return reworkAlone(ctx, orgId, async (tx) => (await tx.query<{ id: string }>("select i.id from items i where i.workspace_id = $1 and i.class <> 'parked'", [workspaceId])).map((r) => r.id));
}

/** After a connector run: moves the worked items that name one of its tickets as proof. */
export async function reworkSource(ctx: AppContext, orgId: string, sourceId: string): Promise<string[]> {
  return reworkAlone(ctx, orgId, async (tx) => (await tx.query<{ item_id: string }>("select item_id from item_links where rel = 'proof' and target like $1", [`ticket:${sourceId}:%`])).map((r) => r.item_id));
}
