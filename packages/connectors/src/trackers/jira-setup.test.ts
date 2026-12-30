/** Reading a Jira project's setup for its mirror (VAN-3052): statuses with their class and types, boards with their columns, limits, and filters. */
import { describe, expect, test } from 'bun:test';
import { fixtureFetch, fixtureContext } from '../testing.ts';
import { JiraSourceSchema } from './jira.ts';
import { readJiraSetup } from './jira-setup.ts';
import { TrackerSetupSchema } from './setup.ts';

const dir = `${import.meta.dir}/fixtures`;
const config = JiraSourceSchema.parse({ url: 'https://example.atlassian.net', project: 'BCN', email: 'ada@example.com', token: 'https://vault.example.com/secrets/jira' });

/** Jira's setup routes; `refused` answers the project's statuses with that status, and `versions` its versions. */
export function setupRoutes(o: { refused?: number; versions?: number } = {}) {
  return [
    o.refused ? { match: /\/project\/BCN\/statuses$/, json: { errorMessages: ['no'] }, status: o.refused } : { match: /\/project\/BCN\/statuses$/, file: 'jira-project-statuses.json' },
    o.versions ? { match: /\/project\/BCN\/versions$/, json: { errorMessages: ['no'] }, status: o.versions } : { match: /\/project\/BCN\/versions$/, file: 'jira-project-versions.json' },
    { match: /\/agile\/1\.0\/board\?projectKeyOrId=BCN/, file: 'jira-boards.json' },
    ...[1, 2, 3, 4].map((id) => ({ match: new RegExp(`/agile/1\\.0/board/${id}/configuration$`), file: `jira-board-${id}-configuration.json` })),
    { match: /\/filter\/102$/, json: { errorMessages: ['The filter is private'] }, status: 403 },
    ...['100', '101', '103'].map((id) => ({ match: new RegExp(`/filter/${id}$`), file: `jira-filter-${id}.json` })),
  ];
}

describe('jira setup reader (VAN-3052)', () => {
  test('reads each status once with its class and the types that hold it, and each board with its columns, limits, and filter', async () => {
    const f = fixtureFetch(dir, setupRoutes());
    const extra = { read: [{ id: 'customfield_10050', name: 'Client Program', as: 'customfield_10050', type: 'option' }, { id: 'duedate', name: 'Due date', as: 'Due date', type: 'date' }], missing: [] };
    const setup = TrackerSetupSchema.parse(await readJiraSetup(fixtureContext(config, f.fetch, { 'https://vault.example.com/secrets/jira': 't' }), extra));
    expect(setup.statuses.map((s) => [s.name, s.class, s.types])).toEqual([
      ['Backlog', 'not-started', ['Task']],
      ['To Do', 'not-started', ['Task', 'Bug']],
      ['In Progress', 'in-progress', ['Task', 'Bug']],
      ['QA', 'in-progress', ['Task']],
      ['Waiting for Client', 'in-progress', ['Task']],
      ['Done', 'done', ['Task', 'Bug']],
      ['Canceled', 'done', ['Task']],
    ]);
    expect(setup.boards.map((b) => b.name)).toEqual(['BCN board', "Ada's BCN board", "Bob's BCN board", 'Client view']);
    expect(setup.boards[0]!.columns[2]).toEqual({ name: 'Doing', statuses: ['3', '10002'], max: 3 });
    expect(setup.boards[0]!.filter).toBe('project = BCN ORDER BY Rank ASC');
    expect(setup.boards[2]).toMatchObject({ unread: 'its filter could not be read: Jira answered 403' });
    expect(setup.boards[2]!.filter).toBeUndefined();
    expect(setup.boards[3]!.columns.at(-1)).toEqual({ name: 'Empty', statuses: [] });
    // The custom fields the run reads, by id and name, and no field Jira ships; no field list is read for them.
    expect(setup.fields).toEqual([{ id: 'customfield_10050', name: 'Client Program' }]);
    expect(f.calls.some((c) => c.url.endsWith('/rest/api/3/field'))).toBe(false);
    // Each version with its dates and what Jira says of it.
    expect(setup.versions).toEqual({
      list: [
        { id: '10200', name: '1.0', description: 'The first checkout.', start: '2026-01-05', date: '2026-02-02', released: true, archived: false },
        { id: '10201', name: '2.0', date: '2026-03-02', released: false, archived: false },
        { id: '10202', name: 'Old wallet', released: false, archived: true },
      ],
    });
  });

  test('versions Jira refuses are said, and the workflow and boards still come across', async () => {
    const f = fixtureFetch(dir, setupRoutes({ versions: 403 }));
    const setup = await readJiraSetup(fixtureContext(config, f.fetch, { 'https://vault.example.com/secrets/jira': 't' }));
    expect(setup.versions).toEqual({ list: [], unread: 'they could not be read: Jira answered 403' });
    expect([setup.statuses.length, setup.boards.length]).toEqual([7, 4]);
  });
});
