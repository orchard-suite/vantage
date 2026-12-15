import { expect, test } from 'bun:test';
import { drain, fixtureFetch, fixtureContext } from '../testing.ts';
import { adfText, jiraReader, JiraSourceSchema } from './jira.ts';
import { extraValue, resolveFields } from './jira-fields.ts';
import { mappedFields } from './ticket.ts';

const dir = `${import.meta.dir}/fixtures`;

/** A site's field list: system fields and custom ones, two of which share a name. */
const SITE_FIELDS = JSON.parse(await Bun.file(`${dir}/jira-fields.json`).text()) as Parameters<typeof resolveFields>[0];

/** The custom values BCN-1 holds, by field id. */
const CUSTOM_VALUES = {
  customfield_10042: '4417, 4418',
  customfield_10050: { self: 'x', id: '1', value: 'Beacon Rewards' },
  customfield_10051: [{ value: 'North' }, { value: 'West' }],
  customfield_10016: 5,
  customfield_10060: '2026-04-01',
  customfield_10061: '2026-03-15T14:30:00.000-0600',
  customfield_10070: { accountId: 'acct-bob', displayName: 'Bob' },
  customfield_10090: null,
};

const search = JSON.parse(await Bun.file(`${dir}/jira-search.json`).text()) as { issues: { fields: Record<string, unknown> }[] };
search.issues[0]!.fields = { ...search.issues[0]!.fields, ...CUSTOM_VALUES };

function site() {
  return fixtureFetch(dir, [
    { match: /\/rest\/api\/3\/field$/, file: 'jira-fields.json' },
    { match: /\/search\/jql$/, json: search },
    { match: /\/comment\?startAt=1/, json: { comments: [] } },
  ]);
}

const source = JiraSourceSchema.parse({ url: 'https://example.atlassian.net', project: 'BCN', email: 'ada@example.com', token: '/home/ada/jira.token' });

test('a Jira field resolves by name, any case, or id, and one the site lacks or several share is said back', () => {
  // a name resolves by its display name, any case, or by its id; one the site lacks, or several fields share, is said back
  {
    const got = resolveFields(SITE_FIELDS, ['Project Number', 'client program', 'customfield_10016', 'Resolution', 'Project Numbr', 'Team']);
    expect(got.read).toEqual([
      { id: 'customfield_10042', name: 'Project Number', as: 'Project Number', type: 'string' },
      { id: 'customfield_10050', name: 'Client Program', as: 'client program', type: 'option' },
      { id: 'customfield_10016', name: 'Story Points', as: 'customfield_10016', type: 'number' },
      { id: 'resolution', name: 'Resolution', as: 'Resolution', type: 'resolution' },
    ]);
    expect(got.missing).toEqual(['Project Numbr: the site has no such field', 'Team: 2 fields share this name (customfield_10080, customfield_10081); name one by its id']);
  }
  // custom reads every custom field, under its name, or its id where several share one
  {
    const got = resolveFields(SITE_FIELDS, 'custom');
    expect(got.read.map((x) => x.as)).toEqual(['Project Number', 'Client Program', 'Regions', 'Story Points', 'Launch', 'Signed Off', 'Reviewer', 'customfield_10080', 'customfield_10081', 'Empty']);
    expect(got.missing).toEqual([]);
  }
});

