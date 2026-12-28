/**
 * Going on with a turn that was cut short: by a limit, which waits however
 * much was said after it (cut.ts), or by its host, while it is the last. A
 * person presses Resume, tells Sprout to keep going, or has the hub resume
 * it once their allowance resets. Whichever it is, the message that goes on
 * names the turn, so Sprout is told exactly which work to pick up.
 */
import type { AppContext } from '../context.ts';
import { maybe, type Db } from '../db/db.ts';
import { randomId } from '../crypto.ts';
import type { GoPoints } from '../go/acts.ts';
import { HttpError } from '../http.ts';
import { allowance, refusal, resetsAt } from '../revise/limits.ts';
import type { Background, ConversationEvent, PageRef, SproutAttachment } from './contract.ts';
import { CUT_KINDS, foldCut, saysGoOn, type CutTurn } from './cut.ts';
import { append, appendIn } from './store.ts';

/** The turn of the conversation that a limit cut short and that waits for its person. */
export async function cutOf(db: Db, conversationId: string): Promise<CutTurn | undefined> {
  const rows = await db.query<{ seq: string | number; body: ConversationEvent }>("select seq, body from sprout_events where conversation_id = $1 and body->>'kind' = any($2::text[]) order by seq", [conversationId, [...CUT_KINDS]]);
  const places = new Map<string, number>();
  let cut: CutTurn | undefined;
  for (const r of rows) {
    const e = { ...r.body, seq: Number(r.seq) };
    if (e.kind === 'sent') places.set(e.id, e.seq);
    cut = foldCut(cut, e, (message) => places.get(message));
  }
  return cut;
}

interface Asked {
  readonly turn: string;
  readonly text: string;
  readonly page: PageRef | null;
  readonly zone: string | null;
  readonly attachments: readonly SproutAttachment[] | null;
  readonly points: GoPoints | null;
  readonly background: Background | null;
  readonly resumes: string | null;
}

/** The message a turn answers, and every turn that has worked on it so far, the newest first: one that went on with another's answers what that one did. */
export async function askOf(db: Db, conversationId: string, turn: string): Promise<{ readonly ask: Asked; readonly turns: readonly string[] } | undefined> {
  const read = (t: string) => maybe<Asked>(db, 'select turn, text, page, zone, attachments, points, background, resumes from sprout_queue where conversation_id = $1 and turn = $2 and steered is null', [conversationId, t]);
  let ask = await read(turn);
  if (!ask) return undefined;
  const turns = [turn];
  while (ask.resumes !== null && !turns.includes(ask.resumes)) {
    const before = await read(ask.resumes);
    if (!before) break;
    turns.push(before.turn);
    ask = before;
  }
  return { ask, turns };
}

/** Whether a message its person typed goes on with the turn that waits: it is marked with that turn, which its words then name to Sprout. */
export async function goesOn(tx: Db, conversationId: string, m: { readonly id: string; readonly text: string; readonly resumes: string | null; readonly fresh: boolean; readonly scheduled: boolean }): Promise<string | null> {
  if (m.resumes !== null || m.fresh || m.scheduled || !saysGoOn(m.text)) return m.resumes;
  const cut = await cutOf(tx, conversationId);
  if (!cut) return null;
  await tx.query('update sprout_queue set resumes = $2 where id = $1', [m.id, cut.turn]);
  return cut.turn;
}

/**
 * The person pressed Resume: a turn that was cut short goes on in a new
 * turn, ahead of anything that waits. Its message is sent again as it was;
 * the person wrote nothing, so it is never queued for them to see. `turn`
 * names the turn; none is the last one, else the one a limit cut that still
 * waits. Answers the message, or nothing when there is no such turn, or a
 * message is already on its way.
 */
