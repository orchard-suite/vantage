/**
 * Going back in a conversation (timeline.rewind): to before one of the
 * person's messages, or into a copy of it after one of its turns. Each
 * turn's end names where Claude Code's session stood, so the next turn
 * resumes there and Sprout remembers only what the person still sees. A
 * point holds only in the session that wrote it: a message after `/clear`
 * or a resumed turn, or one whose turn before it never reached the
 * session, cannot be gone back to.
 */
import type { AppContext } from '../context.ts';
import { maybe, type Db } from '../db/db.ts';
import { HttpError } from '../http.ts';
import { copyAttachments } from './attachments.ts';
import { SIDE_CHAT_TITLE, type EventBody } from './contract.ts';
import { append, createConversation, type ConversationRow, type Owner } from './store.ts';

/** Where the session stands before a message: after a turn, at none (the session's first message), or unknown. */
type Before = { readonly point: string | null } | undefined;

/**
 * The messages a person may go back to before, each with the point the
 * next turn resumes from (none: a new session). A message gone back past
 * already, and every one after it, is gone.
 */
export function rewindPoints(events: readonly EventBody[]): Map<string, string | null> {
  let before: Before = { point: null };
  const sent: { readonly id: string; readonly before: Before; readonly open: boolean }[] = [];
  for (const e of events) {
    if (e.kind === 'sent') {
      // A message after `/clear` begins a session: what came before it is gone from the model.
      if (e.fresh) before = { point: null };
      sent.push({ id: e.id, before, open: !e.fresh && e.resumes === undefined });
    } else if (e.kind === 'turn.ended') {
      before = e.point === undefined ? undefined : { point: e.point };
    } else if (e.kind === 'rewound') {
      const at = sent.findIndex((m) => m.id === e.message);
      if (at >= 0) sent.splice(at);
      before = { point: e.point };
    } else if (e.kind === 'forked') {
      // The copy's turns ran in the session it came from; its own begins at the fork, so none of them is gone back to here.
      sent.length = 0;
      before = undefined;
    }
  }
  const points = new Map<string, string | null>();
  for (const m of sent) if (m.open && m.before) points.set(m.id, m.before.point);
  return points;
}

/** How the next turn's session starts, from the conversation's latest marker: a point gone back to, or a fork's. */
export interface SessionStart {
  readonly point: string | null;
  readonly fork: boolean;
}

/** The start a marker asks of the next turn; a turn that already started after it asks nothing. */
export function startFrom(marker: EventBody | undefined): SessionStart | undefined {
  if (marker?.kind === 'rewound') return { point: marker.point, fork: false };
  if (marker?.kind === 'forked') return { point: marker.point, fork: true };
  return undefined;
}

const MARKS = ['sent', 'turn.ended', 'rewound', 'forked'];

/** The events that say where a conversation's session stands, in order. */
async function marks(db: Db, conversationId: string): Promise<EventBody[]> {
  const rows = await db.query<{ body: EventBody }>("select body from sprout_events where conversation_id = $1 and body->>'kind' = any($2::text[]) order by seq", [conversationId, MARKS]);
  return rows.map((r) => r.body);
}

/** Goes back to before one of the person's messages. Refused while Sprout works or a message waits, and for a message the session cannot go back to. */
export async function rewindTo(db: Db, conversationId: string, message: string): Promise<void> {
  const [row] = await db.query<{ state: string }>('select state from sprout_conversations where id = $1', [conversationId]);
  const waiting = await db.query("select 1 from sprout_queue where conversation_id = $1 and state in ('queued', 'taken')", [conversationId]);
  if (row?.state === 'working' || waiting.length > 0) throw new HttpError(409, 'stop Sprout, and send or drop what waits, before going back');
  const points = rewindPoints(await marks(db, conversationId));
  const point = points.get(message);
  if (point === undefined) throw new HttpError(409, 'the conversation cannot go back to before that message');
  await append(db, conversationId, [{ kind: 'rewound', message, point }]);
}

/** Events a fork leaves behind: acts wait for the conversation that held them, and messages still waiting are its own. */
const LEFT: ReadonlySet<string> = new Set(['act.held', 'act.settled', 'queued', 'queue.edited', 'queue.dropped', 'queue.ahead', 'queue.waiting', 'suggestion']);

/**
 * Copies a conversation up to the end of one of its turns into a new one of
 * the same person's, files and all. The copy's first turn goes on from that
 * turn's point, in a session of its own; the turns it copied cannot be
 * gone back to there.
 */
export async function forkConversation(ctx: Pick<AppContext, 'db' | 'blob'>, owner: Owner, source: ConversationRow, turn: string, side = false): Promise<ConversationRow> {
  const rows = await ctx.db.query<{ seq: string | number; body: EventBody }>('select seq, body from sprout_events where conversation_id = $1 order by seq', [source.id]);
  const end = rows.find((r) => r.body.kind === 'turn.ended' && r.body.turn === turn);
  const point = end?.body.kind === 'turn.ended' ? end.body.point : undefined;
  // The point holds only while the session that wrote it is the conversation's own.
  const later = rows.filter((r) => end && Number(r.seq) > Number(end.seq)).map((r) => r.body);
  // A conversation on a host goes on from the session its host keeps; the hub's own from the one it keeps.
  const session = source.host === null ? source.session_id : ((await maybe<{ session: string | null }>(ctx.db, 'select session from sprout_hosted where conversation_id = $1', [source.id]))?.session ?? null);
  if (!end || !point || !session || later.some((b) => (b.kind === 'sent' && b.fresh) || (b.kind === 'rewound' && b.point === null))) throw new HttpError(409, 'that answer cannot be forked');
  const copied = rows
    .filter((r) => Number(r.seq) <= Number(end.seq) && !LEFT.has(r.body.kind))
    .map((r): EventBody => {
      if (r.body.kind !== 'turn.ended') return r.body;
      const { point: _point, ...rest } = r.body;
      return rest;
    });
  const title = side ? SIDE_CHAT_TITLE : `${source.title} fork`.slice(0, 200);
  // The copy runs where its source does, on the same picks; on a host its first open goes on from the source's session at the point (hosted.ts).
  const fork = await createConversation(ctx.db, owner, source.model, source.host ?? undefined, source.template ?? undefined);
  await ctx.db.query('update sprout_conversations set session_id = $2, forked_from = $3, side = $4, effort = $5, persona = $6 where id = $1', [fork.id, source.host === null ? session : null, source.id, side, source.effort, source.persona]);
  await copyAttachments(ctx.blob, source.id, fork.id);
  await append(ctx.db, fork.id, [...copied, { kind: 'forked', from: source.id, title: source.title, point }, { kind: 'titled', title }, { kind: 'state', state: 'done' }]);
  return { ...fork, title, session_id: source.host === null ? session : null, forked_from: source.id, side, effort: source.effort, persona: source.persona };
}

/** How the next turn's session starts: from the latest point gone back to, or the fork's, unless a turn already started after it; `opened`, or a session already opened on a host after it. */
export async function sessionStart(db: Db, conversationId: string, opened = false): Promise<SessionStart | undefined> {
  const [row] = await db.query<{ body: EventBody }>(
    `select body from sprout_events where conversation_id = $1 and (body->>'kind' in ('rewound', 'forked', 'turn.started') or ($2 and body->>'kind' = 'opening' and body->>'on' is not null)) order by seq desc limit 1`,
    [conversationId, opened],
  );
  return startFrom(row?.body);
}
