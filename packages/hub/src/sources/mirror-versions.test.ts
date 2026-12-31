/** A tracker's versions are milestones in the mirror's space (VAN-3175 point 1): dated, released or not, and linked by the tickets that name them. */
import { expect, test } from 'bun:test';
import type { SetupVersion, TrackerSetup } from '@vantage/connectors';
import { rekeySpace } from '../tracking/rekey.ts';
import { cutMirror, setSister } from '../workspace-mirror.ts';
import { f, seeded, ticket } from './mirror-kit.ts';
import { mirrorOfWorkspace } from './mirror.ts';
import { applyTrackerSetup } from './mirror-setup.ts';
import { sourceById } from './repo.ts';

const V1: SetupVersion = { id: '10200', name: '1.0', description: 'The first checkout.', start: '2026-01-05', date: '2026-02-02', released: true, archived: false };
const V2: SetupVersion = { id: '10201', name: '2.0', date: '2026-03-02', released: false, archived: false };
const OLD: SetupVersion = { id: '10202', name: 'Old wallet', released: false, archived: true };
const setupOf = (list: SetupVersion[], unread?: string): TrackerSetup => ({
  statuses: [
    { id: '1', name: 'To Do', class: 'not-started', types: ['Task'] },
    { id: '2', name: 'In Progress', class: 'in-progress', types: ['Task'] },
    { id: '3', name: 'Done', class: 'done', types: ['Task'] },
  ],
  boards: [],
  versions: { list, ...(unread ? { unread } : {}) },
});

async function shop() {
  const m = await seeded();
  const source = (await sourceById(m.t.ctx.db, 'jm1'))!;
  const setup = (list: SetupVersion[], unread?: string) => applyTrackerSetup(m.t.ctx, source, setupOf(list, unread));
  const rows = () => m.t.ctx.db.query<{ key: string; ref: string; title: string; state: string; labels: Record<string, string>; position: string }>("select key, ref, title, state, labels, position from item_rows where workspace_id = $1 and starts_with(ref, 'version:') order by ref", [m.workspaceId]);
  const states = async () => Object.fromEntries((await rows()).map((r) => [r.title, r.state]));
  const links = async () => (await m.t.ctx.db.query<{ l: string }>("select i.key || ' ' || l.rel || ' ' || v.title as l from item_links l join item_rows i on i.id = l.item_id join item_rows v on v.id = l.target where i.workspace_id = $1 order by 1", [m.workspaceId])).map((r) => r.l);
  const readAll = async () => (await mirrorOfWorkspace(m.t.ctx.db, m.workspaceId))!.read_all;
  const read = async (key: string) => (await m.t.json(`/api/v1/items/${key}`, { headers: m.ada.headers })).body['card'] as Record<string, unknown>;
  return { ...m, source, setup, rows, states, links, readAll, read };
}
const at = (key: string, state: string, versions?: { fixes?: string[]; affects?: string[] }) => ticket(key, { fields: { ...ticket(key).fields, Status: f(state) }, ...(versions ? { versions } : {}) });

test("each version is a milestone with its name, dates, description, and what Jira says of it, and takes no ticket's number", async () => {
  const m = await shop();
  await m.setup([V1, V2, OLD]);
  expect((await m.rows()).map((r) => [r.key, r.title, r.state, r.labels])).toEqual([
    ['SHOPV-1', '1.0', 'shipped', { date: '2026-02-02', starts: '2026-01-05' }],
    ['SHOPV-2', '2.0', 'planned', { date: '2026-03-02' }],
    ['SHOPV-3', 'Old wallet', 'dropped', { archived: 'yes' }],
  ]);
  await m.push([ticket('SHOP-1'), ticket('SHOP-2')]);
  expect((await m.t.ctx.db.query<{ key: string }>("select key from item_rows where ref like 'SHOP-%' order by key")).map((r) => r.key)).toEqual(['SHOP-1', 'SHOP-2']);
  const body = (await m.t.ctx.db.query<{ text: string }>("select b.text from item_bodies b join item_rows i on i.body_id = b.id where i.key = 'SHOPV-1'"))[0]!.text;
  expect(body).toBe('The first checkout.\n\n---\nCame from [version 10200](https://example.atlassian.net/projects/SHOP/versions/10200) in Jira https://example.atlassian.net project SHOP.\n');
});

