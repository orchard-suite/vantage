/**
 * How a builder's work went before now (VAN-5106), for the preview hub: the
 * stretches it worked, its steps a few minutes at a time, and the question
 * that held it between two of them. Written into its conversation before
 * the turn it is on, so its lane on the item and over its chat has a shape.
 */
import type { Db } from '../packages/hub/src/db/db.ts';
import type { EventBody } from '../packages/hub/src/sprout/contract.ts';
import { append } from '../packages/hub/src/sprout/store.ts';

/** One stretch: how many minutes ago it began, how long it ran, its steps for each five minutes, and the question it stopped on. */
export interface Worked {
  readonly ago: number;
  readonly minutes: number;
  readonly steps: readonly number[];
  readonly asked?: string;
}

const FILES = ['shop/slips/slip.ts', 'shop/driver/stop.tsx', 'shop/slips/code.ts', 'shop/driver/scan.tsx'];

function step(turn: string, n: number): EventBody[] {
  const call = `${turn}-${n}`;
  const file = FILES[n % FILES.length]!;
  const [name, input, text] = ([['Read', { file_path: file }, 'export function slip(order: Order): Page'], ['Edit', { file_path: file, old_string: 'number(order)', new_string: 'code(order)' }, 'Changed.'], ['Bash', { command: 'bun test shop/slips', description: 'Run the slip tests' }, '14 pass']] as const)[n % 3]!;
  return [{ kind: 'tool.started', turn, call, name, input }, { kind: 'tool.ended', call, output: text, error: false }];
}

/** Writes the steps of one turn, and when each of its events happened. */
async function written(db: Db, chat: string, bodies: readonly (readonly [ago: number, body: EventBody])[]): Promise<void> {
  const events = await append(db, chat, bodies.map(([, b]) => b));
  await db.query('update sprout_events e set at = now() - make_interval(secs => x.ago) from unnest($2::bigint[], $3::float8[]) x(seq, ago) where e.conversation_id = $1 and e.seq = x.seq', [chat, events.map((e) => e.seq), bodies.map(([ago]) => ago * 60)]);
}

/** The steps of a stretch, spread over its minutes. */
export const stepsAt = (turn: string, w: Worked): (readonly [number, EventBody])[] => {
  let n = 0;
  return w.steps.flatMap((count, i) => Array.from({ length: count }, (_, k) => step(turn, n++).map((b) => [Math.max(0, w.ago - Math.min(w.minutes, i * 5 + (k * 5) / count)), b] as const)).flat());
};

/** Writes each stretch a builder worked before now, oldest first. */
export async function seedWorked(db: Db, chat: string, all: readonly Worked[]): Promise<void> {
  // The conversation is as old as the work in it.
  await db.query('update sprout_conversation_rows set created_at = least(created_at, now() - make_interval(mins => $2)) where id = $1', [chat, Math.max(0, ...all.map((w) => w.ago))]);
  for (const [i, w] of all.entries()) {
    const turn = `${chat}-w${i}`;
    const end = w.ago - w.minutes;
    const next = all[i + 1]?.ago;
    const ask = `${turn}-ask`;
    const usd = Math.round(w.steps.reduce((a, b) => a + b, 0) * 3.4) / 100;
    await written(db, chat, [
      [w.ago, { kind: 'state', state: 'working' }],
      [w.ago, { kind: 'turn.started', turn, model: 'claude-sonnet' }],
      ...stepsAt(turn, w),
      ...(w.asked ? ([[end, { kind: 'ask', ask, turn, body: { kind: 'question', questions: [{ question: w.asked, header: 'Needs your answer', multiSelect: false, options: [{ label: 'Yes', description: 'It goes on.' }, { label: 'No', description: 'It leaves that part out.' }] }] } }]] as const) : []),
      [end, { kind: 'turn.ended', turn, outcome: 'done', model: 'claude-sonnet', tokens: { input: 52_000, output: 9_400, cacheRead: 410_000, cacheWrite: 31_000 }, costUsd: usd, ms: w.minutes * 60_000 }],
      ...(w.asked && next !== undefined ? ([[next, { kind: 'ask.answered', ask, answer: { answers: { [w.asked]: 'Yes' } } }]] as const) : []),
    ]);
    await db.query(
      `insert into sprout_turn_rows (id, org_id, user_id, conversation_id, model, outcome, input_tokens, output_tokens, cost_usd, created_at, run)
       select $2, org_id, user_id, id, 'claude-sonnet', 'done', 52000, 9400, $3::float8, now() - make_interval(mins => $4), 'conversation:' || id from sprout_conversation_rows where id = $1`,
      [chat, turn, usd, end],
    );
  }
}
