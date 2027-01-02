/**
 * A commit names its item (VAN-3026), in any common style (VAN-3059): the
 * git connector reads every key a commit, its branch, or its pull request
 * names, and the keys it says are done. When its batch lands, every commit
 * that names an item is linked to it as proof, once, by a `linked` event
 * the hub makes. Only a key whose code the organization has counts, by
 * any key the item ever held; one of a known code that no item has is answered as a warning for
 * the connector's run, never guessed. A commit that says an item is done
 * moves it, once, to the state its report done move leads to, unless the
 * item still waits on a run, a ruling, or, for an epic, other work, or on a person's step that blocks
 * a line: whoever goes on after that meets what is left. A commit
 * whose Meets line names a line of the item's Done when ticks it (VAN-3128).
 * A commit a beating run stands on claims an item nobody holds for that run
 * (VAN-5035). The items linked, and what names them as proof or
 * holds them as parts, are worked out again in the same transaction, and
 * the people each move names are told once it commits.
 */
import type { Changes } from '@vantage/connectors';
import { maybe } from '../db/db.ts';
import { codesOf, itemsByKey } from './keys.ts';
import { attests, membersOf, namedBy } from './gate.ts';
import { classOf, rootOf, type KindDef, type KindRow } from './kinds.ts';
import { hubStart } from './hub-start.ts';
import { append, HUB, stateById } from './store.ts';
import type { ItemState } from './state.ts';
import type { AppContext } from '../context.ts';
import type { Appended } from './notify-items.ts';
import { carrierTarget, commitPrefix, commitTarget, releaseTarget, verifiedTarget, type CommitProof } from './commit-target.ts';
import { dependents, rework, tellReworked, waitsToFinish } from './worked.ts';
import { hasDeliveryPath } from './delivery.ts';
import { showsProof } from './proof-shows.ts';
import { inService } from '../in-service.ts';
import { itemTransaction, lockItems } from './feed.ts';
import { criteriaOf, lineHow } from './criteria.ts';
import { claimHolds, runAtCommit } from './liveness.ts';
import { walkInFor } from './walk-in.ts';
import { CLAIM_MINUTES, NEXT_ROUND } from './state.ts';
import type { Db } from '../db/db.ts';

export interface CommitLinks {
  /** One line per link made: the item and the commit. */
  readonly linked: string[];
  /** One line per key no item has, for the run's warnings. */
  readonly unknown: string[];
  /** The worked items the new proof moved. */
  readonly moved: string[];
}

export async function linkCommits(ctx: AppContext, orgId: string, changes: readonly Changes[], observed: string): Promise<CommitLinks> {
  const wanted = new Map<string, CommitProof[]>();
  const closing = new Set<string>();
  for (const c of changes) {
    for (const commit of c.commits) {
      for (const key of commit.work ?? []) {
        const list = wanted.get(key) ?? [];
        const meets = (commit.meets ?? []).filter((m) => m.startsWith(`${key}#`)).map((m) => Number(m.slice(key.length + 1)));
        if (!list.some((x) => x.repository === c.repository && x.sha === commit.sha)) list.push({ repository: c.repository, sha: commit.sha, at: commit.at ?? observed, release: commit.release, branches: commit.branches, deployed: commit.deployed, tested: commit.tested, ...(meets.length ? { meets } : {}), ...(commit.handoff ? { handoff: commit.handoff } : {}) });
        wanted.set(key, list);
      }
      for (const key of commit.closes ?? []) closing.add(`${key}|${c.repository}@${commit.sha}`);
    }
  }
  if (!wanted.size) return { linked: [], unknown: [], moved: [] };
  // A key counts only when its code is one the organization has: SHA-256 and UTF-8 name nothing.
  const codes = await codesOf(ctx.db, orgId);
  for (const key of [...wanted.keys()]) if (!codes.has(key.slice(0, key.lastIndexOf('-')))) wanted.delete(key);
  if (!wanted.size) return { linked: [], unknown: [], moved: [] };
  // A commit names an item by any key it ever held (VAN-3144).
  const named = await itemsByKey(ctx.db, orgId, [...wanted.keys()]);
  const live = new Set((await ctx.db.query<{ id: string }>(`select id from items where id = any($1::text[]) and ${inService('items.workspace_id')}`, [[...named.values()]])).map((r) => r.id));
  const found = new Map([...named].filter(([, id]) => live.has(id)));
  const unknown = [...wanted].filter(([key]) => !found.has(key)).flatMap(([key, list]) => list.map((c) => `commit ${c.repository}@${c.sha.slice(0, 8)} names ${key}, which no item has`));
  const proofs = new Map([...found].map(([key, id]) => [id, wanted.get(key)!.map((c) => (closing.has(`${key}|${c.repository}@${c.sha}`) ? { ...c, closes: true } : c))]));
  const out = await proveItems(ctx, orgId, proofs);
  return { linked: out.linked, moved: out.moved, unknown: [...unknown, ...out.warnings] };
}