export async function resumeTurn(db: Db, conversationId: string, turn?: string): Promise<string | undefined> {
  return db.transaction(async (tx) => {
    const [c] = await tx.query<{ state: string }>('select state from sprout_conversations where id = $1 for update', [conversationId]);
    if (!c || c.state === 'working') return undefined;
    const [last] = await tx.query<{ turn: string; resumable: boolean; limited: boolean }>(
      `select body->>'turn' as turn, coalesce((body->>'resumable')::boolean, false) as resumable, body ? 'limit' as limited from sprout_events
        where conversation_id = $1 and body->>'kind' in ('turn.ended', 'sent') order by seq desc limit 1`,
      [conversationId],
    );
    const held = [last?.resumable && !last.limited ? last.turn : undefined, (await cutOf(tx, conversationId))?.turn];
    const from = held.find((t) => t !== undefined && (turn === undefined || t === turn));
    if (from === undefined) return undefined;
    const waiting = await tx.query("select 1 from sprout_queue where conversation_id = $1 and state in ('queued', 'taken')", [conversationId]);
    if (waiting.length > 0) return undefined;
    const m = (await askOf(tx, conversationId, from))?.ask;
    if (!m) return undefined;
    const id = `msg_${randomId()}`;
    const json = (v: unknown): string | null => (v ? JSON.stringify(v) : null);
    await tx.query("insert into sprout_queue (id, conversation_id, text, page, zone, ahead, resumes, attachments, points, background) values ($1, $2, $3, $4, $5, now(), $6, $7, $8, $9)", [id, conversationId, m.text, json(m.page), m.zone, from, json(m.attachments), json(m.points), json(m.background)]);
    await tx.query('delete from sprout_resumes where conversation_id = $1', [conversationId]);
    return id;
  });
}

const GONE = 'that turn no longer waits: it went on, or it was put away';

/** The person put the cut turn away: its card goes, and nothing resumes it. */
export async function dropCut(db: Db, conversationId: string, turn: string): Promise<void> {
  if ((await cutOf(db, conversationId))?.turn !== turn) throw new HttpError(409, GONE);
  await db.query('delete from sprout_resumes where conversation_id = $1', [conversationId]);
  await append(db, conversationId, [{ kind: 'resume.dropped', turn }]);
}

/** The person has the hub resume the turn when their allowance resets, or takes that back. */
export async function resumeLater(db: Db, conversationId: string, turn: string, on: boolean): Promise<void> {
  const cut = await cutOf(db, conversationId);
  if (cut?.turn !== turn) throw new HttpError(409, GONE);
  if (on && (cut.resetsAt === undefined || Date.parse(cut.resetsAt) <= Date.now())) throw new HttpError(409, 'nothing resets for this turn: press Resume to go on with it now');
  await db.transaction((tx) => plan(tx, conversationId, turn, on ? cut.resetsAt! : null));
}

async function plan(tx: Db, conversationId: string, turn: string, at: string | null): Promise<void> {
  if (at === null) await tx.query('delete from sprout_resumes where conversation_id = $1', [conversationId]);
  else await tx.query('insert into sprout_resumes (conversation_id, turn, at) values ($1, $2, $3) on conflict (conversation_id) do update set turn = excluded.turn, at = excluded.at', [conversationId, turn, at]);
  await appendIn(tx, conversationId, [{ kind: 'resume.set', turn, until: at }]);
}

/**
 * Resumes each turn whose time came, and answers their conversations, for
 * the hub to wake. One whose conversation works on something else waits for
 * it to rest; one whose person is still past a limit waits for the next
 * reset; and one that no longer waits is forgotten.
 */
export async function resumeDue(ctx: Pick<AppContext, 'db' | 'config'>): Promise<string[]> {
  const due = await ctx.db.query<{ id: string; turn: string; org_id: string; user_id: string; state: string }>(
    'select r.conversation_id as id, r.turn, c.org_id, c.user_id, c.state from sprout_resumes r join sprout_conversations c on c.id = r.conversation_id where r.at <= now() order by r.at limit 50',
  );
  const resumed: string[] = [];
  for (const d of due) {
    if (d.state === 'working') continue;
    if ((await cutOf(ctx.db, d.id))?.turn !== d.turn) {
      await ctx.db.query('delete from sprout_resumes where conversation_id = $1 and turn = $2', [d.id, d.turn]);
      continue;
    }
    const spent = await allowance(ctx.db, ctx.config, d.org_id, d.user_id);
    if (refusal(spent)) {
      const next = resetsAt(spent);
      await ctx.db.transaction((tx) => plan(tx, d.id, d.turn, next?.toISOString() ?? null));
      continue;
    }
    if (await resumeTurn(ctx.db, d.id, d.turn)) resumed.push(d.id);
  }
  return resumed;
}
