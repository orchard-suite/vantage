import { describe, expect, test } from 'bun:test';
import { mergeObserved, type Batch, type ObservedModel } from '@vantage/connectors';
import { bare } from '../testing.ts';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { observedModel, sourceById, updateObservedModel, type SourceRow } from './repo.ts';

const batch = (observed: string, ids: readonly string[], facts: Record<string, string> = {}, partial = false): Batch => ({
  source: 'fleet',
  observed,
  partial,
  entities: ids.map((id) => ({ id, type: 'pod', name: id, facts: { image: facts[id] ?? 'a:1' } })),
  relations: ids.length > 1 ? [{ from: ids[0]!, to: ids[1]!, label: 'calls' }] : [],
});

async function source(): Promise<{ ctx: AppContext; s: SourceRow }> {
  const { ctx } = await bare();
  await ctx.db.query("insert into workspaces (id, org_id, kind, name, slug) values ('w1', 'default', 'team', 'W', 'w')");
  await ctx.db.query("insert into sources (id, org_id, workspace_id, name, slug, connector, config, client_id, enabled) values ('s1', 'default', 'w1', 'Fleet', 'fleet', 'push', '{}', 'client-1', true)");
  return { ctx, s: (await sourceById(ctx.db, 's1'))! };
}

async function fold(ctx: AppContext, s: SourceRow, b: Batch) {
  const out = await updateObservedModel(ctx.db, s, b, (previous) => mergeObserved(previous, b));
  if (out.stale !== undefined) throw new Error(out.stale);
  return out;
}

/** Reads around the cache, the way another process would. */
const reread = async (ctx: AppContext): Promise<ObservedModel> => (await observedModel(ctx.db, 's1', { cache: Object.create(ctx.db) as Db })).model;

describe('observed items as rows', () => {
  test('a run writes only what changed, and every reader, cached or not, reads back the merged model with every time right', async () => {
    const { ctx, s } = await source();
    const t1 = '2026-11-01T10:00:00.000Z', t2 = '2026-11-01T10:10:00.000Z', t3 = '2026-11-01T10:20:00.000Z', t4 = '2026-11-01T10:25:00.000Z';
    expect((await fold(ctx, s, batch(t1, ['a', 'b', 'c']))).written).toBe(4);
    // The process that ran it reads from its cache what another process reads from the rows.
    expect(JSON.stringify((await observedModel(ctx.db, 's1')).model)).toBe(JSON.stringify(await reread(ctx)));
    const same = await fold(ctx, s, batch(t2, ['a', 'b', 'c']));
    expect(same.written).toBe(0);
    expect(await reread(ctx)).toEqual(same.model);
    expect((await reread(ctx)).entities['fleet:a']!.observed).toBe(t2);

    const changed = await fold(ctx, s, batch(t3, ['a', 'b'], { b: 'a:2' }));
    expect(changed.written).toBe(2);
    const back = await reread(ctx);
    expect(back).toEqual(changed.model);
    expect(back.entities['fleet:c']!.missingSince).toBe(t3);
    expect(back.entities['fleet:c']!.observed).toBe(t2);

    const slice = await fold(ctx, s, batch(t4, ['a'], {}, true));
    expect(slice.written).toBe(1);
    expect(await reread(ctx)).toEqual(slice.model);
    expect((await reread(ctx)).entities['fleet:b']!.observed).toBe(t3);
  });

  test('a full batch observed before the last full read is stale and marks nothing missing', async () => {
    const { ctx, s } = await source();
    await fold(ctx, s, batch('2026-11-01T10:10:00.000Z', ['a', 'b']));
    const late = await updateObservedModel(ctx.db, s, batch('2026-11-01T10:00:00.000Z', ['a']), (previous) => mergeObserved(previous, batch('2026-11-01T10:00:00.000Z', ['a'])));
    expect(late.stale).toContain('before the last full read');
    expect((await reread(ctx)).entities['fleet:b']!.missingSince).toBeUndefined();
  });

  test('two runs of one source at once both land; neither merges against a stale model', async () => {
    const { ctx, s } = await source();
    await Promise.all([fold(ctx, s, batch('2026-11-01T10:00:00.000Z', ['a'], {}, true)), fold(ctx, s, batch('2026-11-01T10:00:01.000Z', ['b'], {}, true))]);
    expect(Object.keys((await reread(ctx)).entities).sort()).toEqual(['fleet:a', 'fleet:b']);
  });
});
