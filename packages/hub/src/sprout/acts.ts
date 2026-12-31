/**
 * The acts of a conversation that wait for their person's Send (ORC-0068
 * points 3 to 6). A held call is kept as a row with its inputs exactly, and
 * shows as a card. Send makes that one call, with those inputs and nothing
 * between: no model reads them again. Cancel drops it. A click takes the
 * row before anything is called, so two clicks send once; nothing here
 * remembers a yes for the next act. Sprout learns how each ended with the
 * person's next message.
 */
import { inProcess } from '@vantage/mcp';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { HttpError } from '../http.ts';
import { answerText, gateCall, signInLink } from '../live/gate.ts';
import { answerAct, endLive, openLive } from '../live/session.ts';
import { hubTools } from '../mcp/index.ts';
import { dropHost, sendHost } from './host-acts.ts';
import { countAct } from './measures.ts';
import type { ActOutcome } from './contract.ts';
import { sproutPrincipal } from './principal.ts';
import { append } from './store.ts';
import { actsWaiting, type ActOwner, type ActRow } from './act-store.ts';

export { actsWaiting, keepAct, MAX_WAITING, TOO_MANY, untoldActs, type ActOwner, type ActRow } from './act-store.ts';

/** The most of an act's answer the card and Sprout are given. */
export const RESULT_CHARS = 4000;
/** While a click's send is under way, its hub says so on the row this often: a tool may take many minutes. */
const BEAT_MS = 60_000;
/** A click that took an act, never settled it, and has said nothing for this long is given up: the copy that took it stopped. */
const STUCK_MS = BEAT_MS * 3;
const INTERRUPTED = 'The hub stopped while this was being sent, so it may or may not have gone. Check before you send it again.';

const clip = (s: string): string => (s.length > RESULT_CHARS ? `${s.slice(0, RESULT_CHARS - 1)}…` : s);

/** How one send came out: it ended, or it could not be tried and still waits, with why. */
type Sent = { readonly outcome: 'sent' | 'failed'; readonly text: string } | { readonly retry: string };

/** Makes a held call of the hub's own, as Sprout for the person, past the hold. What the person may do is checked now, by the tool itself. */
async function sendHub(ctx: AppContext, row: ActRow): Promise<Sent> {
  const p = await sproutPrincipal(ctx.db, row.user_id, row.conversation_id);
  if (!p) return { outcome: 'failed', text: 'Your account is no longer active here.' };
  const backend = inProcess(hubTools(ctx, p));
  try {
    const res = await backend.callTool(row.tool, row.args);
    const text = res.content.flatMap((c) => (c.type === 'text' ? [c.text] : [])).join('\n');
    return { outcome: res.isError === true ? 'failed' : 'sent', text };
  } catch (err) {
    return { outcome: 'failed', text: err instanceof Error ? err.message : String(err) };
  } finally {
    await backend.close();
  }
}

/**
 * Makes a held call at the runtime's gate. The runtime lets an act through
 * only in a session of its person, so this opens a short one of its own,
 * tells the runtime the person sent the act, makes the call with the kept
 * inputs, and ends the session. The runtime's allowance is spent by the
 * call whatever its product then says, so everything that can be checked
 * first is.
 */