/** A line the hub notes on an item, by its id. */
export interface HubNote {
  readonly itemId: string;
  readonly text: string;
}

/**
 * Links each item to its commits as proof, once, and notes on items what
 * the hub has to say about a commit it would not link, in one transaction.
 * A commit read again is linked already: its target starts the same
 * whatever time it carries. What the new proof moves is worked out again
 * in the same transaction, and the people each move names are told.
 */
export async function proveItems(ctx: AppContext, orgId: string, proofs: ReadonlyMap<string, readonly CommitProof[]>, notes: readonly HubNote[] = []): Promise<{ linked: string[]; moved: string[]; warnings: string[] }> {
  const told: Appended[] = [];
  const out = await itemTransaction(ctx.db, async (tx) => {
    const linked: string[] = [];
    const warnings: string[] = [];
    const touched: string[] = [];
    const ids = [...new Set([...proofs.keys(), ...notes.map((n) => n.itemId)])];
    await lockItems(tx, ids);
    for (const id of ids) {
      let s = await stateById(tx, id, true);
      if (!s) continue;
      const kind = await maybe<KindRow>(tx, 'select * from item_kinds where id = $1', [s.kindId]);
      if (!kind) continue;
      const members = await membersOf(tx, orgId, kind.definition);
      const named = (x: ItemState): ReturnType<typeof namedBy> => namedBy(kind.definition, x, members);
      for (const c of proofs.get(id) ?? []) {
        const prefix = commitPrefix(c.repository, c.sha);
        if (!s.links.some((l) => l.rel === 'proof' && l.target.startsWith(prefix))) {
          const line = `${s.key} has commit ${c.repository}@${c.sha.slice(0, 8)} as proof`;
          s = await append(tx, { orgId, itemId: s.id, before: s, data: { type: 'linked', rel: 'proof', target: commitTarget(c), ...(c.closes ? { closes: true as const } : {}) }, actor: HUB, key: undefined, answer: line, named });
          linked.push(line);
          if (!touched.includes(id)) touched.push(id);
          // A commit from a beating run claims the item for that run when nobody holds it (VAN-5035), so its work happens under a claim.
          s = await claimForRun(tx, orgId, s, c, kind.definition, named);
          // Its Handoff line is the builder's word to whoever builds next: the item's next run, and the builder of each item that waits on it (VAN-3211).
          if (c.handoff) s = await append(tx, { orgId, itemId: s.id, before: s, data: { type: 'noted', text: c.handoff, to: NEXT_ROUND }, actor: HUB, key: undefined, answer: `${s.key}: commit ${c.repository}@${c.sha.slice(0, 8)} left a handoff`, named });
          // The Done when lines it says it meets are ticked with it as evidence, once, when it is first linked (VAN-3128); a closing commit meets every code line still open.
          // Where proof only shows, its word is shown and changes nothing (VAN-3170).
          const closes = !!c.closes && !showsProof(kind.definition) && !(await waitsToFinish(tx, s));
          let waits = false;
          if (c.meets?.length || closes) {
            const ticked = await tickLines(tx, s, { ...c, closes }, named, orgId);
            s = ticked.state;
            waits = ticked.waits;
            warnings.push(...ticked.warnings);
          }
          // A commit that says the item is done submits it, once, when it is first linked (VAN-3059).
          const done = closes && !waits ? kind.definition.moves.find((m) => m.from === s!.state && attests(kind.definition, m)) : undefined;
          if (done) {
            const before = s;
            const data = { type: 'moved', from: s.state, to: done.to, class: classOf(kind.definition, done.to)!, note: 'The change that finishes it is in.', proven: new Date(c.at).toISOString(), submits: { userId: null, agentId: null }, ...(classOf(kind.definition, done.to) === 'done' ? { grade: 'attested' as const } : {}) } as const;
            s = await append(tx, { orgId, itemId: s.id, before: s, data, actor: HUB, key: undefined, answer: `${s.key} moved ${s.state} → ${done.to} by a closing commit`, named });
            told.push({ before, after: s, data, actor: HUB });
          }
        }
        // For a kind that draws a delivery path, the branches, deployments, and passed tests that carry the commit are proof too (VAN-3059, VAN-3171), each linked once.
        const path = hasDeliveryPath(kind.definition);
        for (const [kindOf, list] of [['branch', path ? (c.branches ?? []) : []], ['deployed', path ? (c.deployed ?? []).map((d) => ({ name: d.environment, at: d.at })) : []], ['tested', path ? (c.tested ?? []).map((t) => ({ name: t.pipeline, at: t.at })) : []]] as const) {
          for (const b of list) {
            const target = carrierTarget(kindOf, { repository: c.repository, name: b.name, at: b.at, sha: c.sha });
            if (s.links.some((l) => l.rel === 'proof' && l.target === target)) continue;
            const line = `${s.key} has ${kindOf === 'branch' ? `branch ${b.name}` : kindOf === 'deployed' ? `a deployment to ${b.name}` : `the passed tests of ${b.name}`} as proof, carrying ${c.sha.slice(0, 8)}`;
            s = await append(tx, { orgId, itemId: s.id, before: s, data: { type: 'linked', rel: 'proof', target }, actor: HUB, key: undefined, answer: line, named });
            linked.push(line);
            if (!touched.includes(id)) touched.push(id);
          }
        }
        // The pipeline that passed release-damnit verify for a commit named as a pipeline is proof too (VAN-3070), linked once.
        if (c.verified) {
          const target = verifiedTarget({ repository: c.repository, pipeline: c.verified.pipeline, at: c.verified.at, sha: c.sha });
          if (!s.links.some((l) => l.rel === 'proof' && l.target === target)) {
            const line = `${s.key} has pipeline ${c.verified.pipeline} as proof, which passed release-damnit verify for ${c.sha.slice(0, 8)}`;
            s = await append(tx, { orgId, itemId: s.id, before: s, data: { type: 'linked', rel: 'proof', target }, actor: HUB, key: undefined, answer: line, named });
            linked.push(line);
            if (!touched.includes(id)) touched.push(id);
          }
        }
        // The release that carried the commit is proof too (VAN-3057), linked once, when it is known.
        if (!c.release) continue;
        const release = releaseTarget({ repository: c.repository, tag: c.release.tag, at: c.release.at, sha: c.sha });
        if (s.links.some((l) => l.rel === 'proof' && l.target === release)) continue;
        const line = `${s.key} has release ${c.repository}@${c.release.tag} as proof, carrying ${c.sha.slice(0, 8)}`;
        s = await append(tx, { orgId, itemId: s.id, before: s, data: { type: 'linked', rel: 'proof', target: release }, actor: HUB, key: undefined, answer: line, named });
        linked.push(line);
        if (!touched.includes(id)) touched.push(id);
      }
      for (const n of notes.filter((x) => x.itemId === id)) s = await append(tx, { orgId, itemId: s.id, before: s, data: { type: 'noted', text: n.text }, actor: HUB, key: undefined, answer: `noted on ${s.key}`, named });
    }
    const moved = touched.length ? await rework(tx, orgId, [...touched, ...(await dependents(tx, touched))], told) : [];
    return { linked, moved, warnings };
  });
  await tellReworked(ctx, told);
  return out;
}

