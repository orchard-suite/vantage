/**
 * Editing and retracting a note (VAN-3006): the note's author, the item's
 * owner, or the workspace's owner changes it through new events; anyone
 * else is refused. The history keeps the old words, and a retracted note
 * leaves the notes, the item page, and every count.
 */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import type { HttpError } from '../http.ts';
import { runAction } from '../mcp/item-tools.ts';
import { itemTalk } from '../web/item-notes.ts';
import { timelineOf } from '../web/item-timeline.ts';
import { findItem } from './access.ts';
import { history, notes } from './read.ts';
import { move, note, put } from './write.ts';
import { editNote, retractNote } from './note-fix.ts';
import { reopenNote, settleNote } from './note-thread.ts';
import { threadsOf, type TalkEvent } from './note-threads.ts';
import { NEXT_ROUND, type EventData } from './state.ts';

const WORK = `title: Shop work
kind: { prefix: SW, name: Shop work, base: work-item }
views: []
`;

const refusal = (run: Promise<unknown>): Promise<HttpError> => run.then(() => { throw new Error('not refused'); }, (e: unknown) => e as HttpError);

/** Ada owns the workspace, Bob owns ADA-1, Cy wrote its notes, and Dee only writes the workspace. */
const base = world(async (t) => {
  const [ada, bob, cy, dee] = [await t.bearer('ada'), await t.bearer('bob'), await t.bearer('cy'), await t.bearer('dee')];
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: WORK }) })).status).toBe(201);
  const wsId = (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [ws.slug]))[0]!.id;
  await t.ctx.db.query('update workspaces set owner_user_id = $2 where id = $1', [wsId, ada.principal.userId]);
  for (const [i, who] of [bob, cy, dee].entries()) await t.ctx.db.query("insert into grants (id, org_id, workspace_id, subject_kind, subject_id, role) values ($1, $2, $3, 'user', $4, 'author')", [`g${i}`, ada.principal.orgId, wsId, who.principal.userId]);
  await put(t.ctx, ada.principal, { kind: 'SW', title: 'Cache the prices', owner: 'bob@example.com' }, 'p1');
  await note(t.ctx, cy.principal, 'ADA-1', 'The cache waits for approval.', 'n1');
  await note(t.ctx, cy.principal, 'ADA-1', 'Correction: I was wrong above.', 'n2');
  const ids = async () => (await t.ctx.db.query<{ position: string }>("select e.position from item_events e join items i on i.id = e.item_id where i.key = 'ADA-1' and e.type = 'noted' order by e.position")).map((r) => Number(r.position));
  const [wrong, correction] = await ids();
  return { ada: ada.principal, bob: bob.principal, cy: cy.principal, dee: dee.principal, wrong: wrong!, correction: correction! };
});

async function seeded() {
  const t = await base();
  return { t, ...t.made };
}

