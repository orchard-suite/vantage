/**
 * A question for the person from a host that cannot relay one (it named
 * `cannot: answer`, docs/host-contract.md). Its agent's question tool still
 * waits in the host's own window, where a person reading the conversation
 * in Vantage never looks. The hub draws the card from the tool's call, and
 * carries the answer the one way such a host takes: it stops the turn and
 * sends the answer as the person's next message.
 */
import { isAsk } from '@vantage/host/contract';
import type { Answer, Ask, EventBody } from './contract.ts';
import type { Shows } from './hosted-events.ts';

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
