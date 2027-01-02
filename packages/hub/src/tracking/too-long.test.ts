/** A refusal for text that is too long says how long the text was, so the retry cuts it to fit in one try. */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import type { HttpError } from '../http.ts';
import { leaseAct } from '../leases/verb.ts';
import { checkEntry, TIME_NOTE_MAX } from '../time/log.ts';
import { move, note, put } from './write.ts';
import { claim, finish } from './work.ts';
import { answerQuestion, ask, withdrawQuestion } from './questions.ts';
import { optionsOf, OPTION_MAX } from './ask-shape.ts';
import { editNote, retractNote } from './note-fix.ts';
import { tick } from './tick.ts';
import { holds } from './recheck.ts';
import { stamp } from './stamp.ts';
import { reshape } from './reshape.ts';
import { parseQuery, QUERY_MAX } from './query.ts';
import { HANDOUT_NAME_MAX, HANDOUT_WORDS_MAX } from './handout.ts';
import { EVIDENCE_MAX } from './criteria.ts';
import { parseProposal } from './proposal.ts';
import { RunReportSchema } from './live-run.ts';
import { LABEL_TEXT_MAX, NOTE_MAX, QUESTION_MAX, RUN_TEXT_MAX, TITLE_MAX, WRITTEN_TITLE_MAX } from './state.ts';

/** Choices of the chat's question shape, each with a line (VAN-3142). */
const choose = (...labels: string[]) => ({ header: 'A question', why: 'The work waits on it.', asks: 'choice' as const, choices: labels.map((label, i) => ({ label, line: `Pick ${label}.`, ...(i === 0 ? { pick: true, because: 'It is the safer path.' } : {}) })) });


const WORK = `title: Shop work
kind: { prefix: SW, name: Shop work, base: work-item, labels: [{ name: risk, type: text }] }
views: []
`;

const refusal = (run: Promise<unknown>): Promise<HttpError> => run.then(() => { throw new Error('not refused'); }, (e: unknown) => e as HttpError);
const thrown = (run: () => unknown): string => {
  try {
    run();
  } catch (e) {
    return (e as Error).message;
  }
  throw new Error('not refused');
};
const said = (n: number): string => 'w'.repeat(n);

const base = world(async (t) => {
  const me = await t.bearer('author');
  const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!;
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml: WORK }) })).status).toBe(201);
  const p = me.principal;
  await put(t.ctx, p, { kind: 'SW', title: 'Cache the prices', body: '## Done when\n\n- Prices load from the cache.\n' }, 'p1');
  return { me, p };
});

async function seeded() {
  const t = await base();
  const { me, p } = t.made;
  return { t, p, agent: { ...p, surface: 'mcp' as const }, headers: me.headers };
}

describe('a too-long title says its length', () => {
  test('a title past the stored limit, written or copied; a merely long one an agent writes is saved with a word that it runs long', async () => {
    const { t, p, agent } = await seeded();
    expect((await put(t.ctx, agent, { kind: 'SW', title: said(WRITTEN_TITLE_MAX + 15) }, 'w0')).line).toContain(`it is ${WRITTEN_TITLE_MAX + 15} characters; a title is at most ${WRITTEN_TITLE_MAX}`);
    const written = await refusal(put(t.ctx, agent, { kind: 'SW', title: said(TITLE_MAX + 1) }, 'w1'));
    expect(written.message).toStartWith(`this title is ${TITLE_MAX + 1} characters; a title is 1 to ${WRITTEN_TITLE_MAX} characters`);
    const copied = await refusal(put(t.ctx, p, { kind: 'SW', title: said(TITLE_MAX + 1), copied: true }, 'w2'));
    expect(copied.message).toBe(`this title is ${TITLE_MAX + 1} characters; a title is 1 to ${TITLE_MAX} characters`);
    expect((await refusal(put(t.ctx, p, { kind: 'SW', title: '  ' }, 'w3'))).message).toStartWith('a title is 1 to');
  });

  test('a new plan an agent starts like one', async () => {
    const { t, agent } = await seeded();
    expect((await refusal(stamp(t.ctx, agent, 'AUTH-1', { title: said(TITLE_MAX + 1) }, 's1'))).message).toContain(`this title is ${TITLE_MAX + 1} characters; a title is 1 to ${WRITTEN_TITLE_MAX}`);
  });

  test('a change a proposal makes', () => {
    const block = (title: string) => `\`\`\`proposal\nreason: Two pieces of work.\nchanges:\n  - { id: c1, do: create, kind: SW, title: ${title} }\n\`\`\``;
    expect(thrown(() => parseProposal(block(said(TITLE_MAX + 4))))).toContain(`changes.0.title this title is ${TITLE_MAX + 4} characters; a title is 1 to ${WRITTEN_TITLE_MAX}`);
    const note = `\`\`\`proposal\nreason: Gone.\nchanges:\n  - { id: c1, do: drop, item: AUTH-1, note: ${said(4_001)} }\n\`\`\``;
    expect(thrown(() => parseProposal(note))).toContain('changes.0.note this note is 4001 characters; a note is at most 4000');
  });

  test('a piece of a split an agent makes', async () => {
    const { t, agent } = await seeded();
    const e = await refusal(reshape(t.ctx, agent, 'AUTH-1', { do: 'split', into: [{ title: 'Cache the list prices' }, { title: said(TITLE_MAX + 2) }] }, 'r1'));
    expect(e.message).toStartWith(`this title is ${TITLE_MAX + 2} characters; each piece has a title`);
  });
});

