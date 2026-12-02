/**
 * An index held in memory, for tests: it keeps the schemas it was given,
 * every change in the order it came, what it holds now, and each members
 * group. It can be told to refuse the next calls, to prove a caller
 * retries.
 */
import { z } from 'zod';
import { changeId, type IndexChange, type IndexCollection, type IndexedItem, type IndexSchema, type IndexTarget, type MembersChange } from '../index-target.ts';

export interface FixtureIndex extends IndexTarget<Record<string, never>> {
  readonly schemas: IndexSchema[];
  /** Every change applied, first to last. */
  readonly log: IndexChange[];
  /** Every members change applied, first to last. */
  readonly memberLog: MembersChange[];
  /** What the index holds now, by id. */
  readonly items: Map<string, IndexedItem>;
  /** Each members group, by workspace id, as the object ids in it. */
  readonly groups: Map<string, Set<string>>;
  /** Who the identity provider knows, as email to object id; a list of two is an email it holds twice. */
  readonly directory: Map<string, string[]>;
  /** Ids a check gives no answer for. */
  readonly silent: Set<string>;
  /** Refuses the next `n` calls to apply, whole. */
  fail(n: number): void;
  /** Refuses the next `n` calls to syncMembers, whole. */
  failMembers(n: number): void;
}

export function fixtureIndexTarget(id = 'fixture'): FixtureIndex {
  const failing = { apply: 0, members: 0 };
  const refuse = (call: keyof typeof failing): void => {
    if (failing[call] > 0) {
      failing[call]--;
      throw new Error('the fixture index refused this call');
    }
  };
  const target: FixtureIndex = {
    id,
    description: 'An index in memory, for tests',
    configSchema: z.object({}).strict() as z.ZodType<Record<string, never>>,
    schemas: [],
    log: [],
    memberLog: [],
    items: new Map(),
    groups: new Map(),
    directory: new Map(),
    silent: new Set(),
    fail(n) {
      failing.apply = n;
    },
    failMembers(n) {
      failing.members = n;
    },
    async register(_ctx, schemas) {
      target.schemas.splice(0, target.schemas.length, ...schemas);
    },
    async apply(_ctx, changes) {
      refuse('apply');
      if (!target.schemas.length) throw new Error('no schema is registered');
      for (const c of changes) {
        target.log.push(c);
        if (c.op === 'put') target.items.set(c.item.id, c.item);
        else target.items.delete(c.id);
      }
      return { done: changes.map(changeId), failed: [] };
    },
    async syncMembers(_ctx, changes) {
      refuse('members');
      for (const c of changes) {
        target.memberLog.push(c);
        const g = target.groups.get(c.workspaceId) ?? new Set<string>();
        for (const o of c.add) g.add(o);
        for (const o of c.remove) g.delete(o);
        target.groups.set(c.workspaceId, g);
      }
      return { done: changes.map((c) => c.workspaceId), failed: [] };
    },
    async held(_ctx, collection: IndexCollection, ids) {
      const asked = ids.filter((i) => !target.silent.has(i));
      return { held: new Set(asked.filter((i) => target.items.get(i)?.collection === collection)), unknown: new Map(ids.filter((i) => target.silent.has(i)).map((i) => [i, 'the fixture index gave no answer'])) };
    },
    async objectIds(_ctx, emails) {
      return new Map(emails.flatMap((e) => (target.directory.get(e.toLowerCase())?.length === 1 ? [[e, target.directory.get(e.toLowerCase())![0]!] as const] : [])));
    },
  };
  return target;
}
