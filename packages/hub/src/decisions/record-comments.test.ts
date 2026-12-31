/** Records take the same comments documents take, with replies and mentions, through the API, MCP, and the record's page (VAN-3022). */
import { describe, expect, test } from 'bun:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { patch } from '../text/change.ts';
import { grant, seeded } from './test-kit.ts';

interface Said {
  readonly id: string;
  readonly replyTo: string | null;
  readonly recordId?: string;
  readonly documentId: string | null;
  readonly mentions: string[];
}

async function hub() {
  const s = await seeded();
  const reader = await s.t.bearer('reader');
  await s.t.ctx.db.query("update users set display_name = 'Reader Example' where id = $1", [reader.principal.userId]);
  await grant(s.t, s.ws.id, reader.principal.userId, 'viewer');
  const outsider = await s.t.bearer('outsider');
  const other = await s.t.bearer('other');
  await grant(s.t, s.ws.id, other.principal.userId, 'viewer');
  const record = await s.create();
  const say = (body: Record<string, unknown>, headers = s.me.headers) => s.t.json(`/api/v1/decisions/${record.ref}/comments`, { method: 'POST', headers, body: JSON.stringify(body) });
  return { ...s, reader, outsider, other, record, say };
}

describe('comments on a record', () => {
  test('a reader comments, a reply joins its thread, and a mention tells the person it names', async () => {
    const s = await hub();
    const first = await s.say({ text: `What about <@${s.reader.principal.userId}>?` });
    expect(first.status).toBe(201);
    const root = first.body as unknown as Said;
    expect(root.recordId).toBe(s.record.id);
    expect(root.documentId).toBeNull();
    expect(root.mentions).toEqual([s.reader.principal.userId]);
    const told = await s.t.ctx.db.query<{ user_id: string; title: string }>("select user_id, title from notifications where kind = 'mention'");
    expect(told.map((x) => x.user_id)).toEqual([s.reader.principal.userId]);
    expect(told[0]!.title).toContain(`mentioned you in ${s.record.ref} ${s.record.title}`);

    const reply = (await s.say({ text: 'It holds.', replyTo: root.id }, s.reader.headers)).body as unknown as Said;
    expect(reply.replyTo).toBe(root.id);
    // A reply to a reply joins the same thread.
    const again = (await s.say({ text: 'Agreed.', replyTo: reply.id })).body as unknown as Said;
    expect(again.replyTo).toBe(root.id);

    const listed = (await s.t.json(`/api/v1/decisions/${s.record.ref}/comments`, { headers: s.reader.headers })).body['comments'] as Said[];
    expect(listed.map((c) => c.replyTo)).toEqual([null, root.id, root.id]);
    const mentions = (await s.t.json('/api/v1/me/mentions', { headers: s.reader.headers })).body['mentions'] as { record: string | null; document: string | null; link: string }[];
    expect(mentions.map((m) => [m.record, m.document])).toEqual([[s.record.ref, null]]);
    expect(mentions[0]!.link).toEndWith(`/w/${s.ws.slug}/decisions/${s.record.ref}#note-${root.id}`);
  });

  test('refuses a view or boxes, a mention of someone who cannot read it, a reply to a comment elsewhere, and a reader who cannot open it', async () => {
    const s = await hub();
    expect((await s.say({ text: 'x', view: 'context' })).status).toBe(400);
    expect((await s.say({ text: `<@${s.outsider.principal.userId}>` })).status).toBe(400);
    expect((await s.say({ text: 'x', replyTo: 'nope' })).status).toBe(400);
    expect((await s.say({ text: 'x' }, s.outsider.headers)).status).toBe(403);
    expect((await s.t.ctx.db.query('select id from comments')).length).toBe(0);
  });

  test('only its writer edits, anyone who reads it settles it, and one answered by another goes only by an author of the space', async () => {
    const s = await hub();
    const c = (await s.say({ text: 'Typo in Context' }, s.reader.headers)).body as unknown as Said;
    const at = `/api/v1/decisions/${s.record.ref}/comments/${c.id}`;
    expect((await s.t.json(at, { method: 'PATCH', headers: s.other.headers, body: JSON.stringify({ text: 'mine now' }) })).status).toBe(403);
    expect((await s.t.json(at, { method: 'PATCH', headers: s.reader.headers, body: JSON.stringify({ text: 'Typo in Decision' }) })).status).toBe(200);
    // Its answer is settled with it, and opening it again drops what came of it.
    const answer = (await s.say({ text: 'Fixed.', replyTo: c.id })).body as unknown as Said;
    const settled = (await s.t.json(`/api/v1/decisions/${s.record.ref}/comments/${answer.id}/resolve`, { method: 'POST', headers: s.me.headers, body: JSON.stringify({ note: 'The Decision reads right now.' }) })).body;
    expect([settled['id'], settled['settled']]).toEqual([c.id, 'The Decision reads right now.']);
    // Whoever follows the record hears of the note, and its writer hears the answer and what came of it.
    const news = await s.t.ctx.db.query<{ user_id: string; title: string }>("select user_id, title from notifications where kind = 'note' order by created_at");
    const on = `${s.record.ref} ${s.record.title}`;
    expect(news.map((n) => [n.user_id, n.title.replace(/^.*?(?=wrote|answered|settled)/, '')])).toEqual([[s.me.principal.userId, `wrote a note on ${on}`], [s.reader.principal.userId, `answered a note on ${on}`], [s.reader.principal.userId, `settled your note on ${on}`]]);
    expect(((await s.t.json(`/api/v1/decisions/${s.record.ref}/comments?open=true`, { headers: s.me.headers })).body['comments'] as Said[]).length).toBe(0);
    const again = (await s.t.json(`${at}/resolve`, { method: 'POST', headers: s.reader.headers, body: JSON.stringify({ resolved: false }) })).body;
    expect(again['settled']).toBeUndefined();
    expect((await s.t.app.request(at, { method: 'DELETE', headers: s.reader.headers })).status).toBe(403);
    expect((await s.t.app.request(at, { method: 'DELETE', headers: s.me.headers })).status).toBe(204);
    const alone = (await s.say({ text: 'Never mind' }, s.reader.headers)).body as unknown as Said;
    expect((await s.t.app.request(`/api/v1/decisions/${s.record.ref}/comments/${alone.id}`, { method: 'DELETE', headers: s.reader.headers })).status).toBe(204);
  });

  test('a comment on a passage of a record that a rewording leaves behind, or that hides that its words are gone', async () => {
    const s = await hub();
    const passage = { kind: 'passage', text: 'writes orders', start: 0, end: 13, prefix: 'Only the Shop API ', suffix: '.' };
    const c = await s.say({ text: 'Refunds too?', anchor: passage }, s.reader.headers);
    expect(c.body).toMatchObject({ place: 'found' });
    const list = async () => ((await s.t.json(`/api/v1/decisions/${s.record.ref}/comments`, { headers: s.me.headers })).body['comments'] as { place: string; anchor: { text: string } }[])[0]!;
    const change = async (old: string, next: string) => expect((await patch(s.t.ctx, s.me.principal, [{ address: s.record.ref, old, new: next }], { surface: 'api' }))[0]).toMatchObject({ status: 'saved' });
    await change('Two apps wrote to the orders store.', 'Two apps wrote to the orders store, and drifted.');
    expect((await list()).place).toBe('found');
    await change('Only the Shop API writes orders.', 'Only the Shop API takes orders.');
    expect(await list()).toMatchObject({ place: 'changed', anchor: { text: 'writes orders' } });
  });

  test('agents comment on a record, reply, and read through the review tools', async () => {
    const s = await hub();
    const transport = new StreamableHTTPClientTransport(new URL('http://hub.test/mcp'), { fetch: (input, init) => Promise.resolve(s.t.app.request(String(input), init)), requestInit: { headers: s.me.headers } });
    const client = new Client({ name: 'test', version: '0' });
    await client.connect(transport);
    const call = async (name: string, args: Record<string, unknown>): Promise<string> => ((await client.callTool({ name, arguments: args })).content as { text: string }[])[0]!.text;
    expect(await call('vantage_people', { record: s.record.ref })).toContain(`<@${s.reader.principal.userId}>  Reader Example`);
    const added = await call('vantage_comment', { record: s.record.ref, text: `Check this, <@${s.reader.principal.userId}>` });
    expect(added).toMatch(/^comment \S+ added; told 1 mentioned person$/);
    const id = added.split(' ')[1]!;
    expect(await call('vantage_comment', { record: s.record.ref, text: 'Checked.', reply_to: id })).toMatch(/^comment \S+ added$/);
    const listed = await call('vantage_comments', { record: s.record.ref });
    expect(listed).toContain(`${id}  open  by`);
    expect(listed).toContain(`reply-to=${id}`);
    expect(listed).toContain('Check this, @Reader Example');
    expect(listed).not.toContain('view=');
    expect(await call('vantage_comment', { record: s.record.ref, workspace: s.ws.slug, document: 'x', text: 'x' })).toContain('not both');
    // An agent quotes a passage and proposes an edit; a person accepts it, never the agent.
    expect(await call('vantage_comment', { record: s.record.ref, text: 'x', quote: 'words it never had' })).toContain('not in the text');
    const quoted = (await call('vantage_comment', { record: s.record.ref, text: 'One more word.', quote: 'Two apps wrote', edit: { old: 'Two apps wrote', new: 'Two old apps wrote' } })).split(' ')[1]!;
    const seen = await call('vantage_comments', { record: s.record.ref });
    expect(seen).toContain('on "Two apps wrote"');
    expect(seen).toContain('waiting for a yes: "Two apps wrote" -> "Two old apps wrote"');
    const accept = (headers: Record<string, string>) => s.t.json(`/api/v1/decisions/${s.record.ref}/comments/${quoted}/edit`, { method: 'POST', headers, body: JSON.stringify({ accept: true }) });
    expect((await accept(s.me.headers)).status).toBe(403);
    const ruled = await accept((await s.t.bearer('author')).headers);
    expect(ruled).toMatchObject({ status: 200 });
    expect(await call('vantage_comments', { record: s.record.ref, include_resolved: true })).toContain('settled: The edit was accepted');
    expect(await call('vantage_resolve_comment', { record: s.record.ref, comment: id })).toBe(`comment ${id} settled`);
    await client.close();
  });
});
