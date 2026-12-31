/**
 * The preview hub's copy of a Jira project (preview-hub.ts calls it): a
 * space that follows the project and sits under its team's own, ready to
 * move into it. The guide shows the plan of that move, which its settings
 * open (guide/pages/move-work-in.md).
 */
import type { Ticket } from '../packages/connectors/src/index.ts';
import { mirrorTickets } from '../packages/hub/src/sources/mirror.ts';
import { sourceById } from '../packages/hub/src/sources/repo.ts';
import type { TestApp } from '../packages/hub/src/testing.ts';

type Headers = Record<string, string>;
type Call = (headers: Headers, method: string, path: string, body?: unknown) => Promise<Record<string, unknown>>;

const SITE = 'https://example.atlassian.net';
const KIND = `title: Tills
kind:
  prefix: TILL
  name: Tills
  base: work-item
  labels:
    - { name: priority, type: choice, choices: [high, medium, low] }
views: []
`;
const MAPPING = `
type: Issue Type
state: Status
states:
  tills: { To Do: open, In Progress: doing, Done: done }
labels:
  Priority: { label: priority, values: { High: high, Medium: medium } }
`;
const TICKETS: readonly (readonly [title: string, status: string, priority: string])[] = [
  ['The till prints the receipt twice', 'In Progress', 'High'],
  ['Show the change due in larger digits', 'To Do', 'Medium'],
  ['Open the drawer with a key when the power is out', 'To Do', 'High'],
  ['Ask for a second scan when a label is torn', 'Done', 'Medium'],
];

const one = (v: string) => ({ type: 'choice' as const, values: [v] });

export async function seedMirror(t: TestApp, call: Call, ada: { readonly headers: Headers }, team: string): Promise<void> {
  const { db } = t.ctx;
  const { slug } = (await call(ada.headers, 'POST', '/workspaces', { name: 'Tills from Jira' })) as { slug: string };
  await call(ada.headers, 'POST', `/workspaces/${slug}/documents`, { yaml: KIND });
  await call(ada.headers, 'POST', `/workspaces/${slug}/documents`, { yaml: 'title: How a till starts\nnodes: [{ name: Till, type: api }]\nviews: []\n' });
  await db.query("insert into sources (id, org_id, name, connector, workspace_id, slug, client_id, config) select 'src_tills', org_id, 'Jira TILL', 'jira-mirror', id, 'tills', 'tills-client', $2 from workspaces where slug = $1", [slug, JSON.stringify({ url: SITE, project: 'TILL', email: 'bot@example.com', token: 'https://vault.example.com/secrets/jira' })]);
  await call(ada.headers, 'PUT', `/workspaces/${slug}/mirror`, { connector: 'tills', kind: 'tills', mapping: MAPPING, sister: team });
  const tickets = TICKETS.map(([title, status, priority], i): Ticket => ({ key: `TILL-${i + 1}`, url: `${SITE}/browse/TILL-${i + 1}`, title, body: 'What to do.', created: '2026-01-01T00:00:00.000Z', updated: '2026-01-02T00:00:00.000Z', fields: { 'Issue Type': one('Task'), Status: one(status), Priority: one(priority) }, links: [], comments: [], attachments: [] }));
  await mirrorTickets(t.ctx, (await sourceById(db, 'src_tills'))!, tickets);
}
