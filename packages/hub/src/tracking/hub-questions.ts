/**
 * Every question the hub writes itself, in one place (VAN-0014 point 4).
 * The reader is a person back from a month away: each question says what
 * led to it, what each answer starts, and what stays stuck with no answer,
 * and offers choices wherever its answers can be listed. A new hub question
 * is a builder here, so its test reads it with the rest.
 */
import type { HubQuestion } from './question-shape.ts';
import type { Owner } from './state.ts';

/** A person the hub may offer as an owner: who they are, and the name a reader knows them by. */
export interface Candidate {
  readonly owner: Owner;
  readonly name: string;
}

/** The most people one question offers. */
export const CANDIDATES_MAX = 8;

/**
 * Who should own an item no rule gives an owner: the people of its space
 * as choices, the hub's pick first with its reason. Picking one makes them
 * the owner.
 */
export function ownerQuestion(key: string, people: readonly Candidate[], because: string): HubQuestion {
  return {
    text: `**Who should own ${key}?** It has no owner, and nothing says who should be: its scope names no steward, nobody is recorded as asking for it, and its space has no owner.`,
    shape: {
      header: 'Who owns it?',
      why: 'An owner approves its plan and answers its questions. Until it has one, no person or agent picks it up.',
      before: `${key} was filed with no owner, and no rule named one.`,
      silent: `With no answer, ${key} stays as it is and nobody works on it.`,
      choices: people.slice(0, CANDIDATES_MAX).map((c, i) => ({
        label: c.name,
        line: `Makes ${c.name} its owner.`,
        then: `${c.name} owns ${key} from then on, and is asked for whatever it needs next.`,
        owner: c.owner,
        ...(i === 0 ? { pick: true as const, because } : {}),
      })),
    },
  };
}

/** Whether work is left on an item whose commits all shipped with nothing saying whose turn it is (VAN-3129). */
export function orphanQuestion(key: string): HubQuestion {
  return {
    text: `**Is ${key} done?** Every change made for it has shipped, but nobody marked it done or said what is left.`,
    shape: {
      header: 'Done, or what is left?',
      why: 'It has no next step, so no person or agent picks it up until you say.',
      before: `The work on ${key} shipped in a release. Its list of what done means still has open lines, and nobody holds it.`,
      silent: `With no answer, ${key} stays open and nobody works on it.`,
      choices: [
        { label: 'It is done', line: 'Close it as shipped.', then: `Your agents read your answer the next time one runs, and close ${key}.`, pick: true, because: 'Everything made for it has shipped.' },
        { label: 'Work is left', line: 'Say what is left in the box below.', then: `Your agents read your answer the next time one runs, add what you said to ${key}, and go on with it.` },
      ],
    },
  };
}

/** A line of an item's Done when that waited on a person's tick, asked in its own words (VAN-3138). */
export function personLineQuestion(key: string, words: string): HubQuestion {
  return {
    text: words,
    shape: {
      header: 'A step only you can settle',
      why: `${key} cannot finish until you say whether this is so.`,
      before: `${key} listed this as a step for a person to tick. Steps are now met by proof, so the hub asks you instead.`,
      silent: `With no answer, ${key} keeps waiting on you and cannot finish.`,
      words: true,
    },
  };
}

/** Whether to try again a goal of an order whose run stopped more than once (VAN-5049). `goal` names it as a link. */
export function stoppedQuestion(order: string, goal: string, tries: number): HubQuestion {
  return {
    text: `**Try ${goal} again, or let it go?** An agent started on it ${tries} times, and each time the run stopped before the work was done.`,
    shape: {
      header: 'Try again, or let it go?',
      why: `${order} cannot move past this goal until you say.`,
      before: `${order} asked for this goal to be built. The run on it stopped ${tries} times, so the hub stopped starting it.`,
      silent: `With no answer, the goal is not started again, and ${order} waits on it.`,
      choices: [
        { label: 'Try it again', line: 'A new run starts on the goal.', then: `The conversation that keeps ${order} reads your answer and starts the goal again.` },
        { label: 'Let it go', line: 'The goal is left out of the order.', then: `The conversation that keeps ${order} reads your answer and goes on without the goal.` },
      ],
    },
  };
}
