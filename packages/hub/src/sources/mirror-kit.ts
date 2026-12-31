/** What the mirror tests share: a native workspace, a live Jira mirror of project SHOP under it, and a way to push tickets into it as its connector. */
import { expect } from 'bun:test';
import type { Ticket } from '@vantage/connectors';
import { world, type TestApp, type TestOptions } from '../testing.ts';
import { connectorFileKey } from '../api/push.ts';
import { mirrorTickets } from './mirror.ts';
import { sourceById } from './repo.ts';

export const SHOP = `title: Shop
kind:
  name: Shop
  base: work-item
  parts: [shop]
  labels:
    - { name: priority, type: choice, choices: [high, medium, low] }
views: []
`;

export const MAPPING = `
type: Issue Type
state: Status
states:
  shop: { To Do: open, In Progress: doing, Done: done }
owner: Assignee
people: { acct-ada: ada@example.com, acct-bob: bob@example.com }
labels:
  Priority: { label: priority, values: { High: high, Medium: medium } }
`;

export const f = (v: string) => ({ type: 'choice' as const, values: [v] });
export const who = (login: string) => ({ type: 'people' as const, people: [{ login }] });
export const SHA = 'a'.repeat(64);

export function ticket(key: string, over: Partial<Ticket> = {}): Ticket {
  return { key, url: `https://example.atlassian.net/browse/${key}`, title: `Ticket ${key}`, body: 'What to do.', created: '2026-01-01T00:00:00.000Z', updated: '2026-01-02T00:00:00.000Z', fields: { 'Issue Type': f('Task'), Status: f('To Do'), Assignee: who('acct-ada'), Priority: f('High') }, links: [], comments: [], attachments: [], ...over };
}

/** Ada's native workspace and its live Jira mirror, made in a hub that holds nothing yet. */
export async function madeShop(t: TestApp) {
  const ada = await t.bearer('ada');
  const bob = await t.bearer('bob');
  const make = async (name: string): Promise<string> => {
    const r = await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name }) });
    expect(r.status).toBe(201);
    return String(r.body['slug']);
  };
  const native = await make('Shop');
  const mirror = await make('Shop Jira');
  expect((await t.json(`/api/v1/workspaces/${mirror}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: SHOP }) })).status).toBe(201);
  const w = (await t.ctx.db.query<{ id: string; org_id: string }>('select id, org_id from workspaces where slug = $1', [mirror]))[0]!;
  await t.ctx.db.query("insert into sources (id, org_id, name, connector, workspace_id, slug, client_id, config) values ('jm1', $1, 'Jira SHOP', 'jira-mirror', $2, 'jira', 'jm-client', $3)", [w.org_id, w.id, JSON.stringify({ url: 'https://example.atlassian.net', project: 'SHOP', email: 'bot@example.com', token: 'https://vault.example.com/secrets/jira' })]);
  await t.ctx.blob.put(connectorFileKey(w.org_id, 'jm1', SHA), new TextEncoder().encode('a picture'), 'image/png');
  const on = await t.json(`/api/v1/workspaces/${mirror}/mirror`, { method: 'PUT', headers: ada.headers, body: JSON.stringify({ connector: 'jira', kind: 'shop', mapping: MAPPING, sister: native }) });
  expect(on.status).toBe(200);
  return { ada, bob, native, mirror, workspaceId: w.id };
}

/** Pushes tickets into the mirror as its connector. */
export const pushes = (t: TestApp) => async (tickets: Ticket[], observed?: string) => mirrorTickets(t.ctx, (await sourceById(t.ctx.db, 'jm1'))!, tickets, observed);

const shop = world(madeShop);

/** The mirror's hub, wired as the test asks (its env, index targets, connectors). */
export async function seeded(opts: Pick<TestOptions, 'env' | 'indexTargets' | 'connectors'> = {}) {
  const t = await shop(opts);
  return { t, ...t.made, push: pushes(t) };
}

export type Mirrored = Omit<Awaited<ReturnType<typeof seeded>>, 't'> & { readonly t: TestApp };
