import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { fixtureFetch, fixtureContext } from '../testing.ts';
import { JiraSourceSchema, walkJiraKeys } from './jira.ts';

const dir = `${import.meta.dir}/fixtures`;
const search = JSON.parse(readFileSync(`${dir}/jira-search.json`, 'utf8')) as { issues: { key: string; fields: Record<string, unknown> }[] };
const source = JiraSourceSchema.parse({ url: 'https://example.atlassian.net', project: 'BCN', email: 'ada@example.com', token: '/home/ada/jira.token' });
const h = { authorization: 'Basic x' };

test('an archived Jira project is walked key by key, skipping deleted and moved keys, stopping after the gap or on a real error', async () => {
  // walks an archived project key by key: keeps its own issues, skips deleted and moved keys, and stops after the gap
  {
    // BCN-1 and BCN-2 are there, BCN-3 was deleted, BCN-4 moved to CMT-9, BCN-5 is there; nothing after.
    const issue = (key: string, as = key): { match: RegExp; json: unknown } => ({ match: new RegExp(`/issue/${key}\\?fields=`), json: { ...search.issues.find((i) => i.key === key) ?? search.issues[0]!, key: as } });
    const f = fixtureFetch(dir, [issue('BCN-1'), issue('BCN-2'), issue('BCN-4', 'CMT-9'), issue('BCN-5'), { match: /\/issue\/BCN-[15]\/comment\?startAt=1/, json: { comments: [] } }]);
    const walk = await walkJiraKeys(fixtureContext(source, f.fetch), h, { gap: 20 });
    expect(walk.tickets.map((t) => t.key)).toEqual(['BCN-1', 'BCN-2', 'BCN-5']);
    expect(walk.tickets[0]!.url).toBe('https://example.atlassian.net/browse/BCN-1');
    expect({ last: walk.last, missing: walk.missing, moved: walk.moved }).toEqual({ last: 5, missing: 1, moved: 1 });
    expect(walk.stoppedAt).toBeGreaterThanOrEqual(25);
    // It only reads: every call is a GET of one issue or its comments.
    expect(f.calls.every((c) => c.method === 'GET' && /\/rest\/api\/3\/issue\//.test(c.url))).toBe(true);
  }
  // an error that is not a missing issue stops the walk
  {
    const f = fixtureFetch(dir, [{ match: /\/issue\//, status: 401, json: { errorMessages: ['no'] } }]);
    await expect(walkJiraKeys(fixtureContext(source, f.fetch), h, { gap: 20 })).rejects.toThrow('401');
  }
});