test('Jira fields are asked for exactly, read once, and each value takes the ticket shape its mapping places', async () => {
  // each value takes the ticket shape by what it holds
  {
    const v = (raw: unknown, type?: string) => extraValue(raw, type, adfText);
    expect(v('4417, 4418', 'string')).toEqual({ type: 'text', value: '4417, 4418' });
    expect(v(['4417', '4418'], 'array')).toEqual({ type: 'choice', values: ['4417', '4418'] });
    expect(v({ value: 'Beacon Rewards' }, 'option')).toEqual({ type: 'choice', values: ['Beacon Rewards'] });
    expect(v({ value: 'EMEA', child: { value: 'France' } }, 'option-with-child')).toEqual({ type: 'choice', values: ['EMEA / France'] });
    expect(v([{ value: 'North' }, { value: 'West' }], 'array')).toEqual({ type: 'choice', values: ['North', 'West'] });
    expect(v(3.5, 'number')).toEqual({ type: 'number', value: 3.5 });
    expect(v('2026-04-01', 'date')).toEqual({ type: 'date', date: '2026-04-01' });
    expect(v('2026-03-15T14:30:00.000-0600', 'datetime')).toEqual({ type: 'date', date: '2026-03-15' });
    expect(v({ accountId: 'acct-bob', displayName: 'Bob' }, 'user')).toEqual({ type: 'people', people: [{ login: 'acct-bob', name: 'Bob' }] });
    expect(v([{ accountId: 'a1' }, { accountId: 'a2', emailAddress: 'eve@example.com' }], 'array')).toEqual({ type: 'people', people: [{ login: 'a1' }, { login: 'a2', email: 'eve@example.com' }] });
    expect(v([{ id: 1, name: 'Sprint 4' }], 'array')).toEqual({ type: 'choice', values: ['Sprint 4'] });
    expect(v({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Why' }] }] }, 'any')).toEqual({ type: 'text', value: 'Why' });
    expect(v(null, 'string')).toBeUndefined();
    expect(v([], 'array')).toBeUndefined();
    expect(v('   ', 'string')).toBeUndefined();
  }
  // the reader reads the field list once and asks its search for exactly the named fields, carrying each value under its name
  {
    const f = site();
    const named = jiraReader.withFields!(source, ['Status', 'Project Number', 'Client Program', 'Regions', 'Story Points', 'Launch', 'Signed Off', 'Reviewer', 'Empty']);
    const [epic, story] = await drain(jiraReader.read(fixtureContext(named, f.fetch, { '/home/ada/jira.token': 't' })));
    expect(f.calls.filter((c) => c.url.endsWith('/rest/api/3/field')).length).toBe(1);
    const asked = JSON.parse(f.calls.find((c) => c.url.endsWith('/search/jql'))!.body!).fields as string[];
    expect(asked.filter((x) => x.startsWith('customfield_'))).toEqual(['customfield_10042', 'customfield_10050', 'customfield_10051', 'customfield_10016', 'customfield_10060', 'customfield_10061', 'customfield_10070', 'customfield_10090']);
    expect(epic!.fields).toMatchObject({
      'Project Number': { type: 'text', value: '4417, 4418' },
      'Client Program': { type: 'choice', values: ['Beacon Rewards'] },
      Regions: { type: 'choice', values: ['North', 'West'] },
      'Story Points': { type: 'number', value: 5 },
      Launch: { type: 'date', date: '2026-04-01' },
      'Signed Off': { type: 'date', date: '2026-03-15' },
      Reviewer: { type: 'people', people: [{ login: 'acct-bob', name: 'Bob' }] },
    });
    expect(epic!.fields).not.toHaveProperty('Empty');
    expect(Object.keys(story!.fields).filter((k) => k === 'Project Number')).toEqual([]);
  }
  // a source that names no field beyond the usual ones reads no field list
  {
    const f = site();
    await drain(jiraReader.read(fixtureContext(jiraReader.withFields!(source, ['Status', 'Labels']), f.fetch, { '/home/ada/jira.token': 't' })));
    expect(f.calls.some((c) => c.url.endsWith('/rest/api/3/field'))).toBe(false);
  }
  // a mapping places its type, state, owner, holder, and every label and scope field it does not leave out
  {
    expect(mappedFields({ type: 'Issue Type', state: 'Status', owner: 'Assignee', holder: 'Reviewer', labels: { 'Project Number': { label: 'project_number' }, 'Client Program': null, Region: { scope: {} }, Status: null } })).toEqual(['Issue Type', 'Status', 'Assignee', 'Reviewer', 'Project Number', 'Region']);
  }
});

