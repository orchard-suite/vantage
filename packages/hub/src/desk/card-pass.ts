/**
 * The reader of the cards that are open now (VAN-0014 point 5). The door
 * reads a card before it is asked; this pass reads the ones the door did
 * not: a card asked before the door was there, and one asked while the
 * judge was off, down, or slow. It reads each open card an agent wrote
 * once for each wording it has. One that stops the reader is said again in
 * plain words as the hub's own act, with the agent's words one press away
 * on the card, and is a miss against its writer. It runs while the
 * organization's judge is on, on the hub's own model credential.
 */
import type { AppContext } from '../context.ts';
import { randomId } from '../crypto.ts';
import type { Principal } from '../auth/principal.ts';
import { personPrincipal } from '../models/desk.ts';
import { recordMiss, writerOf } from '../tracking/card-misses.ts';
import { itemTransaction } from '../tracking/feed.ts';
import { membersOf, namedBy } from '../tracking/gate.ts';
import { bodyOf } from '../tracking/item-turn.ts';
import { kindById } from '../tracking/kinds.ts';
import { headOf, shapeIn, type Choice, type QuestionShape } from '../tracking/question-shape.ts';
import { plainQuestion, titled } from '../tracking/questions.ts';
import { stepText } from '../tracking/step-ask.ts';
import type { ItemState, Question } from '../tracking/state.ts';
import { append, HUB, stateById } from '../tracking/store.ts';
import { askBeside, askPieces, stepBeside, stepPieces, type StepSaid } from '../writing/card-pieces.ts';
import { judgePass, type JudgePass } from '../writing/judge-pass.ts';
import { asRead, keepFirst, wordsReader, type Reader } from '../writing/words-door.ts';
import { judgeWords, NoVerdict, rewordWords, stoppedText, type Words, type WordsJudged } from '../writing/words-judge.ts';
import { leadOf } from './approval-card.ts';
import { noProving } from '../proving/org.ts';

/** How often a copy looks for cards to read. */
const EVERY_MS = 60_000;
/** Cards one turn reads, and how many at once: a turn waits mostly on the model. */
const CARDS_MAX = 40;
const LANES = 4;
/** Rounds the writer gets: nobody waits on this pass, so it may try longer than the door. */
const ROUNDS = 3;
/** Turns a card gets when the judge answers with no verdict, before it is left as it is. */
const TRIES = 3;
const WHY_MAX = 600;

interface Waiting {
  readonly item_id: string;
  readonly card: string;
}

/** The open cards agents wrote whose words as they stand nobody read, oldest first. */
const unread = (ctx: AppContext, orgId: string): Promise<Waiting[]> =>
  ctx.db.query<Waiting>(
    `select i.id as item_id, q ->> 'id' as card
       from items i cross join jsonb_array_elements(i.questions) q
      where i.org_id = $1 and q ->> 'agent' is not null and q -> 'gate' is null and q -> 'approval' is null
        and not exists (select 1 from card_reads r where r.item_id = i.id and r.card = q ->> 'id'
          and r.at >= (select max(e.at) from item_events e where e.item_id = i.id and ((e.type = 'asked' and e.data ->> 'id' = r.card) or (e.type = 'reworded' and e.data ->> 'asked' = r.card))))
      order by q ->> 'at' limit $2`,
    [orgId, CARDS_MAX],
  );

/** A step's words apart: its title, and how to do it. */
function stepIn(q: Question): StepSaid {
  const title = headOf(q.text);
  const body = q.text.replace(/^\*\*(.+?)\*\*/, '').trim();
  return { title, ...(body ? { body } : {}), ...(q.because ? { because: q.because } : {}), ...(q.needs ? { needs: q.needs } : {}), ...(q.check ? { check: q.check } : {}) };
}

/** A Start card's own choices keep what its asker called them in `says`; one with the hub's two has none. */
const asked = (q: Question): readonly Choice[] => (q.start && !q.choices?.some((c) => c.says) ? [] : q.fields?.length ? [] : (q.choices ?? []));

/** An open card as its judge reads it: the same pieces, at the same places, as the door reads. */
function cardWords(s: Pick<ItemState, 'key' | 'title'>, q: Question, facts: string): Words {
  const on = `${s.key} (${s.title})`;
  if (q.step) return { what: 'card', on, facts, pieces: stepPieces([stepIn(q)], q.late), beside: stepBeside([stepIn(q)]) };
  const choices = asked(q);
  return {
    what: 'card',
    on,
    facts,
    pieces: askPieces({ ask: q.text, header: q.header, why: q.why, choices: choices.map((c) => ({ ...c, label: c.says ?? c.label })), fields: q.fields, send: q.fields?.length ? q.choices?.[0]?.label : undefined, stuck: q.silent }),
    beside: askBeside({ plain: !!q.start && !choices.length, start: !!q.start, stuck: q.silent, choices: q.choices ?? [] }),
  };
}