async function sendGate(ctx: AppContext, row: ActRow): Promise<Sent> {
  const live = await openLive(ctx, { orgId: row.org_id, userId: row.user_id, conversationId: row.conversation_id });
  if (!live) return { outcome: 'failed', text: 'This tool is no longer one of yours.' };
  if ('failed' in live) return { retry: `Your outside tools could not be opened: ${live.failed}. Nothing was sent; try again in a moment.` };
  const { open } = live;
  try {
    if (!open.tools.some((t) => t.id === row.tool)) return { outcome: 'failed', text: 'This tool is no longer one of yours.' };
    if (!open.grant) {
      const link = signInLink(ctx, open.person);
      return { retry: `You have not signed in for this tool yet. Nothing was sent.${link ? ` Sign in here, then press Send again: ${link}` : ' Open any page of the hub to sign in for it, then press Send again.'}` };
    }
    const refused = await answerAct(ctx, row.org_id, open.id, row.gate_act ?? '', true);
    if (refused) return refused.final ? { outcome: 'failed', text: `It could not be sent: ${refused.why}.` } : { retry: `It could not be sent yet: ${refused.why}. Nothing was sent; try again in a moment.` };
    const got = await gateCall(ctx, open, row.tool, row.args);
    if ('ended' in got) return { retry: 'Your outside tools closed before this could go. Nothing was sent; press Send again.' };
    if ('unreachable' in got) return { outcome: 'failed', text: `${got.unreachable} It may or may not have gone. Check before you send it again.` };
    const { said } = got;
    ctx.metrics.liveCalls.add(1, { state: said.state });
    if (said.consent) return { outcome: 'failed', text: 'This tool acts as you, and you have not signed in for it. It was not sent.' };
    if (said.state === 'waiting') {
      // The runtime did not take this as the act the person sent, and now holds another: drop that one, so nothing waits that no card shows.
      if (said.act) await answerAct(ctx, row.org_id, open.id, said.act, false);
      return { outcome: 'failed', text: 'The runtime did not take this as the act you sent, so it was not sent.' };
    }
    return { outcome: said.state === 'succeeded' ? 'sent' : 'failed', text: answerText(said) };
  } finally {
    await endLive(ctx, row.org_id, open.id);
  }
}

/** Tells the runtime a cancelled act is dropped, when the conversation still has a session open to say it in; otherwise the runtime lets it age out, and nothing but its card could have sent it. */
async function dropAtGate(ctx: AppContext, row: ActRow): Promise<void> {
  if (!row.gate_act) return;
  const session = await maybe<{ id: string }>(ctx.db, 'select id from live_sessions where conversation_id = $1 and user_id = $2 and ended_at is null order by opened_at desc limit 1', [row.conversation_id, row.user_id]);
  if (session) await answerAct(ctx, row.org_id, session.id, row.gate_act, false);
}

/** Writes how an act ended, shows it on its card, and lets the conversation rest when no card waits any more. */
async function settled(ctx: AppContext, row: ActRow, outcome: ActOutcome, text: string, started: number): Promise<{ outcome: ActOutcome; text: string }> {
  const result = clip(text.trim());
  await ctx.db.query('update sprout_acts set state = $2, result = $3, settled_at = now() where id = $1', [row.id, outcome, result]);
  const idle = (await actsWaiting(ctx.db, row.conversation_id)) === 0 && (await resting(ctx.db, row.conversation_id));
  await append(ctx.db, row.conversation_id, [{ kind: 'act.settled', act: row.id, outcome, text: result }, ...(idle ? [{ kind: 'state', state: 'done' } as const] : [])]);
  ctx.metrics.sproutActs.add(1, { outcome, via: row.via });
  await countAct(ctx.db, { orgId: row.org_id, userId: row.user_id, via: row.via, outcome });
  for (const o of await rewritten(ctx.db, row, outcome)) await countAct(ctx.db, { orgId: row.org_id, userId: row.user_id, via: row.via, outcome: o });
  ctx.log.info('sprout.act.settled', { conversationId: row.conversation_id, userId: row.user_id, act: row.id, tool: row.tool, via: row.via, outcome, ms: Math.round(performance.now() - started) });
  return { outcome, text: result };
}

