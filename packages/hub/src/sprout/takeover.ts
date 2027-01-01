/**
 * A turn that was cut short goes on when its person presses Resume, or tells
 * Sprout to keep going. Its host may remember none of it, and other messages
 * may have come since, so Sprout reads which message the turn was on, why
 * it ended, and the tool calls it had already made.
 */
import type { Db } from '../db/db.ts';
import type { TurnLimit } from './contract.ts';

/** Tool calls a resumed turn is told of, the newest ones. */
const LISTED = 30;
const INPUT_CHARS = 300;

export interface Begun {
  /** The parts the answer has so far. */
  readonly blocks: number;
  /** The tool calls the turns made, in order. */
  readonly calls: readonly { readonly call: string; readonly name: string; readonly input: unknown; readonly ended: boolean }[];
  /** The limit that ended it; none when its host stopped under it. */
  readonly limit?: TurnLimit;
}

/** What a message's turns wrote before the newest of them was cut short: `turns`, the newest first. */
export async function turnSoFar(db: Db, conversationId: string, turns: readonly string[]): Promise<Begun> {
  const rows = await db.query<{ kind: string; block: number | null; call: string | null; name: string | null; input: unknown; limit: TurnLimit | null }>(
    `with own as (
       select e.seq, e.body from sprout_events e
        where e.conversation_id = $1 and e.body->>'turn' = any($2::text[]) and (e.body->>'kind' in ('text', 'thinking', 'tool.started') or (e.body->>'kind' = 'turn.ended' and e.body->>'turn' = $3)))
     select body->>'kind' as kind, (body->>'block')::int as block, body->>'call' as call, body->>'name' as name, body->'input' as input, body->>'limit' as limit
       from (select seq, body from own
             union all
             select e.seq, e.body from sprout_events e
              where e.conversation_id = $1 and e.body->>'kind' = 'tool.ended' and e.body->>'call' in (select body->>'call' from own where body->>'kind' = 'tool.started')) x
      order by seq`,
    [conversationId, [...turns], turns[0]],
  );
  const calls = new Map<string, { call: string; name: string; input: unknown; ended: boolean }>();
  let blocks = 0;
  let limit: TurnLimit | null = null;
  for (const r of rows) {
    if (r.block !== null) blocks = Math.max(blocks, Number(r.block) + 1);
    if (r.kind === 'tool.started' && r.call) calls.set(r.call, { call: r.call, name: r.name ?? '', input: r.input, ended: false });
    if (r.kind === 'turn.ended') limit = r.limit;
    const open = r.kind === 'tool.ended' && r.call ? calls.get(r.call) : undefined;
    if (open) {
      open.ended = true;
      open.input = r.input ?? open.input;
    }
  }
  return { blocks, calls: [...calls.values()], ...(limit ? { limit } : {}) };
}

const brief = (input: unknown): string => {
  const text = JSON.stringify(input) ?? '';
  return text.length > INPUT_CHARS ? `${text.slice(0, INPUT_CHARS - 1)}…` : text;
};

export const ENDED: Readonly<Record<TurnLimit, string>> = {
  steps: 'reached the most steps one stretch of work may take',
  cost: 'reached the most one stretch of work may take',
  budget: 'spent all its person gave the work',
  allowance: 'reached a limit an admin set on what agents may use',
};

/** What Sprout reads when it goes on with a turn: the message that turn answered, why it ended, and what it had already done. `own` is what the person wrote to say so, when they did. */
export function resumeText(ask: string, begun: Begun, own?: string): string {
  if (begun.blocks === 0 && begun.calls.length === 0 && own === undefined) return ask;
  const calls = begun.calls.slice(-LISTED).map((c) => `- ${c.name} ${brief(c.input)}${c.ended ? '' : ' (no result came back: it may or may not have run)'}`);
  const why = begun.limit
    ? `your turn on the message below ${ENDED[begun.limit]} and ended before the work was done. Its person now has you go on with that work, and no other. Go on from where that turn stopped, and do not start it again. Anything said between then and now was answered on its own.`
    : 'the server you ran on stopped while you worked on the message below, and you may remember none of that work. The person saw what you wrote until then. Answer the message again from its start.';
  return [
    `[From the hub, not the person: ${why}`,
    ...(calls.length ? ['Before it stopped you made these tool calls:', ...calls, 'Do not make again a call that changed something, unless you first read that the change is missing.'] : []),
    ']',
    '',
    ask,
    ...(own === undefined ? [] : ['', '[From the hub: what the person says now, about that work:]', '', own]),
  ].join('\n');
}
