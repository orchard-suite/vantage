import { describe, expect, test } from 'bun:test';
import { kindNamed } from '../tracking/kinds.ts';
import { copyRead } from './mirror-once.ts';
import { f, MAPPING, seeded, ticket, type Mirrored } from './mirror-kit.ts';

/** The shop mapping, with Jira's fields of several values and its time fields placed. */
const MAPPED = `${MAPPING}  Labels: { label: tags }
  Components: { label: components }
  Original Estimate: { label: estimate, unit: hours }
  Remaining Estimate: { label: remaining, unit: hours }
  Time Spent: { label: spent, unit: hours }
  Due Date: { label: due }
`;

const FIELDS = {
  'Issue Type': f('Task'),
  Status: f('To Do'),
  Priority: f('High'),
  Labels: { type: 'choice' as const, values: ['checkout', 'mobile'] },
  Components: { type: 'choice' as const, values: ['Payments', 'Web'] },
  'Original Estimate': { type: 'period' as const, minutes: 480 },
  'Remaining Estimate': { type: 'period' as const, minutes: 120 },
  'Time Spent': { type: 'period' as const, minutes: 360 },
  'Due Date': { type: 'date' as const, date: '2026-03-01' },
};

const put = (s: Mirrored, mapping: string) => s.t.json(`/api/v1/workspaces/${s.mirror}/mirror`, { method: 'PUT', headers: s.ada.headers, body: JSON.stringify({ connector: 'jira', kind: 'shop', mapping }) });
const labelsOf = async (s: Mirrored, key: string) => (await s.t.ctx.db.query<{ labels: Record<string, unknown> }>('select labels from items where key = $1', [key]))[0]!.labels;
const keys = async (s: Mirrored, q: string): Promise<string[]> => ((await s.t.json(`/api/v1/items?query=${encodeURIComponent(q)}`, { headers: s.ada.headers })).body['rows'] as { key: string }[]).map((r) => r.key).sort();

