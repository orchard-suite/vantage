import { expect, test } from 'bun:test';
import type { FetchLike } from '../connector.ts';
import { drain, fixtureContext } from '../testing.ts';
import { githubIssuesReader, GithubIssuesSourceSchema, keyOfUrl } from './github.ts';

const recorded = (await Bun.file(`${import.meta.dir}/fixtures/github.json`).json()) as Record<string, unknown>;

/** Answers from the recorded repository; the first issues page names the second in its Link header. */
function forge() {
  const calls: { url: string; authorization: string | undefined }[] = [];
  const fetch: FetchLike = async (input, init) => {
    const u = new URL(String(input));
    calls.push({ url: u.toString(), authorization: (init?.headers as Record<string, string> | undefined)?.['authorization'] });
    const path = `${u.pathname}${u.search}`;
    const link = path === '/repos/acme/beacon/issues?state=all&per_page=100' ? { link: '<https://api.github.com/repos/acme/beacon/issues?state=all&per_page=100&page=2>; rel="next"' } : undefined;
    return Response.json(recorded[path] ?? [], link ? { headers: link } : {});
  };
  return { fetch, calls };
}

const source = GithubIssuesSourceSchema.parse({ repo: 'acme/beacon', token: '/home/ada/github.token' });

test('GitHub issues are read page by page with the token, without pull requests, with fields, closing time, and links both ways', async () => {
  // reads every issue page by page, leaves pull requests out, and signs with the token
  {
    const gh = forge();
    const tickets = await drain(githubIssuesReader.read(fixtureContext(source, gh.fetch, { '/home/ada/github.token': 'test-token' })));
    expect(tickets.map((t) => t.key)).toEqual(['acme/beacon#1', 'acme/beacon#2', 'acme/beacon#3']);
    expect(gh.calls.every((c) => c.authorization === 'Bearer test-token')).toBe(true);
  }
  // gives state, labels, assignees, milestone, and type as fields, and the closing time
  {
    const [epic, form, idea] = await drain(githubIssuesReader.read(fixtureContext(source, forge().fetch, { '/home/ada/github.token': 't' })));
    expect(epic!.fields).toEqual({
      State: { type: 'choice', values: ['open'] },
      Labels: { type: 'choice', values: ['priority: high', 'epic'] },
      Assignees: { type: 'people', people: [{ login: 'ada' }] },
      Milestone: { type: 'choice', values: ['Spring'] },
      Type: { type: 'choice', values: ['Feature'] },
    });
    expect(form!.fields['State']).toEqual({ type: 'choice', values: ['closed'] });
    expect(form!.resolved).toBe('2026-02-01T00:00:00.000Z');
    expect(idea!.fields['State']).toEqual({ type: 'choice', values: ['not planned'] });
    expect(idea!.reporter).toBeUndefined();
  }
  // reads sub-issues and blocked-by only where the summary says there are some, and gives each link from both sides
  {
    const gh = forge();
    const [epic, form, idea] = await drain(githubIssuesReader.read(fixtureContext(source, gh.fetch, { '/home/ada/github.token': 't' })));
    expect(epic!.links).toEqual([{ type: 'parent-for', key: 'acme/beacon#2' }]);
    expect(form!.links).toEqual([{ type: 'depends-on', key: 'acme/comet#7' }, { type: 'subtask-of', key: 'acme/beacon#1' }]);
    expect(idea!.links).toEqual([]);
    expect(gh.calls.filter((c) => /sub_issues|dependencies/.test(c.url)).length).toBe(2);
    expect(form!.comments).toEqual([{ id: '1001', author: { login: 'ada' }, at: '2026-01-03T00:00:00.000Z', text: 'Looks good.' }]);
    expect(keyOfUrl('https://api.github.com/repos/acme/comet/issues/9')).toBe('acme/comet#9');
  }
});

