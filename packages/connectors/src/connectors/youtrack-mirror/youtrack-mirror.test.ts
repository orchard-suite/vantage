import { expect, test } from 'bun:test';
import { BatchSchema } from '../../batch.ts';
import type { FetchLike } from '../../connector.ts';
import { keptStore } from '../../kept.ts';
import { drain, fixtureContext, TEST_NOW } from '../../testing.ts';
import { youtrackMirrorConnector, YoutrackMirrorConfigSchema, type YoutrackMirrorConfig } from './youtrack-mirror.ts';

const config = YoutrackMirrorConfigSchema.parse({ url: 'https://tracker.example.com', project: 'HELP', token: 'vault:tracker', pageSize: 50 });
const at = (day: number): number => Date.UTC(2026, 9, day);
const ada = { login: 'ada', email: 'ada@example.com', fullName: 'Ada Example' };
const bob = { login: 'bob', email: 'bob@example.com', fullName: 'Bob Example' };
const state = (type?: string) => ({ name: 'State', presentation: 'State', customField: { fieldType: { id: type ?? 'state[1]' } } });
const PIXEL = Buffer.from('a picture in the mail').toString('base64');

const issue = (n: number, more: object = {}) => ({ id: `2-${n}`, idReadable: `HELP-${n}`, summary: `Till ${n} is stuck`, created: at(1), updated: at(2), reporter: ada, project: { id: '0-3' }, customFields: [{ name: 'Type', value: { name: 'Question' } }, { name: 'State', value: { name: 'Open' } }], ...more });

const mail = `<html><body><p>It shows this:</p><img src="till%20one.png"><img src="data:image/png;base64,${PIXEL}"></body></html>`;

const ANSWERS: Record<string, unknown> = {
  '/admin/projects': [{ id: '0-3', shortName: 'HELP', name: 'Help Desk', fromEmail: 'Help@example.com', projectType: { id: 'HELPDESK' } }],
  '/admin/projects/0-3/issues': [issue(1, { description: mail, tags: [{ name: 'till' }], channel: { $type: 'MailboxChannel' }, visibility: { permittedUsers: [ada, bob, { login: 'help', email: 'help@example.com' }] } }), issue(2)],
  '/issues/2-1/attachments': [{ id: '5-1', name: 'till one.png', url: '/api/files/5-1?sign=x', size: 4, mimeType: 'image/png' }, { id: '5-2', name: 'log.txt', url: '/api/files/5-2?sign=x', size: 4, mimeType: 'text/plain' }],
  '/issues/2-1/comments': [{ id: '4-1', text: 'Seen it.', created: at(2), updated: at(3), author: bob, visibility: { $type: 'LimitedVisibility' }, attachments: [{ id: '5-2', name: 'log.txt' }] }],
  '/issues/2-1/activities': [
    { id: 'a2', timestamp: at(3), category: { id: 'CustomFieldCategory' }, author: bob, field: state(), removed: [{ name: 'New' }], added: [{ name: 'Open' }] },
    { id: 'a1', timestamp: at(2), category: { id: 'CustomFieldCategory' }, author: bob, field: { name: 'Due Date', customField: { fieldType: { id: 'date' } } }, removed: null, added: at(9) },
    { id: 'a3', timestamp: at(4), category: { id: 'CustomFieldCategory' }, author: bob, field: { name: 'Estimation', customField: { fieldType: { id: 'period' } } }, removed: 30, added: 90 },
    { id: 'a4', timestamp: at(4), category: { id: 'CustomFieldCategory' }, author: bob, field: { name: 'Type' }, removed: [{ name: 'Task' }], added: [{ name: 'Question' }] },
  ],
  '/admin/projects/0-3/customFields': [
    { id: '9-1', canBeEmpty: false, field: { name: 'State' }, bundle: { values: [{ id: 's2', name: 'Open', ordinal: 2 }, { id: 's1', name: 'New', ordinal: 1 }, { id: 's3', name: 'Pending', ordinal: 3 }, { id: 's4', name: 'Solved', ordinal: 4, isResolved: true }] }, defaultValues: [{ name: 'New' }] },
    { id: '9-2', canBeEmpty: false, field: { name: 'Type' }, bundle: { values: [{ id: 't1', name: 'Question' }] }, defaultValues: [] },
    { id: '9-3', canBeEmpty: false, field: { name: 'Counter' }, bundle: null, defaultValues: [] },
  ],
  '/agiles': [
    { id: 'b1', name: 'Desk', projects: [{ id: '0-3' }], sprintsSettings: { disableSprints: true, explicitQuery: 'State: -Resolved' }, columnSettings: { field: { name: 'State' }, columns: [{ presentation: 'Now', fieldValues: [{ name: 'Open' }, { name: 'New' }], wipLimit: { max: 4 } }] } },
    { id: 'b2', name: 'Another team', projects: [{ id: '0-4' }] },
  ],
  '/issues': [{ id: '2-1' }],
  '/savedQueries': [{ id: 'q1', name: 'Open here', query: 'project: {Help Desk} State: Open' }, { id: 'q2', name: 'Elsewhere', query: 'project: OPS' }],
  '/admin/workflows': [{ id: 'w1', name: 'desk', title: 'Desk rules', usages: [{ project: { id: '0-3' } }], rules: [{ title: 'Close what waits' }] }, { id: 'w2', name: 'other', usages: [] }],
};