/** Claims an open item nobody holds for the live run that said it made this commit (VAN-5035, VANW-1426); the state unchanged otherwise. */
async function claimForRun(tx: Db, orgId: string, s: ItemState, c: CommitProof, def: KindDef, named: (x: ItemState) => ReturnType<typeof namedBy>): Promise<ItemState> {
  if (s.class === 'done' || s.class === 'parked' || s.holders.length) return s;
  if (s.claim && (await claimHolds(tx, orgId, s.claim))) return s;
  const r = await runAtCommit(tx, orgId, c.sha);
  if (!r) return s;
  const until = new Date(Date.now() + CLAIM_MINUTES * 60_000).toISOString();
  const claimed = await append(tx, { orgId, itemId: s.id, before: s, data: { type: 'claimed', userId: r.userId, until, agentId: r.agentId, run: r.run }, actor: HUB, key: undefined, answer: `${s.key} is claimed for the run that made commit ${c.repository}@${c.sha.slice(0, 8)}`, named });
  // A builder at work is counted by its item's go (VAN-3172 point 3), so a claim a commit makes gives one as a session's own does.
  let at = (await walkInFor(tx, orgId, claimed, r, rootOf(def))) ?? claimed;
  for (const data of await hubStart(tx, def, at)) at = await append(tx, { orgId, itemId: s.id, before: at, data, actor: HUB, key: undefined, answer: `${s.key} is under way: commit ${c.repository}@${c.sha.slice(0, 8)} builds it`, named });
  return at;
}

