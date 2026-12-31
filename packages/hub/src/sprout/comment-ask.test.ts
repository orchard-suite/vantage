import { describe, expect, test } from 'bun:test';
import { placeChats } from './testing.ts';
import { bare, SAMPLE_YAML } from '../testing.ts';
import { DEFAULT_ORG } from '../auth/authenticate.ts';
import { postComment } from '../mentions.ts';
import { postShared } from '../page-comments/post.ts';
import { HOSTED_RUN } from '../auth/principal.ts';
import { CALLS_SPROUT } from './comment-ask.ts';
import type { EventBody } from './contract.ts';

const ON = { AI_KEY_KIND: 'claude-subscription', AI_API_KEY: 'test-token', AI_MODEL: 'claude-test' };

/** A hub with a document Ada can comment on; `on` gives her chats a place, so Sprout is on for her. */
async function seeded(on = true) {
  const t = await bare(on ? { env: ON } : {});
  if (on) await placeChats(t.ctx);
  const ada = await t.bearer('ada');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string; id: string }[])[0]!;
  const doc = (await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: SAMPLE_YAML }) })).body['document'] as { id: string; slug: string; name: string };
  const conversations = async () => t.ctx.db.query<{ id: string; user_id: string }>('select id, user_id from sprout_conversations');
  const events = async (id: string) => (await t.ctx.db.query<{ body: EventBody }>('select body from sprout_events where conversation_id = $1 order by seq', [id])).map((r) => r.body);
  return { t, ada, ws, doc, conversations, events, base: `/api/v1/workspaces/${ws.slug}/documents/${doc.slug}` };
}

describe('@Sprout in a comment', () => {
  test('names Sprout only as a word of its own', () => {
    for (const yes of ['@Sprout what writes here?', 'Hey @sprout, look', '(@SPROUT)']) expect([yes, CALLS_SPROUT.test(yes)]).toEqual([yes, true]);
    for (const no of ['sprout@example.com', '<@sprout>', '@sprouted', '@sprout.example.com', 'no call here']) expect([no, CALLS_SPROUT.test(no)]).toEqual([no, false]);
  });

  test("opens a conversation for the comment's author, about the comment, with its words sent", async () => {
    const { t, ada, base, conversations, events, ws, doc } = await seeded();
    const made = await t.json(`${base}/comments`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ text: '@Sprout what does the API write to?', view: 'context' }) });
    expect(made.status).toBe(201);
    const [c] = await conversations();
    expect(c?.user_id).toBe(ada.principal.userId);
    const [about, queued] = await events(c!.id);
    const comment = made.body as { id: string };
    expect(about).toMatchObject({ kind: 'about', about: { title: `a comment on ${doc.name}`, href: expect.stringContaining(`/w/${ws.slug}/${doc.slug}#context`) } });
    expect(about?.kind === 'about' && about.about.text).toContain(`vantage_comment with workspace: ${ws.slug}, document: ${doc.slug}, reply_to: ${comment.id}`);
    expect(queued).toMatchObject({ kind: 'queued', text: '@Sprout what does the API write to?' });
    // Its thread says an answer comes, then that Sprout stopped with none; only the one who asked gets the chat.
    const sam = await t.bearer('sam');
    await t.ctx.db.query("insert into grants (id, org_id, workspace_id, role, subject_kind, subject_id) values ('g-sam', $1, $2, 'viewer', 'user', $3)", [DEFAULT_ORG, ws.id, sam.principal.userId]);
    const stands = async (who: typeof ada) => ((await t.json(`${base}/comments`, { headers: who.headers })).body['comments'] as { sprout?: unknown }[])[0]!.sprout;
    expect(await stands(ada)).toEqual({ coming: true, chat: `/sprout/${c!.id}` });
    const row = async (who: typeof ada) => ((await t.json(`/api/v1/documents/${doc.id}/comments`, { headers: who.headers })).body['notes'] as unknown[])[0];
    expect(await row(sam)).toMatchObject({ sub: 'Sprout is reading it', yours: false, sprout: true });
    await t.ctx.db.query("update sprout_queue set state = 'done' where conversation_id = $1", [c!.id]);
    await t.ctx.db.query("update sprout_conversation_rows set state = 'done' where id = $1", [c!.id]);
    expect(await stands(sam)).toEqual({ coming: false });
    expect(await row(ada)).toMatchObject({ sub: 'Sprout stopped without an answer', yours: true, chat: `/sprout/${c!.id}` });
    expect(await row(sam)).not.toHaveProperty('chat');
    // What that chat posts is signed Sprout, on whichever machine it runs.
    const agent = { id: 'agt_ada', label: 'claude-code on studio-mac' };
    const scope = { workspace: ws, document: doc };
    const { comment: reply } = await postShared(t.ctx, { ...ada.principal, agent, run: `${HOSTED_RUN}${c!.id}` }, { orgId: DEFAULT_ORG, userId: ada.principal.userId, who: ada.principal.userId, surface: 'mcp', agent: agent.id }, scope, { text: 'The Orders DB.', replyTo: comment.id });
    expect(reply.agent).toBe('sprout');
    await t.ctx.db.close();
  });

  test("calls nothing when Sprout's own answer names it, when no one calls it, or when Sprout is off on the hub", async () => {
    const { t, ada, base, conversations, ws, doc } = await seeded();
    await t.json(`${base}/comments`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ text: 'Plain words', view: 'context' }) });
    const answer = await postComment(t.ctx, { orgId: DEFAULT_ORG, userId: ada.principal.userId, who: ada.principal.userId, surface: 'mcp', agent: 'sprout' }, { workspace: ws, document: doc }, { text: 'As @Sprout I read the view.', viewId: 'context' });
    expect(answer.comment.agent).toBe('sprout');
    expect(await conversations()).toEqual([]);
    const listed = (await t.json(`${base}/comments`, { headers: ada.headers })).body['comments'] as { text: string; agent?: string }[];
    expect(listed.find((c) => c.text.startsWith('As'))?.agent).toBe('sprout');
    await t.ctx.db.close();
    const off = await seeded(false);
    await off.t.json(`${off.base}/comments`, { method: 'POST', headers: off.ada.headers, body: JSON.stringify({ text: '@Sprout hello', view: 'context' }) });
    expect(await off.conversations()).toEqual([]);
    await off.t.ctx.db.close();
  });
});