function run(kept = keptStore(), more: Record<string, unknown> = {}, over: Partial<YoutrackMirrorConfig> = {}) {
  const asked: URL[] = [];
  const sent: string[] = [];
  const fetch: FetchLike = async (input) => {
    const u = new URL(String(input));
    asked.push(u);
    const path = u.pathname.replace('/api', '');
    if (path.startsWith('/files/')) return new Response(path, { status: more[path] === 'refused' ? 503 : 200 });
    const hit = { ...ANSWERS, ...more }[path];
    if (hit === undefined && /^\/issues\/[^/]+$/.test(path)) return Response.json({ error: 'Not Found' }, { status: 404 });
    return Response.json(hit ?? []);
  };
  const files = { put: async (body: ReadableStream<Uint8Array>) => (sent.push(await new Response(body).text()), 'c'.repeat(64)) };
  const ctx = { ...fixtureContext({ ...config, ...over }, fetch, { 'vault:tracker': 't' }), kept, files };
  return drain(youtrackMirrorConnector.discover(ctx)).then(([batch]) => ({ batch: BatchSchema.parse(batch), asked, sent, kept }));
}

test('a help desk comes whole: who asked and who was copied, what each comment may show to whom, each picture and file once, every change, and its states and boards', async () => {
  const { batch, sent } = await run();
  const [t, plain] = batch.tickets!;
  expect(batch).toMatchObject({ full: true, complete: true, partial: true });
  expect(t!.fields).toEqual({ 'Issue Type': { type: 'choice', values: ['Question'] }, State: { type: 'choice', values: ['Open'] }, Tags: { type: 'choice', values: ['till'] }, Channel: { type: 'choice', values: ['Email'] } });
  expect(t!.desk).toEqual({});
  expect(t!.followers).toEqual([{ login: 'bob', email: 'bob@example.com', name: 'Bob Example' }]);
  expect(plain!.followers).toBeUndefined();
  // A comment is the team's own unless YouTrack says it is not, it says when it was reworded, and it names the file sent with it.
  expect(t!.comments).toEqual([{ id: '4-1', author: { login: 'bob', email: 'bob@example.com', name: 'Bob Example' }, at: new Date(at(2)).toISOString(), edited: new Date(at(3)).toISOString(), text: 'Seen it.\n\n![log.txt](log.txt)', audience: 'team' }]);
  // The picture in the mail's own HTML is a file like the rest, and its bytes are in no address the hub keeps.
  const inline = t!.attachments.find((a) => a.id.startsWith('inline-'))!;
  expect(t!.body).toContain('![till one.png](till%20one.png)');
  expect(t!.body).toContain(`](${inline.name})`);
  expect(JSON.stringify(batch)).not.toContain(PIXEL);
  expect(sent.sort()).toEqual(['/files/5-1', '/files/5-2', 'a picture in the mail']);
  // A plain text may name its picture with spaces and brackets, which Markdown takes only when they are written as an address.
  const spaced = await run(undefined, {
    '/admin/projects/0-3/issues': [issue(2, { description: 'It shows ![](till (2).png){width=40%} now.' })],
    '/issues/2-2/attachments': [{ id: '5-3', name: 'till (2).png', url: '/api/files/5-3?sign=x', size: 4, mimeType: 'image/png' }],
  });
  expect(spaced.batch.tickets![0]!.body).toBe('It shows ![](till%20%282%29.png) now.');
  expect(t!.attachments.every((a) => a.sha256)).toBe(true);
  expect(t!.history!.map((h) => h.changes[0])).toEqual([
    { field: 'Due Date', to: '2026-10-09' },
    { field: 'State', from: 'New', to: 'Open' },
    { field: 'Estimation', from: '30m', to: '1h 30m' },
    { field: 'Issue Type', from: 'Task', to: 'Question' },
  ]);
  const setup = batch.setup!;
  expect(setup.statuses.map((s) => [s.name, s.class])).toEqual([['New', 'not-started'], ['Open', 'in-progress'], ['Pending', 'in-progress'], ['Solved', 'done']]);
  expect(setup.creates).toEqual([{ type: 'Question', needs: [{ id: 'Counter', name: 'Counter' }] }]);
  expect(setup.boards).toEqual([{ id: 'b1', name: 'Desk', type: 'kanban', columns: [{ name: 'Now', statuses: ['s2', 's1'], max: 4 }], filter: 'statusCategory != Done' }]);
  expect(setup.desk).toBeDefined();
});