test('a ticket links the milestones its versions named, whichever of the two arrives first, and a run that changed nothing writes nothing', async () => {
  const m = await shop();
  await m.push([at('SHOP-1', 'To Do', { fixes: ['10201'], affects: ['10200'] })]);
  expect(await m.links()).toEqual([]);
  await m.setup([V1, V2]);
  // Tickets read before the mirror knew of versions named none, so every one is read again, once.
  expect(await m.readAll()).toBe(true);
  await m.t.ctx.db.query('update workspace_mirrors set read_all = false');
  await m.push([at('SHOP-2', 'To Do', { fixes: ['10200', '10201'] })]);
  expect(await m.links()).toEqual(['SHOP-1 relates 1.0', 'SHOP-1 toward 2.0', 'SHOP-2 toward 1.0', 'SHOP-2 toward 2.0']);
  await m.push([at('SHOP-1', 'To Do')]);
  expect(await m.links()).toEqual(['SHOP-2 toward 1.0', 'SHOP-2 toward 2.0']);
  const before = await m.rows();
  await m.setup([V1, V2]);
  expect(await m.rows()).toEqual(before);
  expect(await m.readAll()).toBe(false);
});

test('only Jira releases a version: its finished tickets never ship it, and what Jira changes later comes across', async () => {
  const m = await shop();
  await m.setup([V1, V2]);
  await m.push([at('SHOP-1', 'In Progress', { fixes: ['10201'] })]);
  expect((await m.states())['2.0']).toBe('building');
  await m.push([at('SHOP-1', 'Done', { fixes: ['10201'] }), at('SHOP-2', 'To Do', { fixes: ['10200'] })]);
  expect((await m.states())['2.0']).not.toBe('shipped');
  // A released version is done with work still open toward it, and its card says so.
  expect(await m.states()).toMatchObject({ '1.0': 'shipped' });
  expect((await m.read('SHOPV-1'))['milestone']).toMatchObject({ status: 'done', atRisk: [], date: '2026-02-02' });
  // Renamed, moved to a later day, and released.
  await m.setup([V1, { ...V2, name: '2.0 Wallet', date: '2026-03-09', released: true }]);
  expect((await m.rows())[1]).toMatchObject({ key: 'SHOPV-2', title: '2.0 Wallet', state: 'shipped', labels: { date: '2026-03-09' } });
  // Released by mistake, and taken back.
  await m.setup([V1, V2]);
  expect((await m.states())['2.0']).not.toBe('shipped');
});

test('a version deleted in Jira is dropped only when the whole list was read, and versions Jira refused are said', async () => {
  const m = await shop();
  await m.setup([V1, V2]);
  const refused = 'they could not be read: Jira answered 403';
  expect((await m.setup([], refused))!.lines).toContain(`versions: ${refused}`);
  expect(await m.states()).toEqual({ '1.0': 'shipped', '2.0': 'planned' });
  await m.setup([]);
  expect(await m.states()).toEqual({ '1.0': 'shipped', '2.0': 'dropped' });
});

test("after the cutover the milestones take the space's own code and keep their links", async () => {
  const m = await shop();
  await m.setup([V2]);
  await m.push([at('SHOP-7', 'To Do', { fixes: ['10201'] })]);
  await setSister(m.t.ctx, m.ada.principal, m.mirror, null);
  await cutMirror(m.t.ctx, m.ada.principal, m.mirror);
  await rekeySpace(m.t.ctx, m.workspaceId);
  expect((await m.rows()).map((r) => r.key)).toEqual(['SHOP-8']);
  expect((await m.read('SHOPV-1'))['key']).toBe('SHOP-8');
  expect(await m.links()).toEqual(['SHOP-7 toward 2.0']);
});
