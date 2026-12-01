/**
 * An index held in memory, for tests: it keeps the schemas it was given,
 * every change in the order it came, and what it holds now. It can be told
 * to refuse the next calls, to prove a caller retries.
 */
import { z } from 'zod';
import { changeId, type IndexChange, type IndexedItem, type IndexSchema, type IndexTarget } from '../index-target.ts';

export interface FixtureIndex extends IndexTarget<Record<string, never>> {
  readonly schemas: IndexSchema[];
  /** Every change applied, first to last. */
  readonly log: IndexChange[];
  /** What the index holds now, by id. */
  readonly items: Map<string, IndexedItem>;
  /** Refuses the next `n` calls to apply, whole. */
  fail(n: number): void;
}

export function fixtureIndexTarget(id = 'fixture'): FixtureIndex {
  let failing = 0;
  const target: FixtureIndex = {
    id,
    description: 'An index in memory, for tests',
    configSchema: z.object({}).strict() as z.ZodType<Record<string, never>>,
    schemas: [],
    log: [],
    items: new Map(),
    fail(n) {
      failing = n;
    },
    async register(_ctx, schemas) {
      target.schemas.splice(0, target.schemas.length, ...schemas);
    },
    async apply(_ctx, changes) {
      if (failing > 0) {
        failing--;
        throw new Error('the fixture index refused this call');
      }
      if (!target.schemas.length) throw new Error('no schema is registered');
      for (const c of changes) {
        target.log.push(c);
        if (c.op === 'put') target.items.set(c.item.id, c.item);
        else target.items.delete(c.id);
      }
      return { done: changes.map(changeId), failed: [] };
    },
  };
  return target;
}