test('a later run reads only the issues the change stream names, and the ones that owe a file; an issue that is gone is let go', async () => {
  const hour = 3_600_000;
  const now = Date.parse(TEST_NOW);
  const first = await run(keptStore(), { '/files/5-2': 'refused' });
  expect(first.batch.complete).toBeUndefined();
  const kept = keptStore({ ...first.kept.entries(), 'youtrack-mirror:since': new Date(now - hour).toISOString() });
  const later = await run(kept, {
    // A reworded comment names its issue; the change's own target is the comment.
    '/activitiesPage': { activities: [{ target: { id: '4-9', $type: 'IssueComment', issue: { id: '2-2' } } }, { target: { id: '2-7', $type: 'Issue' } }] },
    '/issues/2-2': issue(2),
    '/issues/HELP-1': ANSWERS['/admin/projects/0-3/issues'] && (ANSWERS['/admin/projects/0-3/issues'] as unknown[])[0],
  });
  const stream = later.asked.find((u) => u.pathname.endsWith('/activitiesPage'))!;
  expect(Number(stream.searchParams.get('start'))).toBe(now - hour - 5 * 60_000);
  expect(stream.searchParams.get('categories')).toContain('CommentTextCategory');
  expect(later.batch.full).toBeUndefined();
  expect(later.batch.tickets!.map((t) => t.key).sort()).toEqual(['HELP-1', 'HELP-2']);
  expect(later.sent).toEqual(['/files/5-2']);
  expect(later.batch.complete).toBe(true);
  // What the team uses rides on it, a saved search in the hub's own filter language.
  const uses = Object.fromEntries(later.batch.setup!.uses!.parts.map((p) => [p.part, p.things]));
  expect(uses['filters']).toEqual([{ id: 'q1', name: 'Open here', query: 'project in ("HELP") AND status in ("Open")' }]);
  expect(uses['fields']!.map((f) => f.name)).toContain('Issue Type');
  expect(uses['fields']!.map((f) => f.name)).not.toContain('Type');
  expect(uses['automations']).toEqual([{ id: 'w1', name: 'Desk rules', about: 'Close what waits' }]);
  // A label new to the mirror is filled by reading every issue once more.
  const filled = await run(keptStore(later.kept.entries()), {}, { fill: ['Counter'] });
  expect(filled.batch).toMatchObject({ full: true, filled: { fields: ['Counter'], done: true } });
  expect(filled.sent).toEqual([]);
});
