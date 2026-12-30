/**
 * An agent's words on their way into its conversation, with the marks its
 * facts carry taken out (fact-marks.ts). What a piece leaves open waits on the
 * conversation's row for the next, which may reach another server.
 */
import type { EventBody } from './contract.ts';
import type { Hosted } from './hosted-row.ts';
import { leftOpen, takeMarks } from './fact-marks.ts';

type Words = Extract<EventBody, { kind: 'text' }>;

/** One more piece of the agent's words, joined to the last where it goes on from it. */
export function addWords(bodies: EventBody[], at: Pick<Hosted, 'marks'>, e: { readonly turn: string; readonly block: number; readonly delta: string }): void {
  const { text, marks, state } = takeMarks(at.marks, e.turn, e.block, e.delta);
  at.marks = state;
  say(bodies, { kind: 'text', turn: e.turn, block: e.block, delta: text, ...(marks.length ? { marks } : {}) });
}

/** What the words before an event still held, once that event ends them. */
export function endWords(bodies: EventBody[], at: Pick<Hosted, 'marks'>, e: { readonly kind: string; readonly turn?: string; readonly block?: number }): void {
  const was = at.marks;
  if (!was || !['text', 'thinking', 'tool.started', 'turn.started', 'turn.ended', 'session.ended'].includes(e.kind)) return;
  if (e.kind === 'text' && e.turn === was.turn && e.block === was.block) return;
  at.marks = null;
  say(bodies, { kind: 'text', turn: was.turn, block: was.block, delta: leftOpen(was) });
}

function say(bodies: EventBody[], e: Words): void {
  if (!e.delta && !e.marks) return;
  const last = bodies.at(-1);
  if (last?.kind !== 'text' || last.turn !== e.turn || last.block !== e.block) {
    bodies.push(e);
    return;
  }
  const marks = [...(last.marks ?? []), ...(e.marks ?? []).map((m) => ({ ...m, at: m.at + last.delta.length }))];
  bodies[bodies.length - 1] = { ...last, delta: last.delta + e.delta, ...(marks.length ? { marks } : {}) };
}
