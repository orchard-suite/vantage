/** A YouTrack help desk's mirror: what its team and the people it helps would lose if a part of a ticket stayed behind. */
import { expect, test } from 'bun:test';
import type { Ticket, TrackerSetup } from '@vantage/connectors';
import { agent } from '../mcp/testing.ts';
import { setWorkspaceLevel } from '../scopes/repo.ts';
import { world, type TestApp } from '../testing.ts';
import { connectorFileKey } from '../api/push.ts';
import { applyTrackerSetup } from './mirror-setup.ts';
import { mirrorTickets } from './mirror.ts';
import { f, SHA } from './mirror-kit.ts';
import { sourceById } from './repo.ts';

const DESK = `title: Ticket
kind:
  name: Ticket
  base: request
  parts: [ticket]
  labels:
    - { name: priority, type: choice, choices: [urgent, normal] }
views: []
`;
const MAPPING = `
type: Issue Type
state: State
states: { ticket: { New: open, Pending: open, Solved: done } }
owner: Assignee
people: { ada1: ada@example.com, bob: bob@example.com, cleo: cleo@example.com }
labels:
  Priority: { label: priority, values: { Urgent: urgent, Normal: normal } }
`;
const TYPES = ['Question'];
const SETUP: TrackerSetup = {
  statuses: [
    { id: '1', name: 'New', class: 'not-started', types: TYPES },
    { id: '2', name: 'Pending', class: 'in-progress', types: TYPES },
    { id: '3', name: 'Solved', class: 'done', types: TYPES },
  ],
  boards: [],
  fields: [],
  desk: { types: [], queues: [], targets: [] },
};

const made = world(async (t: TestApp) => {
  const ada = await t.bearer('ada');
  await t.bearer('bob');
  const cleo = await t.bearer('cleo');
  const slug = String((await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Till desk' }) })).body['slug']);
  expect((await t.json(`/api/v1/workspaces/${slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: DESK }) })).status).toBe(201);
  const w = (await t.ctx.db.query<{ id: string; org_id: string }>('select id, org_id from workspaces where slug = $1', [slug]))[0]!;
  await t.ctx.db.query("insert into sources (id, org_id, name, connector, workspace_id, slug, client_id, config) values ('yt1', $1, 'YouTrack DESK', 'youtrack-mirror', $2, 'youtrack', 'yt-client', $3)", [w.org_id, w.id, JSON.stringify({ url: 'https://youtrack.example.com', project: 'DESK', token: 'https://vault.example.com/secrets/youtrack' })]);
  await t.ctx.blob.put(connectorFileKey(w.org_id, 'yt1', SHA), new TextEncoder().encode('a picture'), 'image/png');
  const on = await t.json(`/api/v1/workspaces/${slug}/mirror`, { method: 'PUT', headers: ada.headers, body: JSON.stringify({ connector: 'youtrack', kind: 'ticket', mapping: MAPPING }) });
  expect([on.status, on.body['error']]).toEqual([200, undefined]);
  await setWorkspaceLevel(t.ctx.db, w.org_id, w.id, 'restricted');
  return { ada, cleo, slug, workspaceId: w.id };
});

const ticket = (over: Partial<Ticket> = {}): Ticket => ({
  key: 'DESK-1',
  url: 'https://youtrack.example.com/issue/DESK-1',
  title: 'The till will not open',
  body: 'It beeps twice.',
  reporter: { login: 'cleo' },
  created: '2026-01-05T15:00:00.000Z',
  updated: '2026-01-05T16:00:00.000Z',
  fields: { 'Issue Type': f('Question'), State: f('New'), Priority: f('Urgent'), Assignee: { type: 'people', people: [{ login: 'ada1' }] } },
  links: [],
  comments: [],
  attachments: [],
  desk: {},
  ...over,
});

test('a help desk ticket comes across whole: who was copied, a long mail, a picture in a reply, what the team said apart, and a reworded comment', async () => {
  const t = await made();
  const { db } = t.ctx;
  const source = (await sourceById(db, 'yt1'))!;
  const push = async (over?: Partial<Ticket>) => mirrorTickets(t.ctx, source, [ticket(over)]);
  const mail = `The whole mail. ${'word '.repeat(3000)}The end.`;
  const comments: Ticket['comments'] = [
    { id: 'c1', author: { login: 'cleo' }, at: '2026-01-05T15:10:00.000Z', text: `${mail}\n\n![till.png](till.png)`, audience: 'public' },
    { id: 'c2', author: { login: 'ada1' }, at: '2026-01-05T15:20:00.000Z', text: 'Same fuse as last time.', audience: 'team' },
  ];
  const attachments: Ticket['attachments'] = [{ id: 'a1', name: 'till.png', url: 'https://youtrack.example.com/api/files/a1', contentType: 'image/png', size: 9, sha256: SHA }];
  await push({ comments, attachments, followers: [{ login: 'bob' }, { login: 'ghost' }] });
  await applyTrackerSetup(t.ctx, source, SETUP);
  const item = async () => (await db.query<{ id: string; key: string; asker_id: string; askers: string[]; watchers: string[] }>("select id, key, asker_id, askers, watchers from items where ref = 'DESK-1'"))[0]!;
  const first = await item();
  // Whoever was copied asks for it too, and hears of it; one who never signed in is held a place.
  expect(first.askers).toHaveLength(2);
  expect([...first.watchers].sort()).toEqual([first.asker_id, ...first.askers].sort());
  const notes = async () => db.query<{ type: string; data: { text: string; was?: string; audience?: string; files?: { name: string }[] } }>("select type, data from item_events where item_id = $1 and type in ('noted', 'note-edited') order by position", [first.id]);
  expect((await notes()).map((n) => [n.data.text.length > mail.length ? 'whole' : n.data.text, n.data.audience, n.data.files?.map((x) => x.name)])).toEqual([['whole', 'public', ['till.png']], ['Same fuse as last time.', 'team', undefined]]);
  // Whoever asked reads what was said to them, and never what the team said among itself.
  const seen = await (await agent(t, t.made.cleo.headers)).call('vantage_read', { addresses: [`${first.key}#notes`] });
  expect(seen).toContain('The end.');
  expect(seen).not.toContain('Same fuse');

  // A comment reworded in YouTrack is reworded here once, and nobody copied is added twice.
  const reworded = [comments[0]!, { ...comments[1]!, text: 'Same fuse as in May.', edited: '2026-01-05T15:30:00.000Z' }];
  for (const _ of [1, 2]) await push({ comments: reworded, attachments, followers: [{ login: 'bob' }], fields: { ...ticket().fields, State: f('Solved') } });
  expect((await notes()).slice(2).map((n) => [n.type, n.data.text, n.data.was])).toEqual([['note-edited', 'Same fuse as in May.', 'Same fuse as last time.']]);
  expect((await item()).askers).toEqual(first.askers);
  // The space takes no other writer while YouTrack is where the desk works.
  const refused = await (await agent(t, t.made.ada.headers)).call('vantage_item', { actions: [{ item: first.key, note: 'Fixed.' }] }).catch((e: Error) => e.message);
  expect(refused).toContain('YouTrack');
});
