import { describe, expect, test } from 'bun:test';
import { drain, fixtureFetch, testContext } from '../testing.ts';
import { adfText, JIRA_FIELDS, jiraReader, JiraSourceSchema } from './jira.ts';

const dir = `${import.meta.dir}/fixtures`;

function site() {
  return fixtureFetch(dir, [
    { match: /\/search\/jql$/, file: 'jira-search.json' },
    { match: /\/issue\/BCN-1\/comment\?startAt=1/, json: { comments: [{ id: '11', author: { accountId: '1001', emailAddress: 'ada@example.com' }, body: 'Thanks.', created: '2026-01-03T09:00:00.000+0000' }] } },
  ]);
}

const source = JiraSourceSchema.parse({ url: 'https://example.atlassian.net', project: 'BCN', email: 'ada@example.com', token: '/home/ada/jira.token' });

describe('jira reader', () => {
  test('reads the project by JQL with the connector client, signs with basic auth, and pages comments past the first', async () => {
    const f = site();
    const [epic, story] = await drain(jiraReader.read(testContext(source, f.fetch, { '/home/ada/jira.token': 'test-token' })));
    expect(JSON.parse(f.calls[0]!.body!).jql).toBe('project = "BCN" ORDER BY key ASC');
    expect(f.calls.every((c) => c.headers['authorization'] === `Basic ${btoa('ada@example.com:test-token')}`)).toBe(true);
    expect(epic!.comments.map((c) => [c.id, c.author, c.text])).toEqual([['10', { login: '4242', name: 'Bob' }, 'On it.'], ['11', { login: '1001', email: 'ada@example.com' }, 'Thanks.']]);
    expect(story!.resolved).toBe('2026-02-01T09:00:00.000Z');
  });

  test('turns fields, the parent, and link phrases into the ticket shape, with each link given from both sides', async () => {
    const [epic, story] = await drain(jiraReader.read(testContext(source, site().fetch, { '/home/ada/jira.token': 't' })));
    expect(epic!.fields).toEqual({
      Status: { type: 'choice', values: ['In Progress'] },
      'Issue Type': { type: 'choice', values: ['Epic'] },
      Priority: { type: 'choice', values: ['High'] },
      Assignee: { type: 'people', people: [{ login: '1001', email: 'ada@example.com', name: 'Ada Example' }] },
      Labels: { type: 'choice', values: ['checkout'] },
      Components: { type: 'choice', values: ['Payments', 'Web'] },
      'Fix Versions': { type: 'choice', values: ['2.0'] },
      'Due Date': { type: 'date', date: '2026-03-01' },
      'Original Estimate': { type: 'period', minutes: 480 },
      'Remaining Estimate': { type: 'period', minutes: 120 },
      'Time Spent': { type: 'period', minutes: 360 },
    });
    for (const [field, v] of Object.entries(epic!.fields)) expect([field, v.type]).toEqual([field, JIRA_FIELDS[field as keyof typeof JIRA_FIELDS]]);
    expect(epic!.links).toEqual([{ type: 'depends-on', key: 'CMT-7' }, { type: 'parent-for', key: 'BCN-2' }]);
    expect(story!.links).toEqual([{ type: 'subtask-of', key: 'BCN-1' }, { type: 'duplicates', key: 'BCN-9' }]);
    expect(epic!.attachments).toEqual([{ id: '20', name: 'flow.png', url: 'https://example.atlassian.net/rest/api/3/attachment/content/20', size: 4, contentType: 'image/png' }]);
  });

  test('reads a status in the done category as resolved, even when the workflow sets no resolution', async () => {
    const search = JSON.parse(await Bun.file(`${dir}/jira-search.json`).text()) as { issues: { fields: Record<string, unknown> }[] };
    search.issues[1]!.fields = { ...search.issues[1]!.fields, resolutiondate: null, status: { name: 'Closed', statusCategory: { key: 'done' } }, statuscategorychangedate: '2026-02-03T09:00:00.000+0000' };
    const f = fixtureFetch(dir, [{ match: /\/search\/jql$/, json: search }, { match: /\/comment\?startAt=1/, json: { comments: [] } }]);
    const [epic, story] = await drain(jiraReader.read(testContext(source, f.fetch, { '/home/ada/jira.token': 't' })));
    expect(epic!.resolved).toBeUndefined();
    expect(story!.resolved).toBe('2026-02-03T09:00:00.000Z');
  });

  test('writes rich text as Markdown', () => {
    expect(adfText({ type: 'doc', content: [{ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Why' }] }, { type: 'paragraph', content: [{ type: 'text', text: 'a' }, { type: 'hardBreak' }, { type: 'text', text: 'b' }] }, { type: 'codeBlock', content: [{ type: 'text', text: 'x = 1' }] }] })).toBe('## Why\n\na\nb\n\n```\nx = 1\n```');
    expect(adfText(null)).toBe('');
  });
});
