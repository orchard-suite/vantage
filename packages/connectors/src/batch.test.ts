import { expect, test } from 'bun:test';
import { BatchSchema, DEPLOYMENTS_MAX, entityKey, mergeBatches, relationKey, splitBatch, type Batch } from './batch.ts';

const spec = {
  source: 'orrery',
  observed: '2026-10-28T10:00:00Z',
  entities: [
    { id: 'k8s-deployment:relay', type: 'workload', name: 'Relay', parent: 'k8s-namespace:relay', facts: { image: 'ghcr.example.test/relay:1.4.2', replicas: 1 }, url: 'https://hub.example.test/e/k8s-deployment:relay', tags: ['workload'] },
  ],
  relations: [{ from: 'k8s-deployment:relay', to: 'k8s-service:relay', label: 'serves through', kind: 'sync' }],
};

test('the push contract takes its shape and refuses unknown fields, bad timestamps, and unknown kinds', () => {
  // accepts the push shape from the spec
  {
    const b = BatchSchema.parse(spec);
    expect(b.entities[0]?.facts).toEqual({ image: 'ghcr.example.test/relay:1.4.2', replicas: 1 });
    expect(b.relations[0]?.kind).toBe('sync');
  }
  // rejects unknown fields, bad timestamps, and unknown kinds
  {
    expect(BatchSchema.safeParse({ ...spec, extra: 1 }).success).toBe(false);
    expect(BatchSchema.safeParse({ ...spec, observed: 'yesterday' }).success).toBe(false);
    expect(BatchSchema.safeParse({ ...spec, relations: [{ from: 'a', to: 'b', kind: 'teleport' }] }).success).toBe(false);
    expect(BatchSchema.safeParse({ ...spec, entities: [{ id: 'a', type: 't', name: 'n', facts: { nested: { deep: [1, 'x', null] } } }] }).success).toBe(true);
  }
});

test('merging and splitting batches loses nothing: keys, a mirror’s full read, every warning once, history slices then the full read', () => {
  // keys and mergeBatches
  {
    expect(entityKey('orrery', 'a:b')).toBe('orrery:a:b');
    expect(relationKey('s', { from: 'a', to: 'b', label: 'x' })).toBe('s:a>b#x#');
    const merged = mergeBatches(
      [
        { source: 's', observed: '2026-10-28T10:00:00Z', partial: true, entities: [{ id: 'a', type: 't', name: 'A' }], relations: [{ from: 'a', to: 'b' }] },
        { source: 's', observed: '2026-10-28T10:00:01Z', partial: true, entities: [{ id: 'a', type: 't', name: 'A2' }, { id: 'b', type: 't', name: 'B' }], relations: [{ from: 'a', to: 'b' }] },
      ],
      '2026-10-28T10:00:02Z',
    );
    expect(merged.partial).toBeUndefined();
    expect(merged.entities.map((e) => e.name)).toEqual(['A2', 'B']);
    expect(merged.relations).toHaveLength(1);
    expect(() => mergeBatches([{ ...merged, source: 'x' }, merged], '2026-10-28T10:00:02Z')).toThrow('sources differ');
  }
  // mergeBatches keeps a tracker mirror's word that it read every ticket and owes no file (VAN-3078)
  {
    const run = (b: Partial<Batch>): Batch => mergeBatches([{ source: 's', observed: '2026-10-28T10:00:00Z', partial: true, entities: [], relations: [], ...b }], '2026-10-28T10:00:02Z');
    expect(run({ complete: true, full: true })).toMatchObject({ complete: true, full: true });
    expect(run({})).not.toHaveProperty('complete');
    expect(run({})).not.toHaveProperty('full');
    expect(run({})).not.toHaveProperty('warnings');
  }
  // mergeBatches keeps every slice's warnings once, and a split keeps them on the last push
  {
    const b = (warnings: string[]): Batch => ({ source: 's', observed: '2026-10-28T10:00:00Z', partial: true, entities: [], relations: [], warnings });
    expect(mergeBatches([b(['a field is missing']), b(['a field is missing', 'another'])], '2026-10-28T10:00:02Z').warnings).toEqual(['a field is missing', 'another']);
    const t = (key: string) => ({ key, url: key, title: key, body: 'x'.repeat(400), created: '2026-01-01T00:00:00.000Z', fields: {}, links: [], comments: [], attachments: [] });
    const pushes = splitBatch({ ...b(['a field is missing']), tickets: Array.from({ length: 20 }, (_, i) => t(`T-${i}`)) }, 2_000);
    expect(pushes.length).toBeGreaterThan(1);
    expect(pushes.at(-1)!.warnings).toEqual(['a field is missing']);
    expect(BatchSchema.safeParse(pushes.at(-1)).success).toBe(true);
  }
  // splitBatch sends a batch that fits whole, and one that does not as history slices then the full read
  {
    const history = (r: number) => ({ repository: `git.example.com/acme/r${r}`, branch: 'main', head: 'aaa1111', commits: [{ sha: 'aaa1111', files: [{ path: 'a.ts', patch: 'x'.repeat(300) }] }] });
    const batch: Batch = { source: 's', observed: '2026-10-28T10:00:00Z', entities: [{ id: 'a', type: 't', name: 'A' }], relations: [], changes: Array.from({ length: 10 }, (_, r) => history(r)) };
    expect(splitBatch(batch, 1_000_000)).toEqual([batch]);
    const pushes = splitBatch(batch, 1_200);
    expect(pushes.length).toBeGreaterThan(2);
    for (const p of pushes) expect(Buffer.byteLength(JSON.stringify(p))).toBeLessThanOrEqual(1_200);
    const last = pushes.at(-1)!;
    expect(last).toEqual({ source: 's', observed: '2026-10-28T10:00:00Z', entities: batch.entities, relations: [] });
    expect(pushes.slice(0, -1).every((p) => p.partial === true && p.entities.length === 0)).toBe(true);
    expect(pushes.flatMap((p) => p.changes ?? []).map((c) => c.repository)).toEqual(batch.changes!.map((c) => c.repository));
  }
  // a run that read more deployments than one push takes sends them in slices, each a push the hub accepts, then the full read
  {
    const d = (i: number) => ({ id: `sw_deployment:${i}`, repository: 'git.example.com/acme/shop', environment: 'production', sha: 'a'.repeat(40), at: '2026-10-28T10:00:00.000Z', status: 'succeeded' as const });
    const batch: Batch = { source: 's', observed: '2026-10-28T10:00:00Z', entities: [{ id: 'a', type: 't', name: 'A' }], relations: [], deployments: Array.from({ length: DEPLOYMENTS_MAX + 5 }, (_, i) => d(i)) };
    expect(BatchSchema.safeParse(batch).success).toBe(false);
    const pushes = splitBatch(batch);
    expect(pushes.map((p) => p.deployments?.length ?? 0)).toEqual([DEPLOYMENTS_MAX, 5, 0]);
    expect(pushes.every((p) => BatchSchema.safeParse(p).success)).toBe(true);
    expect(pushes.slice(0, -1).every((p) => p.partial === true && p.entities.length === 0)).toBe(true);
    expect(pushes.at(-1)).toEqual({ source: 's', observed: '2026-10-28T10:00:00Z', entities: batch.entities, relations: [] });
    const few: Batch = { ...batch, deployments: batch.deployments!.slice(0, 3) };
    expect(splitBatch(few)).toEqual([few]);
  }
});

