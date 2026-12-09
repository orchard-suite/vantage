import { describe, expect, test } from 'bun:test';
import type { Ticket } from '@vantage/connectors';
import { kindNamed } from '../tracking/kinds.ts';
import { CUT_MARK } from '../tracking/labels.ts';
import { LABEL_TEXT_MAX } from '../tracking/state.ts';
import { ingestBatch } from './ingest.ts';
import { sourceById } from './repo.ts';
import { f, MAPPING, seeded, ticket, type Mirrored } from './mirror-kit.ts';

/** The shop mapping with prose fields placed as body sections, a free text label, and a choice. */
const SECTIONS = `${MAPPING}  Acceptance Criteria: { section: Acceptance Criteria }
  customfield_10300: { section: Root Cause }
  Summary Note: { label: note }
  Client Tier: { label: tier, values: { Gold: gold, Silver: silver, Platinum: platinum } }
`;

const put = (s: Mirrored, mapping: string) => s.t.json(`/api/v1/workspaces/${s.mirror}/mirror`, { method: 'PUT', headers: s.ada.headers, body: JSON.stringify({ connector: 'jira', kind: 'shop', mapping }) });
const item = async (s: Mirrored, key: string) => (await s.t.ctx.db.query<{ id: string; labels: Record<string, unknown>; body: string }>('select i.id, i.labels, b.text as body from items i left join item_bodies b on b.id = i.body_id where i.key = $1', [key]))[0]!;
const bodies = async (s: Mirrored, id: string) => Number((await s.t.ctx.db.query<{ n: number }>('select count(*)::int as n from item_bodies where item_id = $1', [id]))[0]!.n);
const ingest = async (s: Mirrored, tickets: Ticket[]) => ingestBatch(s.t.ctx, { source: (await sourceById(s.t.ctx.db, 'jm1'))!, batch: { source: 'jira', observed: new Date().toISOString(), partial: true, entities: [], relations: [], tickets }, trigger: 'push', startedAt: new Date(), jobId: null, who: 'connector-client:jm-client' });

describe('a mirror places prose in the body and never fails for a value that does not fit', () => {
  test('each section field fills the body under its heading, after the description, in mapping order; a change updates the one body', async () => {
    const s = await seeded();
    const r = await put(s, SECTIONS);
    expect(r.status).toBe(200);
    expect(r.body['readAll']).toBe(true);
    const fields = { ...ticket('SHOP-1').fields, customfield_10300: { type: 'text' as const, value: 'A **stale** cache.' }, 'Acceptance Criteria': { type: 'text' as const, value: '- it saves' } };
    expect(await s.push([ticket('SHOP-1', { fields }), ticket('SHOP-2')])).toMatchObject({ created: 2, warnings: [] });
    const one = await item(s, 'SHOP-1');
    expect(one.body).toStartWith('What to do.\n\n## Acceptance Criteria\n\n- it saves\n\n## Root Cause\n\nA **stale** cache.\n\n---\nCame from [SHOP-1]');
    expect((await item(s, 'SHOP-2')).body).toStartWith('What to do.\n\n---\nCame from');
    expect(await s.push([ticket('SHOP-1', { fields: { ...fields, 'Acceptance Criteria': { type: 'text', value: '- it saves\n- it says so' } } })])).toMatchObject({ changed: 1, created: 0 });
    const again = await item(s, 'SHOP-1');
    expect(again.id).toBe(one.id);
    expect(again.body).toContain('## Acceptance Criteria\n\n- it saves\n- it says so\n\n## Root Cause');
    expect(again.body.match(/## Acceptance Criteria/g)!.length).toBe(1);
    expect(await bodies(s, one.id)).toBe(2);
    expect(await s.push([ticket('SHOP-1', { fields: { ...fields, 'Acceptance Criteria': { type: 'text', value: '- it saves\n- it says so' } } })])).toMatchObject({ changed: 0, unchanged: 1 });
  });

  test('an item already mirrored gains its sections when the mapping is put again', async () => {
    const s = await seeded();
    const fields = { ...ticket('SHOP-1').fields, 'Acceptance Criteria': { type: 'text' as const, value: '- it saves' } };
    expect(await s.push([ticket('SHOP-1', { fields })])).toMatchObject({ created: 1 });
    expect((await item(s, 'SHOP-1')).body).not.toContain('## Acceptance Criteria');
    expect((await put(s, SECTIONS)).body['readAll']).toBe(true);
    expect(await s.push([ticket('SHOP-1', { fields })])).toMatchObject({ changed: 1, created: 0 });
    expect((await item(s, 'SHOP-1')).body).toContain('## Acceptance Criteria\n\n- it saves');
  });

  test('a text over the limit is cut with a mark and a value outside the choices is left out; the item lands and the run warns', async () => {
    const s = await seeded();
    expect((await put(s, SECTIONS)).status).toBe(200);
    const fields = { ...ticket('SHOP-1').fields, 'Summary Note': { type: 'text' as const, value: 'n'.repeat(LABEL_TEXT_MAX * 3) }, 'Client Tier': f('Bronze') };
    const r = await ingest(s, [ticket('SHOP-1', { fields }), ticket('SHOP-2', { fields: { ...fields, 'Client Tier': f('Gold') } })]);
    const one = await item(s, 'SHOP-1');
    expect(String(one.labels['note']).length).toBeLessThanOrEqual(LABEL_TEXT_MAX);
    expect(String(one.labels['note'])).toEndWith(CUT_MARK);
    expect(one.labels).not.toHaveProperty('tier');
    expect((await item(s, 'SHOP-2')).labels['tier']).toBe('gold');
    expect(r.warnings).toContain(`the mapping does not place Shop label note (cut to ${LABEL_TEXT_MAX} characters; map the field as a section to keep it whole): SHOP-1, SHOP-2`);
    expect(r.warnings).toContain('the mapping does not place Client Tier: Bronze');
    expect(r.warnings.every((w) => w.length < 2_000)).toBe(true);
  });

  test('a mapping that declares a hundred custom labels writes every item with all of them', async () => {
    const s = await seeded();
    const many = Array.from({ length: 100 }, (_, i) => `  Field ${i}: { label: field_${i} }`).join('\n');
    expect((await put(s, `${MAPPING}${many}\n`)).status).toBe(200);
    const fields = { ...ticket('SHOP-1').fields, ...Object.fromEntries(Array.from({ length: 100 }, (_, i) => [`Field ${i}`, { type: 'text' as const, value: `value ${i}` }])) };
    expect(await s.push([ticket('SHOP-1', { fields }), ticket('SHOP-2', { fields })])).toMatchObject({ created: 2, warnings: [] });
    const org = (await s.t.ctx.db.query<{ org_id: string }>('select org_id from workspaces where id = $1', [s.workspaceId]))[0]!.org_id;
    const names = (await kindNamed(s.t.ctx.db, org, 'shop-jira/shop'))!.definition.labels.map((l) => l.name);
    expect(names.filter((n) => n.startsWith('field_')).length).toBe(100);
    expect(Object.keys((await item(s, 'SHOP-2')).labels).filter((n) => n.startsWith('field_')).length).toBe(100);
  });
});