describe("a mirror carries Jira's lists and times (VAN-3076)", () => {
  test('putting the mapping declares the labels its locked kind lacks, typed by the field, and leaves the ones it has', async () => {
    const s = await seeded();
    const r = await put(s, MAPPED);
    expect(r.status).toBe(200);
    // The kind's base already has due, a date: it stays as it is. The components wait for the first one the tracker brings.
    expect(r.body['declared']).toEqual(['shop-jira/shop: tags (text), estimate (number), remaining (number), spent (number)']);
    const kind = (await kindNamed(s.t.ctx.db, (await s.t.ctx.db.query<{ org_id: string }>('select org_id from workspaces where id = $1', [s.workspaceId]))[0]!.org_id, 'shop-jira/shop'))!;
    const types = Object.fromEntries(kind.definition.labels.map((l) => [l.name, l.type]));
    expect(types).toMatchObject({ priority: 'choice', tags: 'text', estimate: 'number', remaining: 'number', spent: 'number', due: 'date' });
    // Put again, it declares nothing more.
    expect((await put(s, MAPPED)).body['declared']).toBeUndefined();
  });

  test("a ticket's labels and components arrive joined in Jira's order, its times in hours, and a label filter finds any one value", async () => {
    const s = await seeded();
    expect((await put(s, MAPPED)).status).toBe(200);
    const r = await s.push([ticket('SHOP-1', { fields: FIELDS }), ticket('SHOP-2', { fields: { ...FIELDS, Components: f('Web') } })]);
    expect(r).toMatchObject({ created: 2, warnings: [] });
    expect(Object.keys(r.unmapped)).toEqual([]);
    expect(await labelsOf(s, 'SHOP-1')).toEqual({ priority: 'high', type: 'Task', tags: 'checkout, mobile', components: 'Payments, Web', estimate: 8, remaining: 2, spent: 6, due: '2026-03-01' });
    expect(await keys(s, 'label: components=Web')).toEqual(['SHOP-1', 'SHOP-2']);
    expect(await keys(s, 'label: components=Payments')).toEqual(['SHOP-1']);
    expect(await keys(s, 'label: tags=mobile')).toEqual(['SHOP-1', 'SHOP-2']);
    expect(await keys(s, '-label: components=Payments kind: shop-jira/shop')).toEqual(['SHOP-2']);
  });

  test('a mapped Issue Type lands on items after a re-read, though the same field picks the kind and the state field is a label too', async () => {
    const s = await seeded();
    await s.push([ticket('SHOP-1', { fields: FIELDS })]);
    // The field that picks the kind, and the one that says where a ticket stands, are labels as well when the mapping says so.
    expect((await put(s, `${MAPPING}  Issue Type: { label: issue_type }\n  Status: { label: jira_status }\n`)).body['readAll']).toBe(true);
    await s.push([ticket('SHOP-1', { fields: FIELDS }), ticket('SHOP-2', { fields: { ...FIELDS, 'Issue Type': f('Bug') } })]);
    expect(await labelsOf(s, 'SHOP-1')).toMatchObject({ issue_type: 'Task', jira_status: 'To Do' });
    expect(await keys(s, 'label: issue_type=Bug')).toEqual(['SHOP-2']);
  });

  test("an item says its ticket's type in the tracker's words, and a list finds it by the type however it is written", async () => {
    const s = await seeded();
    const typed = (key: string, type: string) => ticket(key, { fields: { ...ticket(key).fields, 'Issue Type': f(type) } });
    expect(await s.push([typed('SHOP-1', 'Epic'), typed('SHOP-2', 'New Feature')])).toMatchObject({ created: 2, warnings: [] });
    // A type a later ticket is the first to have joins the ones there.
    expect(await s.push([typed('SHOP-3', 'Story'), typed('SHOP-4', 'Epic')])).toMatchObject({ created: 2, warnings: [] });
    expect([(await labelsOf(s, 'SHOP-2'))['type'], (await labelsOf(s, 'SHOP-3'))['type']]).toEqual(['New Feature', 'Story']);
    expect(await keys(s, 'type: epic kind: shop-jira/shop')).toEqual(['SHOP-1', 'SHOP-4']);
    expect(await keys(s, 'type: "New Feature,Story" kind: shop-jira/shop')).toEqual(['SHOP-2', 'SHOP-3']);
    const kind = (await s.t.ctx.db.query<{ definition: { labels: { name: string; choices?: string[] }[] } }>("select definition from item_kinds where address = 'shop-jira/shop'"))[0]!;
    expect(kind.definition.labels.find((l) => l.name === 'type')?.choices).toEqual(['Epic', 'New Feature', 'Story']);
  });

  test('a new mapping on a live mirror owes a full read, which gives the items already mirrored their new labels', async () => {
    const s = await seeded();
    expect((await s.push([ticket('SHOP-1', { fields: FIELDS })])).unmapped['fields with no mapping']).toMatchObject({ Labels: 1, 'Original Estimate': 1 });
    expect(await labelsOf(s, 'SHOP-1')).toEqual({ priority: 'high', type: 'Task', component: 'Payments, Web' });
    const again = await put(s, MAPPED);
    expect(again.body['readAll']).toBe(true);
    const r = await s.push([ticket('SHOP-1', { fields: FIELDS })]);
    expect(r).toMatchObject({ created: 0, changed: 1 });
    expect(await labelsOf(s, 'SHOP-1')).toMatchObject({ tags: 'checkout, mobile', components: 'Payments, Web', estimate: 8 });
    // The run that read every ticket pays the full read; the same mapping put again owes none.
    await copyRead(s.t.ctx, (await s.t.ctx.db.query<{ org_id: string }>('select org_id from workspaces where id = $1', [s.workspaceId]))[0]!.org_id, 'jm1', new Date(), { observed: new Date().toISOString(), full: true });
    expect((await put(s, MAPPED)).body['readAll']).toBeUndefined();
  });
});