/** The card with plainer words in their places; everything that is not words stays as it was. */
function reworded(q: Question, next: ReadonlyMap<string, string>): { readonly text: string; readonly shape: QuestionShape } {
  const to = (at: string, was: string): string => next.get(at) ?? was;
  const shape = shapeIn(q);
  if (q.step) {
    const s = stepIn(q);
    const text = stepText(to('task.steps.0.title', s.title), s.body && to('task.steps.0.body', s.body));
    return { text, shape: { ...shape, ...(q.because ? { because: to('task.steps.0.because', q.because) } : {}), ...(q.late ? { late: to('task.late', q.late) } : {}), ...(text === q.text ? {} : { sent: q.sent ?? q.text }) } };
  }
  const mine = asked(q).length > 0;
  return {
    text: to('ask', q.text),
    shape: {
      ...shape,
      ...(q.header ? { header: to('header', q.header) } : {}),
      ...(q.why ? { why: to('why', q.why) } : {}),
      ...(q.silent ? { silent: to('stuck', q.silent) } : {}),
      ...(mine ? { choices: q.choices!.map((c, i) => ({ ...c, ...(c.says ? { says: to(`choices.${i}.label`, c.says) } : { label: to(`choices.${i}.label`, c.label) }), line: to(`choices.${i}.line`, c.line), ...(c.because ? { because: to(`choices.${i}.because`, c.because) } : {}) })) } : {}),
      ...(q.fields?.length ? { choices: (q.choices ?? []).map((c, i) => (i ? c : { ...c, label: to('send', c.label) })), fields: q.fields.map((f, i) => ({ ...f, label: to(`fields.${i}.label`, f.label), ...(f.hint ? { hint: to(`fields.${i}.hint`, f.hint) } : {}) })) } : {}),
    },
  };
}

/** Why a rewrite is no card: two choices read the same, or its question is one the ask refuses. */
function unfit(q: Question, next: ReadonlyMap<string, string>): string | undefined {
  const now = reworded(q, next);
  const labels = (now.shape.choices ?? []).map((c) => c.says ?? c.label);
  if (new Set(labels).size < labels.length) return 'two choices have the same name';
  try {
    plainQuestion(now.text);
    return undefined;
  } catch (err) {
    return (err as Error).message;
  }
}

/** The hub's own rewording of an open card, from the words it read. Answers whether the card was still there and still said them. */
async function putWords(ctx: AppContext, p: Principal | undefined, orgId: string, itemId: string, was: Question, next: ReadonlyMap<string, string>, key: string): Promise<boolean> {
  const now = reworded(was, next);
  const said = p ? await titled(ctx, p, now.text, now.shape) : now;
  return itemTransaction(ctx.db, async (tx) => {
    const s = await stateById(tx, itemId, true);
    const q = s?.questions.find((x) => x.id === was.id);
    const kind = s && q && JSON.stringify(q) === JSON.stringify(was) ? await kindById(tx, s.kindId) : undefined;
    if (!s || !kind) return false;
    const members = await membersOf(tx, orgId, kind.definition);
    await append(tx, { orgId, itemId, before: s, data: { type: 'reworded', asked: was.id, text: said.text, ...said.shape }, actor: HUB, key, answer: `${s.key}: its card says the same in plainer words`, named: (x) => namedBy(kind.definition, x, members) });
    return true;
  });
}

/** Reads one open card, and says it again when its words stop the reader. Answers whether it did. */
async function readCard(ctx: AppContext, r: Reader, orgId: string, w: Waiting): Promise<{ readonly mended: boolean }> {
  const s = await stateById(ctx.db, w.item_id, false);
  const q = s?.questions.find((x) => x.id === w.card);
  if (!s || !q) return { mended: false };
  const p = q.by ? await personPrincipal(ctx.db, q.by) : undefined;
  const words = cardWords(s, q, leadOf((await bodyOf(ctx, s)) ?? ''));
  const seen = p ? await asRead(ctx, p, words) : words;
  const j = await judgeWords(r.ask, r.judge, r.known, seen);
  let mended = false;
  if (!j.pass) {
    await recordMiss(ctx.db, ctx.log, { orgId, miss: 'cold-read', writer: await writerOf(ctx.db, orgId, q), itemId: s.id, card: q.id });
    mended = await mend(ctx, r, orgId, s.id, q, words, seen, j, p);
  }
  await keepRead(ctx, orgId, s.id, q.id, j.pass, j.pass ? `passed: ${j.means}` : stoppedText('card', j.stopped));
  ctx.log.info('card.pass.read', { item: s.key, card: q.id, pass: j.pass, mended });
  return { mended };
}