describe('edit and retract a note (VAN-3006)', () => {
  test('every note in #notes shows its id', async () => {
    const { t, ada, wrong, correction } = await seeded();
    const n = await notes(t.ctx, await findItem(t.ctx, ada, 'ADA-1'));
    expect(n.lines[0]).toContain(`(note ${correction})`);
    expect(n.lines[1]).toContain(`(note ${wrong})`);
  });

  test("the author edits a note; #notes shows the new words, and the history keeps the old and who changed them", async () => {
    const { t, cy, ada, wrong } = await seeded();
    const r = await editNote(t.ctx, cy, 'ADA-1', { id: wrong, text: 'The cache is behind the API.' }, 'e1');
    expect(r.line).toBe(`edited note ${wrong} on ADA-1; its history keeps what it said before`);
    const f = await findItem(t.ctx, ada, 'ADA-1');
    const n = await notes(t.ctx, f);
    expect(n.lines[1]).toContain(`(note ${wrong}, edited)`);
    expect(n.lines[1]).toContain('The cache is behind the API.');
    expect(n.lines.join('\n')).not.toContain('waits for approval');
    const h = (await history(t.ctx, f)).lines.join('\n');
    expect(h).toContain(`edited note ${wrong}: The cache is behind the API. (it said: The cache waits for approval.)`);
    expect(h).toContain('added a note: The cache waits for approval.');
    expect((await editNote(t.ctx, cy, 'ADA-1', { id: wrong, text: 'The cache is behind the API.' }, 'e2')).status).toBe('unchanged');
  });

  test("the item's owner retracts a note: it leaves #notes, the page, and the count, and its history line stays", async () => {
    const { t, bob, ada, correction, wrong } = await seeded();
    expect((await findItem(t.ctx, ada, 'ADA-1')).item.notes).toBe(2);
    await retractNote(t.ctx, bob, 'ADA-1', { id: correction, reason: 'It talks about the conversation.' }, 'r1');
    const f = await findItem(t.ctx, ada, 'ADA-1');
    expect(f.item.notes).toBe(1);
    const n = await notes(t.ctx, f);
    expect(n.total).toBe(1);
    expect(n.lines).toHaveLength(1);
    expect(n.lines[0]).toContain(`(note ${wrong})`);
    const page = await timelineOf(t.ctx, f);
    const talk = await itemTalk(t.ctx, ada, f, page);
    expect(talk.threads.flatMap((x) => x.said.map((w) => w.text))).toEqual(['The cache waits for approval.']);
    expect(page.entries.find((e) => e.what === 'took a note back')?.text).toBe('It talks about the conversation.');
    expect((await history(t.ctx, f)).lines.join('\n')).toContain(`retracted note ${correction}: It talks about the conversation.`);
    // Once retracted, it is not retracted again and takes no edit.
    expect((await retractNote(t.ctx, bob, 'ADA-1', { id: correction }, 'r2')).status).toBe('unchanged');
    expect((await refusal(editNote(t.ctx, bob, 'ADA-1', { id: correction, text: 'Back' }, 'e1'))).status).toBe(409);
    expect((await findItem(t.ctx, ada, 'ADA-1')).item.notes).toBe(1);
  });

  test("a note a move carried is retracted out of #notes and the count, and the move stays", async () => {
    const { t, ada, bob } = await seeded();
    await move(t.ctx, bob, 'ADA-1', { to: 'doing', note: 'Waits on the API team.' }, 'm1');
    const moved = (await t.ctx.db.query<{ position: string }>("select e.position from item_events e join items i on i.id = e.item_id where i.key = 'ADA-1' and e.type = 'moved' order by e.position desc limit 1"))[0]!;
    expect((await findItem(t.ctx, ada, 'ADA-1')).item.notes).toBe(3);
    await retractNote(t.ctx, bob, 'ADA-1', { id: Number(moved.position) }, 'r1');
    const f = await findItem(t.ctx, ada, 'ADA-1');
    expect(f.item.notes).toBe(2);
    expect(f.item.state).toBe('doing');
    expect((await notes(t.ctx, f)).lines.join('\n')).not.toContain('Waits on the API team');
  });

  test("the space's owner may change any note, and a stranger is refused", async () => {
    const { t, ada, dee, wrong } = await seeded();
    const no = await refusal(editNote(t.ctx, dee, 'ADA-1', { id: wrong, text: 'Mine now.' }, 'e1'));
    expect(no.status).toBe(403);
    expect(no.message).toContain("only the note's author, ADA-1's owner, the owner of its kind's space, or a Platform admin may edit");
    expect((await refusal(retractNote(t.ctx, dee, 'ADA-1', { id: wrong }, 'r1'))).status).toBe(403);
    expect((await editNote(t.ctx, ada, 'ADA-1', { id: wrong, text: 'Fixed by the owner.' }, 'e2')).status).toBe('done');
    // The page offers the change only to people who may make it.
    const offered = async (p: typeof ada) => {
      const f = await findItem(t.ctx, p, 'ADA-1');
      return (await itemTalk(t.ctx, p, f, await timelineOf(t.ctx, f))).threads.flatMap((x) => x.said.map((w) => w.edit !== undefined));
    };
    expect(await offered(dee)).toEqual([false, false]);
    expect(await offered(ada)).toEqual([true, true]);
  });

  test('a note that is not on the item is refused with where to find the ids', async () => {
    const { t, cy } = await seeded();
    const no = await refusal(editNote(t.ctx, cy, 'ADA-1', { id: 999999, text: 'x' }, 'e1'));
    expect(no.status).toBe(404);
    expect(no.message).toContain('vantage_read ADA-1#notes');
  });

  test('vantage_item takes note_edit and note_retract, and the HTTP routes sit beside the notes', async () => {
    const { t, cy, wrong, correction } = await seeded();
    expect((await runAction(t.ctx, cy, { item: 'ADA-1', note_edit: { id: wrong, text: 'The cache is live.' } })).line).toContain(`edited note ${wrong}`);
    expect((await runAction(t.ctx, cy, { item: 'ADA-1', note_retract: { id: correction, reason: 'Not about the work.' } })).line).toContain(`retracted note ${correction}`);
    expect((await refusal(runAction(t.ctx, cy, { item: 'ADA-1', note: 'x', note_edit: { id: wrong, text: 'y' } }))).status).toBe(400);
    const bob = await t.bearer('bob');
    const edit = await t.json(`/api/v1/items/ADA-1/notes/${wrong}`, { method: 'PATCH', headers: { ...bob.headers, 'idempotency-key': 'h1' }, body: JSON.stringify({ text: 'The owner says it is live.' }) });
    expect(edit.status).toBe(200);
    const dee = await t.bearer('dee');
    const no = await t.json(`/api/v1/items/ADA-1/notes/${wrong}/retract`, { method: 'POST', headers: { ...dee.headers, 'idempotency-key': 'h2' }, body: JSON.stringify({ reason: 'x' }) });
    expect(no.status).toBe(403);
    const yes = await t.json(`/api/v1/items/ADA-1/notes/${wrong}/retract`, { method: 'POST', headers: { ...bob.headers, 'idempotency-key': 'h3' }, body: JSON.stringify({}) });
    expect(yes.status).toBe(200);
    expect((await findItem(t.ctx, cy, 'ADA-1')).item.notes).toBe(0);
  });

  test('a talk that loses its thread, a settled note that still reads open, or a report said twice', async () => {
    const { t, ada, bob, cy, dee, wrong } = await seeded();
    const rows = async (p = ada) => {
      const f = await findItem(t.ctx, p, 'ADA-1');
      const talk = await itemTalk(t.ctx, p, f, await timelineOf(t.ctx, f));
      return talk.threads.map((x) => ({ id: Number(x.id), said: x.said.map((w) => w.text), ...(x.waits ? { you: x.waits.you } : {}), ...(x.settled ? { came: x.settled.outcome } : {}) }));
    };
    const last = async () => Number((await t.ctx.db.query<{ position: string }>("select max(position) as position from item_events where type = 'noted'"))[0]!.position);
    // A note that names someone waits on them, on their page as theirs, until they answer. An answer to an answer joins the one thread.
    await note(t.ctx, cy, 'ADA-1', `Who warms the cache, <@${bob.userId}>?`, 'a1');
    const asked = await last();
    expect([(await rows(bob))[0], (await rows())[0]]).toMatchObject([{ id: asked, you: true }, { id: asked, you: false }]);
    await note(t.ctx, bob, 'ADA-1', 'The feed does.', 'a2', { replyTo: asked });
    await note(t.ctx, cy, 'ADA-1', 'Good.', 'a3', { replyTo: await last() });
    expect((await rows())[0]).toEqual({ id: asked, said: ['Who warms the cache, @bob?', 'The feed does.', 'Good.'] });
    // Settling any of it settles the whole, in one line, and opening it again takes the line away.
    expect((await settleNote(t.ctx, dee, 'ADA-1', { id: await last(), outcome: ' The feed warms\nthe cache. ' }, 's1')).line).toBe(`settled note ${asked} on ADA-1: The feed warms the cache.`);
    expect((await rows())[0]?.came).toBe('The feed warms the cache.');
    expect((await notes(t.ctx, await findItem(t.ctx, ada, 'ADA-1'))).lines.join('\n')).toContain('The feed warms the cache.');
    expect((await reopenNote(t.ctx, bob, 'ADA-1', { id: asked }, 's2')).status).toBe('done');
    expect((await rows())[0]?.came).toBeUndefined();
    expect((await refusal(settleNote(t.ctx, bob, 'ADA-1', { id: asked, outcome: ' ' }, 's3'))).status).toBe(400);
    // A newer note takes the place of its writer's old one, and nobody else's.
    expect((await refusal(note(t.ctx, dee, 'ADA-1', 'It is live.', 'r1', { replaces: wrong }))).status).toBe(403);
    await note(t.ctx, cy, 'ADA-1', 'The cache is live.', 'r2', { replaces: wrong });
    const said = (await rows()).flatMap((x) => x.said);
    expect([said.includes('The cache is live.'), said.includes('The cache waits for approval.')]).toEqual([true, false]);
    expect((await refusal(note(t.ctx, cy, 'ADA-1', 'x', 'r3', { replaces: wrong, replyTo: asked }))).status).toBe(400);
  });

  test('what one agent told another fills the notes a person reads, or is lost to the agent it was for', () => {
    const e = (position: number, data: EventData, agentId: string | null = 'g'): TalkEvent => ({ position, at: new Date(Date.UTC(2026, 2, 2, 9, position)).toISOString(), actorId: 'u', agentId, hub: false, data });
    const log = [e(1, { type: 'noted', text: 'Leave guests out.', to: 'run-a' }), e(2, { type: 'noted', text: 'Why?', to: 'run-a' }, null), e(3, { type: 'noted', text: 'Use the new day.', to: 'run-a' }), e(4, { type: 'noted', text: 'Which?', re: 3 }, null), e(5, { type: 'noted', text: 'Start with the mail.', to: NEXT_ROUND })];
    const roots = (events: readonly TalkEvent[], whole = false) => threadsOf(events, { whole }).map((t) => t.root);
    // A person's words to it, an answered one, and one no agent has read yet stay.
    expect(roots(log)).toEqual([2, 3, 5]);
    expect(roots([...log, e(6, { type: 'claimed', userId: 'u', until: '2026-03-02T10:00:00Z' })])).toEqual([2, 3]);
    expect(roots(log, true)).toEqual([1, 2, 3, 5]);
  });
});