/**
 * Ticks the Done when lines a commit says it meets, with the commit as
 * evidence (VAN-3128). A commit that says the item is done meets every
 * code line still open, named or not, so nobody ticks a list by hand, but
 * a line a person's open step blocks: the step is what makes it true. A
 * line it names and cannot meet is a warning for the run: a place the
 * list does not have, or a line marked to be met by a check or a picture.
 */
async function tickLines(tx: Db, s: ItemState, c: CommitProof, named: (x: ItemState) => ReturnType<typeof namedBy>, orgId: string): Promise<{ state: ItemState; warnings: string[]; waits: boolean }> {
  const body = s.bodyId ? ((await maybe<{ text: string }>(tx, 'select text from item_bodies where id = $1', [s.bodyId]))?.text ?? '') : '';
  const list = criteriaOf(body, s.ticks);
  const short = `${c.repository}@${c.sha.slice(0, 8)}`;
  const warnings: string[] = [];
  let state = s;
  const says = new Set(c.meets ?? []);
  const blocked = new Set(s.questions.flatMap((q) => (q.step && q.blocks ? [q.blocks] : [])));
  let waits = false;
  for (const n of new Set([...says, ...(c.closes ? list.map((l) => l.n) : [])])) {
    const line = list[n - 1];
    if (!line) {
      warnings.push(`commit ${short} says it meets ${s.key}#${n}, and ${s.key} has ${list.length} line${list.length === 1 ? '' : 's'} in its Done when`);
      continue;
    }
    const how = lineHow(line.text).how;
    if (how !== 'code') {
      if (says.has(n)) warnings.push(`commit ${short} says it meets ${s.key}#${n}, a ${how} line: ${how === 'live' ? 'a check against a running system meets it' : how === 'parts' ? 'the hub meets it once every part is done' : 'a picture of it attached to the item meets it'}`);
      continue;
    }
    if (line.tick && 'commit' in line.tick.evidence) continue;
    if (blocked.has(n) && !says.has(n)) {
      waits ||= !line.tick;
      continue;
    }
    state = await append(tx, { orgId, itemId: s.id, before: state, data: { type: 'ticked', text: line.text, evidence: { commit: short } }, actor: HUB, key: undefined, answer: `${s.key} criterion ${n} met by commit ${short}`, named });
  }
  return { state, warnings, waits };
}
