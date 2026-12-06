/**
 * A turn that goes on after its engine copy (VAN-5033 point 7). A copy
 * that is told to stop hands its turn over: it ends the turn's work, Claude
 * Code keeps its transcript, and the next copy tells Sprout to go on from
 * where it was. A copy that dies hands nothing over, and Claude Code keeps
 * a turn's transcript only when the turn ends, so the next copy gives
 * Sprout the message again with the tool calls it had already made. Either
 * way the turn keeps its id, its rows, and what it had spent of its limits.
 */
import type { Db } from '../db/db.ts';

/** A turn moves to another copy this many times; one more and it ends as failed. */
export const MAX_MOVES = 2;
/** A stopping copy waits this long for Claude Code to end a turn it hands over; after that the next copy begins the answer again. */
export const HAND_MS = 15_000;
/** Tool calls a moved turn is told of, the newest ones. */
const LISTED = 30;
const INPUT_CHARS = 300;

export const TOO_MANY_MOVES = 'The hub restarted too many times while this turn ran. Resume goes on with it.';

export interface Begun {
  /** Whether the turn's start was written. */
  readonly started: boolean;
  /** The parts the answer has so far: the next copy numbers on from here. */
  readonly blocks: number;
  /** The tool calls the turn made, in order. */
  readonly calls: readonly { readonly call: string; readonly name: string; readonly input: unknown; readonly ended: boolean }[];
}

/** What a turn wrote before its copy left it. */
export async function turnSoFar(db: Db, conversationId: string, turn: string): Promise<Begun> {
  const rows = await db.query<{ kind: string; block: number | null; call: string | null; name: string | null; input: unknown }>(
    `select e.body->>'kind' as kind, (e.body->>'block')::int as block, e.body->>'call' as call, e.body->>'name' as name, e.body->'input' as input
       from sprout_events e
      where e.conversation_id = $1
        and e.seq >= (select min(s.seq) from sprout_events s where s.conversation_id = $1 and s.body->>'kind' = 'turn.started' and s.body->>'turn' = $2)
        and e.body->>'kind' in ('turn.started', 'text', 'thinking', 'tool.started', 'tool.ended')
      order by e.seq`,
    [conversationId, turn],
  );
  const calls = new Map<string, { call: string; name: string; input: unknown; ended: boolean }>();
  let blocks = 0;
  for (const r of rows) {
    if (r.block !== null) blocks = Math.max(blocks, Number(r.block) + 1);
    if (r.kind === 'tool.started' && r.call) calls.set(r.call, { call: r.call, name: r.name ?? '', input: r.input, ended: false });
    const open = r.kind === 'tool.ended' && r.call ? calls.get(r.call) : undefined;
    if (open) open.ended = true;
  }
  return { started: rows.length > 0, blocks, calls: [...calls.values()] };
}

/** Whether the turn did anything a person or Sprout could see before its copy left it. */
export function didWork(b: Begun): boolean {
  return b.blocks > 0 || b.calls.length > 0;
}

const brief = (input: unknown): string => {
  const text = JSON.stringify(input) ?? '';
  return text.length > INPUT_CHARS ? `${text.slice(0, INPUT_CHARS - 1)}…` : text;
};

/**
 * What Sprout reads when it goes on with a turn another copy began. Handed
 * over, it remembers the turn and goes on. Otherwise it may remember none
 * of it, so it reads the message again and what it had already done.
 */
export function resumeText(text: string, handed: boolean, begun: Begun): string {
  if (handed) return "[From the hub, not the person: the server you ran on restarted while you worked on the person's last message. Go on from where you stopped and finish it. A tool call that was cut off did not come back with a result: make it again only if you still need it.]";
  if (!didWork(begun)) return text;
  const calls = begun.calls.slice(-LISTED).map((c) => `- ${c.name} ${brief(c.input)}${c.ended ? '' : ' (no result came back: it may or may not have run)'}`);
  return [
    '[From the hub, not the person: the server you ran on stopped while you worked on the message below, and you may remember none of that work. The person saw what you wrote until then. Answer the message again from its start.',
    ...(calls.length ? ['Before it stopped you made these tool calls:', ...calls, 'Do not make again a call that changed something, unless you first read that the change is missing.'] : []),
    ']',
    '',
    text,
  ].join('\n');
}
