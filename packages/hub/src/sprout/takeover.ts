/**
 * A turn the hub cut short goes on when its person presses Resume. Its
 * host may remember none of it, so Sprout reads the message again with the
 * tool calls the turn had already made. The turn keeps its id and its rows.
 */
import type { Db } from '../db/db.ts';

/** Tool calls a resumed turn is told of, the newest ones. */
const LISTED = 30;
const INPUT_CHARS = 300;

export interface Begun {
  /** Whether the turn's start was written. */
  readonly started: boolean;
  /** The parts the answer has so far. */
  readonly blocks: number;
  /** The tool calls the turn made, in order. */
  readonly calls: readonly { readonly call: string; readonly name: string; readonly input: unknown; readonly ended: boolean }[];
}

/** What a turn wrote before it was cut short. */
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

/** Whether the turn did anything a person or Sprout could see before it was cut short. */
export function didWork(b: Begun): boolean {
  return b.blocks > 0 || b.calls.length > 0;
}

const brief = (input: unknown): string => {
  const text = JSON.stringify(input) ?? '';
  return text.length > INPUT_CHARS ? `${text.slice(0, INPUT_CHARS - 1)}…` : text;
};

/** What Sprout reads when it goes on with a turn: the message again, and what it had already done. */
export function resumeText(text: string, begun: Begun): string {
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
