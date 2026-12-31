import { expect, test } from 'bun:test';
import type { FetchLike } from '../connector.ts';
import { drain, fixtureContext } from '../testing.ts';
import { attachmentUrl, youtrackReader, YoutrackSourceSchema } from './youtrack.ts';

const recorded = (await Bun.file(`${import.meta.dir}/fixtures/youtrack.json`).json()) as Record<string, unknown>;

/** Answers from the recorded instance by path and page; a list it holds nothing for is empty. */
function instance() {
  const calls: { url: string; authorization: string | undefined }[] = [];
  const fetch: FetchLike = async (input, init) => {
    const u = new URL(String(input));
    calls.push({ url: u.toString(), authorization: (init?.headers as Record<string, string> | undefined)?.['authorization'] });
    const page = u.searchParams.has('$top') ? `?$top=${u.searchParams.get('$top')}&$skip=${u.searchParams.get('$skip')}` : '';
    const hit = recorded[`${u.pathname}${page}`];
    if (typeof hit === 'string') return new Response(hit);
    return Response.json(hit ?? []);
  };
  return { fetch, calls };
}

const source = YoutrackSourceSchema.parse({ url: 'https://tracker.example.com', project: 'BCN', token: '/home/ada/youtrack.token', pageSize: 2 });

test('YouTrack is read with its token page by page: typed fields, links both ways, comments, attachments, and keys an issue had before', async () => {
  // finds the project by short name, reads its issues page by page, and signs every call with the token
  {
    const yt = instance();
    const tickets = await drain(youtrackReader.read(fixtureContext(source, yt.fetch, { '/home/ada/youtrack.token': 'test-token' })));
    expect(tickets.map((t) => t.key)).toEqual(['BCN-1', 'BCN-2', 'BCN-3']);
    expect(yt.calls.every((c) => c.authorization === 'Bearer test-token')).toBe(true);
    expect(yt.calls.some((c) => c.url.includes('/api/admin/projects/0-9/issues') && /skip=2/.test(c.url))).toBe(true);
  }
  // types each custom field, keeps times as ISO, and marks the accounts YouTrack acts as
  {
    const [epic, task, bug] = await drain(youtrackReader.read(fixtureContext(source, instance().fetch, { '/home/ada/youtrack.token': 't' })));
    expect(epic!.fields).toEqual({
      Type: { type: 'choice', values: ['Epic'] },
      State: { type: 'choice', values: ['In Progress'] },
      Priority: { type: 'choice', values: ['Major'] },
      Assignee: { type: 'people', people: [{ login: 'ada', email: 'ada@example.com', name: 'Ada Example' }] },
      'Start Date': { type: 'date', date: '2026-01-01' },
    });
    expect(task!.fields['Estimation']).toEqual({ type: 'period', minutes: 960 });
    expect(task!.fields['Due Date']).toEqual({ type: 'date', date: '2026-02-01' });
    expect(task!.fields['Story points']).toEqual({ type: 'number', value: 3 });
    expect(task!.resolved).toBe('2026-02-01T00:00:00.000Z');
    expect(task!.created).toBe('2026-01-02T00:00:00.000Z');
    expect(bug!.body).toBe('');
    expect(bug!.reporter).toEqual({ login: 'custom_fields_user_4242', name: 'system', system: true });
    expect(bug!.fields['Assignee']).toBeUndefined();
  }
  // reads links from each side, comments with their authors, attachments, and the keys an issue had before it moved
  {
    const [epic, task, bug] = await drain(youtrackReader.read(fixtureContext(source, instance().fetch, { '/home/ada/youtrack.token': 't' })));
    expect(epic!.links).toEqual([{ type: 'parent-for', key: 'BCN-2' }]);
    expect(task!.links).toEqual([{ type: 'subtask-of', key: 'BCN-1' }, { type: 'depends-on', key: 'CMT-7' }, { type: 'relates', key: 'BCN-3' }]);
    expect(bug!.links).toEqual([{ type: 'subtask-of', key: 'CMT-9' }, { type: 'relates', key: 'BCN-2' }]);
    expect(task!.comments).toEqual([
      { id: '4-1', author: { login: 'ada', email: 'ada@example.com', name: 'Ada Example' }, at: '2026-01-03T00:00:00.000Z', text: 'Looks good.', audience: 'public' },
      { id: '4-2', author: { login: 'login_change_handler_1001', name: 'system', system: true }, at: '2026-01-04T00:00:00.000Z', text: 'Moved from CMT.', audience: 'team' },
      // YouTrack does not say who may read this one, so the reader never guesses.
      { id: '4-4', author: { login: 'bob' }, at: '2026-01-05T00:00:00.000Z', text: 'Hidden from this token.' },
    ]);
    expect(task!.attachments).toEqual([{ id: '5-1', name: 'form.png', url: 'https://tracker.example.com/api/files/5-1?sign=test', size: 4, contentType: 'image/png' }]);
    expect(task!.formerKeys).toEqual(['CMT-3', 'OPS-5']);
    expect(task!.url).toBe('https://tracker.example.com/issue/BCN-2');
  }
  // downloads an attachment with the same token, and finds a file under an instance that lives on a path
  {
    const yt = instance();
    const ctx = fixtureContext(source, yt.fetch, { '/home/ada/youtrack.token': 'test-token' });
    const bytes = await youtrackReader.download(ctx, { id: '5-1', name: 'form.png', url: 'https://tracker.example.com/api/files/5-1?sign=test' });
    expect(await new Response(bytes).text()).toBe('PNG!');
    expect(yt.calls[0]!.authorization).toBe('Bearer test-token');
    expect(attachmentUrl('https://example.com/youtrack', '/youtrack/api/files/1')).toBe('https://example.com/youtrack/api/files/1');
    expect(attachmentUrl('https://example.com/youtrack/', '/api/files/1')).toBe('https://example.com/youtrack/api/files/1');
  }
});