async function mend(ctx: AppContext, r: Reader, orgId: string, itemId: string, q: Question, words: Words, seen: Words, j: WordsJudged, p: Principal | undefined): Promise<boolean> {
  const next = await rewordWords(r.ask, r, r.known, seen, j, ROUNDS, (x) => unfit(q, x));
  if (!next) return false;
  const was = Object.fromEntries(words.pieces.filter((x) => next.has(x.at) && next.get(x.at) !== x.text).map((x) => [x.at, x.text]));
  if (!Object.keys(was).length) return false;
  const key = `card-pass:${q.id}:${randomId().slice(0, 8)}`;
  if (!(await putWords(ctx, p, orgId, itemId, q, next, key))) return false;
  await keepFirst(ctx, orgId, key, was);
  return true;
}

/** Keeps that a card's words as they stand were read. */
async function keepRead(ctx: AppContext, orgId: string, itemId: string, card: string, pass: boolean, why: string): Promise<void> {
  await ctx.db.query('insert into card_reads (id, org_id, item_id, card, pass, why) values ($1, $2, $3, $4, $5, $6) on conflict (item_id, card) do update set pass = excluded.pass, why = excluded.why, at = now()', [`read_${randomId()}`, orgId, itemId, card, pass, why.slice(0, WHY_MAX)]);
}

/** A card the door read and let through is one this pass need not read: its words are kept as read, by the write that carried them. */
export async function readAtDoor(ctx: AppContext, orgId: string, key: string): Promise<void> {
  // A write's events share one moment, and its key is on one of them: a card of several steps is several events.
  const rows = await ctx.db.query<{ item_id: string; card: string }>(
    `select e.item_id, coalesce(e.data ->> 'asked', e.data ->> 'id') as card from item_event_keys k
       join item_events w on w.item_id = k.item_id and w.position = k.position
       join item_events e on e.item_id = w.item_id and e.at = w.at and e.type in ('asked', 'reworded')
      where k.org_id = $1 and k.key = $2`,
    [orgId, key],
  );
  for (const r of rows) await keepRead(ctx, orgId, r.item_id, r.card, true, 'read before it was asked');
}

/** One turn over one organization's open cards. Answers how many it read and how many it said again. */
export async function cardTurn(ctx: AppContext, orgId: string, tried: Map<string, number> = new Map()): Promise<{ read: number; mended: number }> {
  const r = await wordsReader(ctx, orgId);
  if (!r) return { read: 0, mended: 0 };
  const waiting = await unread(ctx, orgId);
  const done = { read: 0, mended: 0 };
  const lane = async (): Promise<void> => {
    for (let w = waiting.shift(); w; w = waiting.shift()) {
      try {
        const { mended } = await readCard(ctx, r, orgId, w);
        done.read++;
        if (mended) done.mended++;
      } catch (err) {
        // A judge that is down answers nothing, and the card waits for it. One that answers with no verdict gets a few turns.
        const n = (tried.get(w.card) ?? 0) + (err instanceof NoVerdict ? 1 : 0);
        tried.set(w.card, n);
        ctx.log.warn('card.pass.failed', { item: w.item_id, card: w.card, tries: n, error: (err as Error).message });
        if (n >= TRIES) await keepRead(ctx, orgId, w.item_id, w.card, false, `no verdict in ${TRIES} tries: ${(err as Error).message}`);
      }
    }
  };
  await Promise.all(Array.from({ length: LANES }, lane));
  return done;
}

/** Reads each organization's open cards while its judge is on. */
export function cardPass(ctx: AppContext): JudgePass {
  const tried = new Map<string, number>();
  return judgePass(ctx, 'card pass', EVERY_MS, async () => {
    const orgs = await ctx.db.query<{ id: string }>(`select id from orgs where ${noProving('id')} and coalesce((settings #>> '{title-judge,on}')::boolean, false)`);
    for (const { id } of orgs) {
      const turn = await cardTurn(ctx, id, tried);
      if (turn.read) ctx.log.info('card.pass.turn', { org: id, ...turn });
    }
  });
}