/** Drafts of one kind in a conversation are one draft written again: the person sent one, and dropped the others for it, before or after. */
async function rewritten(db: Db, row: ActRow, outcome: ActOutcome): Promise<('changed' | 'replaced')[]> {
  if (outcome === 'sent') {
    const r = await maybe<{ n: number }>(
      db,
      `select count(*)::int as n from sprout_acts a where a.conversation_id = $1 and a.tool = $2 and a.id <> $3 and a.state = 'cancelled'
          and a.settled_at > coalesce((select max(s.settled_at) from sprout_acts s where s.conversation_id = $1 and s.tool = $2 and s.id <> $3 and s.state = 'sent'), '-infinity')`,
      [row.conversation_id, row.tool, row.id],
    );
    return r?.n ? ['changed', ...Array.from({ length: r.n }, () => 'replaced' as const)] : [];
  }
  if (outcome !== 'cancelled') return [];
  // Dropped after the one written in its place already went.
  const later = await maybe(db, "select 1 as x from sprout_acts a join sprout_acts mine on mine.id = $3 where a.conversation_id = $1 and a.tool = $2 and a.state = 'sent' and a.created_at > mine.created_at limit 1", [row.conversation_id, row.tool, row.id]);
  return later ? ['changed', 'replaced'] : [];
}

/** Whether a conversation waits on its cards alone: it reads waiting, and no turn runs. */
async function resting(db: Db, conversationId: string): Promise<boolean> {
  const row = await maybe<{ state: string; last: string | null }>(
    db,
    `select c.state, (select e.body->>'kind' from sprout_events e where e.conversation_id = c.id and e.body->>'kind' in ('turn.started', 'turn.ended') order by e.seq desc limit 1) as last
       from sprout_conversations c where c.id = $1`,
    [conversationId],
  );
  return row?.state === 'waiting' && row.last !== 'turn.started';
}

/**
 * The person's click on a card: Send makes the act, Cancel drops it. Only
 * an act of this person's own conversation that still waits is taken; one
 * already taken answers 409. A send that could not be tried leaves the
 * card waiting and answers 409 with why.
 */
export async function settleAct(ctx: AppContext, o: ActOwner, act: string, send: boolean): Promise<{ outcome: ActOutcome; text: string }> {
  const started = performance.now();
  const mine = 'id = $1 and conversation_id = $2 and org_id = $3 and user_id = $4';
  const key = [act, o.conversationId, o.orgId, o.userId];
  const row = await maybe<ActRow>(ctx.db, `update sprout_acts set state = 'sending', taken_at = now() where ${mine} and state = 'waiting' returning *`, key);
  if (!row) {
    // A click took it and the copy of the hub that held it stopped before it settled: say so, once, in place of a card that never ends.
    const stuck = await maybe<ActRow>(ctx.db, `update sprout_acts set taken_at = now() where ${mine} and state = 'sending' and taken_at < now() - make_interval(secs => $5::double precision) returning *`, [...key, STUCK_MS / 1000]);
    if (stuck) return settled(ctx, stuck, 'failed', INTERRUPTED, started);
    throw new HttpError(409, 'that act no longer waits');
  }
  if (!send) {
    await (row.via === 'host' ? dropHost(ctx, row) : dropAtGate(ctx, row));
    return settled(ctx, row, 'cancelled', '', started);
  }
  let sent: Sent;
  const beat = setInterval(() => {
    ctx.db.query("update sprout_acts set taken_at = now() where id = $1 and state = 'sending'", [row.id]).catch((err: unknown) => ctx.log.warn('sprout.act.beat.failed', { act: row.id, error: (err as Error).message }));
  }, BEAT_MS);
  try {
    sent = row.via === 'hub' ? await sendHub(ctx, row) : row.via === 'host' ? await sendHost(ctx, row) : await sendGate(ctx, row);
  } catch (err) {
    ctx.log.error('sprout.act.send.failed', { conversationId: row.conversation_id, act: row.id, tool: row.tool, error: err });
    sent = { outcome: 'failed', text: INTERRUPTED };
  } finally {
    clearInterval(beat);
  }
  if ('retry' in sent) {
    await ctx.db.query("update sprout_acts set state = 'waiting', taken_at = null where id = $1 and state = 'sending'", [row.id]);
    ctx.log.info('sprout.act.retry', { conversationId: row.conversation_id, userId: row.user_id, act: row.id, tool: row.tool, via: row.via });
    throw new HttpError(409, sent.retry);
  }
  return settled(ctx, row, sent.outcome, sent.text, started);
}
