/**
 * A commit names its item (VAN-3026). The git connector reads each
 * commit's `Work:` trailers; when its batch lands, every commit that names
 * an item is linked to it as proof, once, by a `linked` event the hub
 * makes. A key no item has is answered as a warning for the connector's
 * run, never guessed. The items linked, and what names them as proof or
 * holds them as parts, are worked out again in the same transaction, and
 * the people each move names are told once it commits.
 */
import type { Changes } from '@vantage/connectors';
import { maybe } from '../db/db.ts';
import { membersOf, namedBy } from './gate.ts';
import type { KindRow } from './kinds.ts';
import { append, HUB, lockFeed, stateById } from './store.ts';
import type { ItemState } from './state.ts';
import type { AppContext } from '../context.ts';
import type { Appended } from './notify-items.ts';
import { commitPrefix, commitTarget, releaseTarget, type CommitProof } from './commit-target.ts';
import { dependents, rework, tellReworked } from './worked.ts';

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
  for (const c of changes) {
    for (const commit of c.commits) {
      for (const key of commit.work ?? []) {
        const list = wanted.get(key) ?? [];
        if (!list.some((x) => x.repository === c.repository && x.sha === commit.sha)) list.push({ repository: c.repository, sha: commit.sha, at: commit.at ?? observed, release: commit.release });
        wanted.set(key, list);
      }
    }
  }
  if (!wanted.size) return { linked: [], unknown: [], moved: [] };
  const found = new Map((await ctx.db.query<{ id: string; key: string }>('select id, key from items where org_id = $1 and key = any($2::text[])', [orgId, [...wanted.keys()]])).map((r) => [r.key, r.id]));
  const unknown = [...wanted].filter(([key]) => !found.has(key)).flatMap(([key, list]) => list.map((c) => `commit ${c.repository}@${c.sha.slice(0, 8)} names ${key}, which no item has`));
  const proofs = new Map([...found].map(([key, id]) => [id, wanted.get(key)!]));
  const out = await proveItems(ctx, orgId, proofs);
  return { ...out, unknown };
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
export async function proveItems(ctx: AppContext, orgId: string, proofs: ReadonlyMap<string, readonly CommitProof[]>, notes: readonly HubNote[] = []): Promise<{ linked: string[]; moved: string[] }> {
  const told: Appended[] = [];
  const out = await ctx.db.transaction(async (tx) => {
    await lockFeed(tx, orgId);
    const linked: string[] = [];
    const touched: string[] = [];
    const ids = [...new Set([...proofs.keys(), ...notes.map((n) => n.itemId)])];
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
          s = await append(tx, { orgId, itemId: s.id, before: s, data: { type: 'linked', rel: 'proof', target: commitTarget(c) }, actor: HUB, key: undefined, answer: line, named });
          linked.push(line);
          if (!touched.includes(id)) touched.push(id);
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
    return { linked, moved };
  });
  await tellReworked(ctx, told);
  return out;
}
