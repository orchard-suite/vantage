/**
 * A question for the person from a host that cannot relay one (it named
 * `cannot: answer`, docs/host-contract.md). Its agent's question tool still
 * waits in the host's own window, where a person reading the conversation
 * in Vantage never looks. The hub draws the card from the tool's call, and
 * carries the answer the one way such a host takes: it stops the turn and
 * sends the answer as the person's next message. A question the person
 * answers in the host's window instead closes its card when the tool ends.
 */
import { isAsk } from '@vantage/host/contract';
import type { Db } from '../db/db.ts';
import type { Answer, Ask, EventBody } from './contract.ts';
import type { Shows } from './hosted-events.ts';
import { waitingAsk } from './store.ts';

/** Claude Code's tools that wait on the person: its question tool and the plan it wants taken. */
const ASKING: Readonly<Record<string, (input: Record<string, unknown>) => unknown>> = {
  AskUserQuestion: (input) => ({ kind: 'question', questions: input['questions'] }),
  ExitPlanMode: (input) => ({ kind: 'plan', plan: input['plan'] }),
};

/** The card a tool call draws when it waits on the person, and the wait it puts the conversation in; nothing for any other event. */
export function askOfCall(e: Shows): EventBody[] {
  if (e.kind !== 'tool.started') return [];
  const of = ASKING[e.name];
  if (!of || typeof e.input !== 'object' || e.input === null) return [];
  const ask = of(e.input as Record<string, unknown>);
  return isAsk(ask) ? [{ kind: 'ask', ask: e.call, turn: e.turn, body: ask as Ask }, { kind: 'state', state: 'waiting' }] : [];
}

/** A card whose call ended on the host closes with what the person answered there, and the turn works on; nothing when no card waits on the call, as when the person answered it in Vantage. `pending` holds what the hub has yet to write. */
export async function closedAsk(db: Db, conversationId: string, e: Shows, pending: readonly EventBody[]): Promise<EventBody[]> {
  if (e.kind !== 'tool.ended') return [];
  const drawn = pending.find((b) => b.kind === 'ask' && b.ask === e.call);
  const ask = drawn?.kind === 'ask' ? drawn.body : await waitingAsk(db, conversationId, e.call);
  return ask ? [{ kind: 'ask.answered', ask: e.call, answer: answerOfEnd(ask, e.output, e.error) }, { kind: 'state', state: 'working' }] : [];
}

/** The answer a card closes with when its call ended on the host, read from what the tool told the agent: Claude Code writes each answer as "question"="answer". */
export function answerOfEnd(ask: Ask, output: string, error: boolean): Answer {
  if (ask.kind === 'plan') return { allow: !error };
  const answers: Record<string, string> = {};
  for (const q of ask.kind === 'question' ? ask.questions : []) {
    const m = new RegExp(`"${escaped(q.question)}"="(.*?)"(?=[,.\\s]|$)`, 's').exec(output);
    if (m?.[1] !== undefined) answers[q.question] = m[1];
  }
  return Object.keys(answers).length ? { answers } : { note: error ? 'The question closed on the machine Sprout runs on, with no answer.' : 'Answered on the machine Sprout runs on.' };
}

const escaped = (words: string): string => words.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The answer as the person's next message, for an agent whose question was stopped to bring it. */
export function answerWords(ask: Ask | undefined, answer: Answer): string {
  const lines =
    ask?.kind === 'plan'
      ? [answer.allow ? 'Go ahead with your plan.' : 'Do not go ahead with your plan.']
      : ask?.kind === 'question'
        ? ask.questions.map((q) => `- ${q.question} ${answer.answers?.[q.question] ?? '(no answer)'}`)
        : Object.entries(answer.answers ?? {}).map(([q, a]) => `- ${q} ${a}`);
  const note = answer.note?.trim();
  return [`My answer to the question you asked, from Vantage, where your question tool's card does not reach me:`, ...lines, ...(note ? ['', note] : [])].join('\n');
}