describe('every other too-long text on an item says its length', () => {
  test('a note, alone and with a move', async () => {
    const { t, p } = await seeded();
    expect((await refusal(note(t.ctx, p, 'AUTH-1', said(NOTE_MAX + 1), 'n1'))).message).toStartWith(`this note is ${NOTE_MAX + 1} characters; a note is at most ${NOTE_MAX}`);
    expect((await refusal(move(t.ctx, p, 'AUTH-1', { to: 'doing', note: said(NOTE_MAX + 2) }, 'm1'))).message).toStartWith(`this note is ${NOTE_MAX + 2} characters`);
  });

  test('an edited note, and the reason a note is taken back', async () => {
    const { t, p } = await seeded();
    await note(t.ctx, p, 'AUTH-1', 'The cache sits beside the shop.', 'n1');
    const id = Number((await t.ctx.db.query<{ position: string }>("select e.position from item_events e join items i on i.id = e.item_id where i.key = 'AUTH-1' and e.type = 'noted'"))[0]!.position);
    expect((await refusal(editNote(t.ctx, p, 'AUTH-1', { id, text: said(NOTE_MAX + 3) }, 'e1'))).message).toStartWith(`this note is ${NOTE_MAX + 3} characters`);
    expect((await refusal(retractNote(t.ctx, p, 'AUTH-1', { id, reason: said(NOTE_MAX + 4) }, 'e2'))).message).toStartWith(`this reason is ${NOTE_MAX + 4} characters`);
  });

  test('a question, an answer it offers, its answer, and its withdrawal', async () => {
    const { t, p } = await seeded();
    expect((await refusal(ask(t.ctx, p, 'AUTH-1', said(QUESTION_MAX + 1), 'q1', { header: 'A question', why: 'The work waits on it.', words: true }))).message).toStartWith(`this question is ${QUESTION_MAX + 1} characters; a question is at most ${QUESTION_MAX}`);
    expect(thrown(() => optionsOf(['Yes', said(OPTION_MAX + 5)]))).toStartWith(`this answer is ${OPTION_MAX + 5} characters; each answer a question offers`);
    await ask(t.ctx, p, 'AUTH-1', '**May the cache keep prices for an hour?**', 'q2', choose('Yes', 'No'));
    expect((await refusal(answerQuestion(t.ctx, p, 'AUTH-1', { text: said(NOTE_MAX + 1) }, 'a1'))).message).toStartWith(`this answer is ${NOTE_MAX + 1} characters`);
    expect((await refusal(withdrawQuestion(t.ctx, p, 'AUTH-1', { note: said(NOTE_MAX + 2) }, 'a2'))).message).toStartWith(`this note is ${NOTE_MAX + 2} characters`);
  });

  test("a run's summary and handoff, and what it was handed", async () => {
    const { t, p } = await seeded();
    expect((await refusal(claim(t.ctx, p, 'AUTH-1', undefined, 'c0', { words: said(HANDOUT_WORDS_MAX + 1) }))).message).toStartWith(`this handout is ${HANDOUT_WORDS_MAX + 1} characters`);
    expect((await refusal(claim(t.ctx, p, 'AUTH-1', undefined, 'c0', { words: 'Cache the prices.', name: said(HANDOUT_NAME_MAX + 1) }))).message).toStartWith(`this name is ${HANDOUT_NAME_MAX + 1} characters`);
    expect((await refusal(claim(t.ctx, p, 'AUTH-1', undefined, 'c0', { words: 'Cache the prices.', query: said(HANDOUT_WORDS_MAX + 2) }))).message).toStartWith(`this query is ${HANDOUT_WORDS_MAX + 2} characters`);
    await claim(t.ctx, p, 'AUTH-1', undefined, 'c1');
    expect((await refusal(finish(t.ctx, p, 'AUTH-1', { run: { summary: said(RUN_TEXT_MAX + 1), proof: [] } }, 'f1'))).message).toStartWith(`this summary is ${RUN_TEXT_MAX + 1} characters; a run summary and a handoff note are at most ${RUN_TEXT_MAX}`);
    expect((await refusal(finish(t.ctx, p, 'AUTH-1', { run: { summary: 'Cached the prices.', handoff: said(RUN_TEXT_MAX + 2), proof: [] } }, 'f2'))).message).toStartWith(`this handoff note is ${RUN_TEXT_MAX + 2} characters`);
  });

  test("a tick's evidence and the note that opens one again", async () => {
    const { t, p } = await seeded();
    expect((await refusal(tick(t.ctx, p, 'AUTH-1', { criterion: 1, check: said(EVIDENCE_MAX + 1) }, 't1'))).message).toStartWith(`this evidence is ${EVIDENCE_MAX + 1} characters`);
    expect((await refusal(tick(t.ctx, p, 'AUTH-1', { criterion: 1, open: true, note: said(NOTE_MAX + 1) }, 't2'))).message).toStartWith(`this note is ${NOTE_MAX + 1} characters`);
  });

  test('the note that says a stale item still holds', async () => {
    const { t, p } = await seeded();
    expect((await refusal(holds(t.ctx, p, 'AUTH-1', { note: said(NOTE_MAX + 1) }, 'h1'))).message).toStartWith(`this note is ${NOTE_MAX + 1} characters`);
  });

  test('a lease note', async () => {
    const { t, p } = await seeded();
    expect((await refusal(leaseAct(t.ctx, p, { address: 'AUTH-1', note: said(NOTE_MAX + 1) }))).message).toStartWith(`this note is ${NOTE_MAX + 1} characters`);
  });

  test('a text label', async () => {
    const { t, p } = await seeded();
    expect((await refusal(put(t.ctx, p, { kind: 'SW', title: 'Cache the sale prices', labels: { risk: said(LABEL_TEXT_MAX + 1) } }, 'l1'))).message).toStartWith(`this label is ${LABEL_TEXT_MAX + 1} characters; label risk is text of at most ${LABEL_TEXT_MAX}`);
  });

  test('a handout sent to the hold route', async () => {
    const { t, headers } = await seeded();
    const r = await t.json('/api/v1/items/AUTH-1/hold', { method: 'POST', headers: { ...headers, 'idempotency-key': 'h1' }, body: JSON.stringify({ claim: true, handout: { words: said(2001) } }) });
    expect(r.status).toBe(400);
    expect(JSON.stringify(r.body)).toContain('this handout is 2001 characters');
  });

  test("a runtime's report of its run", () => {
    const r = RunReportSchema.safeParse({ event: 'ended', run: 'g-1', outcome: 'done', summary: said(RUN_TEXT_MAX + 1) });
    expect(r.error?.issues.map((i) => i.message)).toContain(`this summary is ${RUN_TEXT_MAX + 1} characters; a run summary and a handoff note are at most ${RUN_TEXT_MAX} characters each; in plain words; attach a longer account as a file (guide#writing-for-a-person)`);
  });

  test('a query and a time note', () => {
    expect(thrown(() => parseQuery(said(QUERY_MAX + 1)))).toBe(`this query is ${QUERY_MAX + 1} characters; a query is at most ${QUERY_MAX} characters`);
    expect(thrown(() => checkEntry({ day: '2026-03-02', hours: 1, item: 'AUTH-1', note: said(TIME_NOTE_MAX + 1) }))).toStartWith(`this note is ${TIME_NOTE_MAX + 1} characters; a time note is at most ${TIME_NOTE_MAX}`);
  });
});
