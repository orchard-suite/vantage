/**
 * Every question the hub writes itself, in one place (VAN-0014 point 4).
 * The reader is a person back from a month away: each question says what
 * led to it, what each answer starts, and what stays stuck with no answer,
 * and offers choices wherever its answers can be listed. A new hub question
 * is a builder here, so its test reads it with the rest.
 */
import { UNCHECKED_HEAD } from './plan-auto.ts';
import type { Ended, NextWork } from '@vantage/connectors';
import { calendarDay } from '../day.ts';
import { APPROVE, DECLINE, NOT_NOW, type HubQuestion } from './question-shape.ts';
import type { ItemState, LabelValue, Owner } from './state.ts';

/** A person the hub may offer as an owner: who they are, and the name a reader knows them by. */
export interface Candidate {
  readonly owner: Owner;
  readonly name: string;
}

/** The most people one question offers. */
export const CANDIDATES_MAX = 8;

/** What the hub asks each person who asked for a request once it is resolved, or once the hub answered them itself: their yes makes that answer count (targets.ts). */
export const SOLVED_HEAD = 'Did this solve it?';
export const SOLVED = 'Yes, it did';
export const NOT_SOLVED = 'No, not yet';

/** Whether a question is the hub's own of whether a request is solved. It holds nothing up: the work is over, or the team has it either way. */
export const isSolvedAsk = (q: { readonly by?: string | null | undefined; readonly header?: string | undefined }): boolean => (q.by ?? null) === null && q.header === SOLVED_HEAD;

/** Whether what was done solved it, asked of a person who asked for it: `resolved` by its team, or `answered` by the hub alone while the team still has it. `answer` is what the hub answered, so the one who says if it was enough reads it there. */
export function solvedQuestion(key: string, by: 'resolved' | 'answered', rate = false, answer?: string): HubQuestion {
  const done = by === 'resolved';
  return {
    text: done ? `**Did this solve it?** The team closed ${key}, and only you know if it works now.` : `**Did this solve it?** ${answer ?? `${key} has an answer, and only you know if it is enough.`}`,
    shape: {
      header: SOLVED_HEAD,
      ...(rate ? { rate: true as const } : {}),
      ...(done ? {} : { helped: true as const }),
      why: 'Only the person who asked can say if it is solved.',
      before: done ? `You asked for ${key}, and the team says it is done.` : `You asked for ${key}, and it was answered from the help pages before anyone took it up.`,
      silent: done ? `With no answer, ${key} stays solved.` : `With no answer, ${key} stays open, and someone on the team looks at it.`,
      choices: [
        { label: SOLVED, line: done ? 'It works. There is nothing more to do.' : 'That was it. Nobody needs to look at it.', then: done ? `${key} stays solved, and your yes is kept with it.` : `${key} is solved, and nobody takes it up.` },
        { label: NOT_SOLVED, line: done ? 'It goes back to the team. Say what is still wrong, if you can.' : 'The team takes it up. Say what is missing, if you can.', then: done ? `${key} opens again, and the team reads what you wrote.` : `The team takes up ${key}, and reads what you wrote.` },
      ],
    },
  };
}

/** The header the hub asks whether shipped work is done with, and its two answers. */
export const ORPHAN_HEAD = 'Done, or what is left?';
export const DONE = 'It is done';
export const LEFT = 'Work is left';

/**
 * Whether work is left on an item whose commits all shipped, when neither a Done when list nor an open part answers
 * that (VAN-3129, VAN-3191). It marks no pick: the hub knows what shipped, never whether that is all of it.
 */
export function orphanQuestion(key: string): HubQuestion {
  return {
    text: `**Is ${key} done?** Everything made for it has gone out in a release. It has no list that says when it is done, so the hub cannot tell whether work is left.`,
    shape: {
      header: ORPHAN_HEAD,
      why: 'It has no next step, so no person or agent picks it up until you say.',
      before: `Every change made for ${key} went out in a release. Nobody marked it done. With a list of what done means, the hub would close it itself; it has none.`,
      silent: `With no answer, ${key} stays open and nobody works on it.`,
      choices: [
        { label: DONE, line: 'Close it as shipped.', then: `Your agents read your answer the next time one starts, and close ${key}.` },
        { label: LEFT, line: 'Say what is left in the box below.', then: `Your agents read your answer the next time one starts, add what you said to ${key}, and go on with it.` },
      ],
    },
  };
}

const STANDS: Readonly<Record<ItemState['class'], string>> = { 'not-started': 'not started yet', 'in-progress': 'being worked on', done: 'done', parked: 'dropped' };

/** Where the work that took its place stands, in words anyone follows. */
export const nextStands = (n: Pick<NextWork, 'class'>): string => STANDS[n.class];

/** The header the hub asks what becomes of a request with, once its work was all dropped. */
export const DROPPED_HEAD = 'Its work was dropped';
/** The header the hub asks whether to drop work with, once every part of it was dropped. */
export const PARTS_DROPPED_HEAD = 'Every part was dropped';

/** A piece of a request's work that was dropped: what the hub knows of it and how it ended. */
export interface DroppedWork extends Partial<Omit<Ended, 'next'>> {
  readonly key: string;
  readonly title?: string;
  readonly url?: string;
  readonly next: readonly NextWork[];
}

/** The most pieces one question names, and the most of each reason. */
const PIECES_MAX = 3;
const REASON_MAX = 280;

const oneLine = (text: string, most: number): string => {
  const t = text.replace(/\s+/g, ' ').trim();
  return t.length > most ? `${t.slice(0, most - 3).trimEnd()}...` : t;
};
const thing = (w: { readonly key: string; readonly title?: string | undefined; readonly url?: string | undefined }): string => {
  const name = w.title ? `${w.key} (${oneLine(w.title, 120)})` : w.key;
  return w.url ? `[${name}](${w.url})` : name;
};

/** Each dropped piece as a question tells it: how it ended and why, and what took its place; with the keys of all that did. */
function piecesTold(work: readonly DroppedWork[]): { readonly told: string[]; readonly instead: string } {
  const told = work.slice(0, PIECES_MAX).map((w) => {
    const end = w.state ? `${w.state}${w.on ? ` on ${calendarDay(w.on, w.on)}` : ''}` : 'Dropped';
    const next = w.next.map((n) => `${thing(n)}, ${nextStands(n)}`).join('; ');
    return `- ${thing(w)}. ${end}${w.why ? `: "${oneLine(w.why, REASON_MAX)}"` : '.'}${next ? ` Work that carries it on: ${next}.` : ''}`;
  });
  return { told: [told.join('\n'), ...(work.length > PIECES_MAX ? [`And ${work.length - PIECES_MAX} more.`] : [])], instead: [...new Set(work.flatMap((w) => w.next).map((n) => n.key))].slice(0, PIECES_MAX).join(', ') };
}

/** Whether to drop open work once every part of it was dropped: nothing under it shipped, so the hub never calls it done itself. */
export function droppedPartsQuestion(key: string, work: readonly DroppedWork[]): HubQuestion {
  const one = work.length === 1;
  const { told, instead } = piecesTold(work);
  return {
    text: [`**Should ${key} be dropped too?** ${one ? 'Its only part was' : work.length === 2 ? 'Both of its parts were' : `All ${work.length} of its parts were`} dropped, and nothing made for it has shipped.`, one ? 'The part that was dropped:' : 'The parts that were dropped:', ...told].join('\n\n'),
    shape: {
      header: PARTS_DROPPED_HEAD,
      why: `${key} still reads as open work, and no part of it is left to do.`,
      before: `${key} was split into ${one ? 'one part' : `${work.length} parts`}. ${one ? 'It was' : work.length === 2 ? 'Both were' : 'All of them were'} dropped, so nothing is left that would finish ${key}.`,
      silent: `With no answer, ${key} stays open and nobody works on it.`,
      choices: [
        { label: 'Drop it', line: 'It will not be done.', then: `Your agents read your answer the next time one starts, and drop ${key}.` },
        { label: 'Keep it open', line: instead ? `${instead} carries it on, or say what is left in the box below.` : 'It is still wanted. Say what is left in the box below.', then: `Your agents read your answer the next time one starts, and give ${key} the parts it still needs.` },
        { label: DONE, line: 'It was finished without its parts. Say how in the box below.', then: `Your agents read your answer the next time one starts, and close ${key} as done with your words.` },
      ],
    },
  };
}

/**
 * What becomes of a request under way whose work was all dropped
 * (VAN-3155): the asker still waits, and nothing is left to ship. It names
 * each piece, how it ended and why, and what took its place, so the reader
 * need open nothing to answer.
 */
export function droppedWorkQuestion(key: string, work: readonly DroppedWork[]): HubQuestion {
  const one = work.length === 1;
  const { told, instead } = piecesTold(work);
  return {
    text: [`**What happens to ${key} now?** You took it on, but its work was dropped. Nobody is building it, and whoever asked for it has not been told.`, one ? 'The work that was dropped:' : `The ${work.length} pieces of work that were dropped:`, ...told].join('\n\n'),
    shape: {
      header: DROPPED_HEAD,
      why: `${key} reads Under way to whoever asked for it, and nothing will finish it.`,
      before: `${key} was taken on, and ${one ? 'one piece of work was' : `${work.length} pieces of work were`} to finish it. ${one ? 'It was' : 'All of them were'} dropped, so nobody is working on it.`,
      silent: `With no answer, ${key} stays Under way and whoever asked for it is never told.`,
      choices: [
        instead
          ? { label: 'Wait for the new work', line: `Keep ${key} open until ${instead} is done.`, then: `Your agents link ${instead} as the work of ${key}. It reads Under way until that is done.` }
          : { label: 'Start the work again', line: `Keep ${key} open, and have the work done after all.`, then: `Your agents reopen the dropped work, or file new work that links came-from ${key}.` },
        { label: 'Decline it', line: 'Tell them it will not be done. Say why in the box below.', then: `Your agents decline ${key} with your words, and whoever asked may answer back.` },
        { label: 'Resolve it', line: 'Tell them what they can use today. Say what in the box below.', then: `Your agents resolve ${key} with your words, and whoever asked reads them.` },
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
      before: `When ${key} was planned, this was written down as a step only a person can confirm. No agent can check it, so the hub asks you.`,
      silent: `With no answer, ${key} keeps waiting on you and cannot finish.`,
      choices: [
        { label: 'Yes, it is so', line: 'This step is settled.', then: `${key} counts the step as settled. Your agents read your answer the next time one starts, and go on.` },
        { label: 'No, not yet', line: 'This step is still open. Say what is missing in the box below.', then: `${key} stays open. Your agents read what you said the next time one starts.` },
      ],
    },
  };
}

/** The header the hub asks about an item its agents stopped on with. */
export const STOPPED_HEAD = 'Try again, or let it go?';
/** The answer that starts a stopped item once more. */
export const TRY_AGAIN = 'Try it again';
/** What the hub does with that answer, where it has a machine to start the item on. */
export const STARTS_NOW = 'The hub starts the item again at once.';
/** The answer that takes a stopped item's go back: the hub no longer carries it. */
export const LET_GO = 'Let it go';

/**
 * Whether to try again an item whose run stopped more than once (VAN-5041 point 11), asked on that item. `goal` names
 * it as a link, and `within` the running plan it is a piece of, which goes on with its other work meanwhile; none for
 * work started outside a plan. `ends` says how each run ended, and `host` whether the hub has a machine to start the
 * item on itself (VAN-3191). The check acts on the answer: one starts the item again, the other takes its go back.
 */
export function stoppedQuestion(within: string | undefined, goal: string, tries: number, ends: readonly string[] = [], host = true): HubQuestion {
  const how = ends.length ? `\n\n${ends.map((e) => `- ${e}`).join('\n')}` : ' Each time the agent stopped before the work was done.';
  const again = host ? 'An agent starts on the item once more.' : 'Your session starts it again. The hub cannot: no machine of yours is a host.';
  const hosts = host ? '' : ' To let the hub start work by itself, make a machine a host under Your machines in Vantage.';
  return {
    text: `**Try ${goal} again, or let it go?** An agent started work on it ${tries} times and stopped each time.${how}`,
    shape: {
      header: STOPPED_HEAD,
      why: 'No agent starts this item again until you say.',
      before: within ? `This item is one piece of ${within}. Agents stopped on it ${tries} times, so the hub starts it no more. The rest of it goes on without waiting.${hosts}` : `You started this item, and agents stopped on it ${tries} times, so the hub starts it no more. The rest of your work goes on without waiting.${hosts}`,
      silent: `With no answer, the item is not started again${within ? `, and ${within} stays open for it` : ''}.`,
      choices: [
        { label: TRY_AGAIN, line: again, then: host ? STARTS_NOW : 'The conversation that started it reads your answer and starts the item again.' },
        { label: LET_GO, line: within ? `The item leaves ${within}, and nothing starts it. The item itself stays open.` : 'Nothing starts the item any more. It stays open, for you to start again.', then: 'The hub stops carrying it at once. No agent works on it until you start it again.' },
      ],
    },
  };
}

/** How often a question of `stoppedQuestion` says its item stopped, and how the last run on it ended: read from the words that builder writes. */
export function stopsIn(text: string): { readonly tries: number; readonly last?: string } | undefined {
  const n = /work on it (\d+) times/.exec(text)?.[1];
  if (!n) return undefined;
  const last = text.split('\n').filter((l) => l.startsWith('- ')).at(-1)?.replace(/^- .*?\d\d [AP]M(?: [A-Z]{2,4})?: /, '');
  return { tries: Number(n), ...(last ? { last: last.charAt(0).toLowerCase() + last.slice(1) } : {}) };
}

/** The header the hub asks a request's owner with, once its last follow-up brought no answer. */
export const FOLLOW_HEAD = 'They did not answer';
export const ASK_AGAIN = 'Ask them again';
export const RESOLVE_IT = 'Resolve it';
export const WITHDRAW_IT = 'Withdraw it';

/** Whether a question is the hub's own of what becomes of a request nobody answered on. */
export const isFollowAsk = (q: { readonly by?: string | null | undefined; readonly header?: string | undefined }): boolean => (q.by ?? null) === null && q.header === FOLLOW_HEAD;

/**
 * What becomes of a request whose asker never answered (VAN-3163 point 5),
 * asked of its owner after the last follow-up. `sent` is how many they got,
 * `days` how long each waited, and `asked` what the team waits to hear.
 * `may` holds the ends its lifecycle draws from where it stands.
 */
export function followQuestion(key: string, title: string, o: { readonly sent: number; readonly days: number; readonly asked?: string | undefined; readonly may: readonly (typeof RESOLVE_IT | typeof WITHDRAW_IT)[] }): HubQuestion {
  const times = o.sent === 1 ? 'once' : o.sent === 2 ? 'twice' : `${o.sent} times`;
  const days = `${o.days} working day${o.days === 1 ? '' : 's'}`;
  return {
    text: [`**What becomes of ${key}: ${oneLine(title, 200)}?** Whoever asked for it has not answered.`, ...(o.asked ? [`You wait to hear this: "${oneLine(o.asked, WORDS_MAX)}"`] : [])].join('\n\n'),
    shape: {
      header: FOLLOW_HEAD,
      why: 'Nobody writes to them again until you say, and the request cannot go on without their answer.',
      before: `The team asked them something and followed up ${times}. They had ${days} to answer each time, and said nothing.`,
      silent: `With no answer, ${key} stays open and nothing more is sent.`,
      choices: [
        { label: ASK_AGAIN, line: 'Give them one more chance to answer.', then: 'One more follow-up is written at once. It waits on the request for you to read and send.' },
        ...(o.may.includes(RESOLVE_IT) ? [{ label: RESOLVE_IT, line: 'The work is done as far as you can tell.', then: 'It closes as resolved. They read that it closed because nobody answered, and that they can open it again.' }] : []),
        ...(o.may.includes(WITHDRAW_IT) ? [{ label: WITHDRAW_IT, line: 'They no longer seem to need it.', then: 'It closes as withdrawn. They read that it closed because nobody answered, and that they can ask again.' }] : []),
      ],
    },
  };
}

/** The two answers to a plan whose check could not be done. */
export const CHECK_AGAIN = 'Check it again';
export const START_UNCHECKED = 'Start without the check';

/** Whether a plan that starts by itself may start with no check, when the check of its day could not be done: `title` is the plan, `n` how many items wait in it, and `why` what stopped the check. */
export function uncheckedQuestion(title: string, n: number, why: string): HubQuestion {
  const [items, they] = n === 1 ? ['1 item', 'it still holds'] : [`${n} items`, 'they still hold'];
  return {
    text: `**Start "${title}" without its check?** An agent reads the ${items} in it first, to see that ${they}. This morning it could not: ${why}`,
    shape: {
      header: UNCHECKED_HEAD,
      why: 'You picked the day this work starts. It never starts unchecked unless you say so.',
      before: 'You put this work off to a day, and that day is here.',
      silent: 'With no answer, nothing in it starts.',
      choices: [
        { label: CHECK_AGAIN, line: 'The check runs once more. If nothing has to change, the work starts by itself.', pick: true, because: 'The work may be out of date, and the check finds that before anything is built.', then: 'An agent starts to read the work now.' },
        { label: START_UNCHECKED, line: 'The work starts now, as it was written when you put it off.', then: 'Each item that waits on nothing starts at once.' },
      ],
    },
  };
}

/** The header the hub asks for the yes a start waits on with. */
export const MAY_START_HEAD = 'May a builder start?';
/** The most items the question names before it counts the rest. */
const NAMED_MAX = 4;

/**
 * Whether work may start that someone asked for who may not start builders in its space (VAN-2045). It goes to
 * the people who may: `who` asked, `space` is where the work sits, `items` are the items as links with their
 * titles, and `within` the plan they start in, where the reader may open it. The first choice is the yes: each
 * item starts in the name of whoever gives it.
 */
export function mayStartQuestion(who: string, space: string, items: readonly string[], within?: string): HubQuestion {
  const one = items.length === 1;
  const [it, they, They] = one ? ['it', 'it', 'It'] : ['them', 'they', 'They'];
  const more = items.length - NAMED_MAX;
  const list = one ? '' : `\n\n${items.slice(0, NAMED_MAX).map((i) => `- ${i}`).join('\n')}${more > 0 ? `\n- and ${more} more` : ''}`;
  return {
    text: `**Start ${one ? items[0]! : `these ${items.length} items`}?** ${who} asked for ${one ? 'a builder on it' : 'builders on them'}${within ? `, in ${within}` : ''}.${list}`,
    shape: {
      header: MAY_START_HEAD,
      why: `You may start builders in ${space}. ${who} may not, so ${they} ${one ? 'waits' : 'wait'} for a yes.`,
      before: `${who} pressed Start on ${one ? 'this item' : 'these items'}. In ${space} only its owner and the people they picked start builders, and you are one of them.`,
      silent: `With no answer, no builder starts on ${it}, and ${who} keeps waiting.`,
      choices: [
        { label: one ? 'Yes, start it' : 'Yes, start them', line: `${They} ${one ? 'starts' : 'start'} in your name, on your machine and your spend.`, then: `A builder starts on ${one ? 'it' : 'each'} as soon as one is free and nothing ${they} ${one ? 'waits' : 'wait'} on is open.` },
        { label: NOT_NOW, line: `Nothing starts. ${They} ${one ? 'stays' : 'stay'} open.`, then: `${who} sees that nothing started, and may ask again later.` },
      ],
    },
  };
}

/** The header the hub asks a request's approver with. */
export const APPROVE_HEAD = 'Do you approve this?';

/** The most of a request's own words an approver's question quotes. */
const WORDS_MAX = 400;

/**
 * Whether an approver says yes to a request (VAN-3155 point 8). It goes to a
 * person who may read nothing else of the space, so it holds the request's
 * own public words: `type` is its type as people read it, `asked` what its
 * form was filled in with, and `words` what the asker wrote.
 */
export function approveQuestion(key: string, title: string, type: string, asked: readonly { readonly title: string; readonly value: LabelValue }[], words = ''): HubQuestion {
  const filled = asked.map((a) => `- ${a.title}: ${oneLine(Array.isArray(a.value) ? a.value.join(', ') : String(a.value), 200)}`);
  return {
    text: [`**Do you approve ${key}: ${oneLine(title, 200)}?** It is a request of the type "${type}".`, ...(words ? [`They wrote: "${oneLine(words, WORDS_MAX)}"`] : []), ...(filled.length ? [`They filled in:\n${filled.join('\n')}`] : [])].join('\n\n'),
    shape: {
      header: APPROVE_HEAD,
      why: 'The team may not take this on until every approver says yes, and you are one of them.',
      before: `Someone asked the team for this. A request of the type "${type}" waits for its approvers before the team may accept it.`,
      silent: `With no answer, ${key} keeps waiting, and whoever asked for it reads that it waits for you.`,
      choices: [
        { label: APPROVE, line: 'You are fine with it. The team decides when to do it.', then: 'Once every approver has said yes, the team can accept it.' },
        { label: DECLINE, line: 'It is turned down. Say why in the box.', then: 'The request is declined at once. Whoever asked reads your reason, and may answer back.' },
      ],
    },
  };
}

/** The header the hub asks the approver of a reply with. */
export const REPLY_HEAD = 'May this reply go out?';

/**
 * Whether an approver says yes to the words of a reply (VAN-3163 point 4).
 * They may read nothing else of the space, so it holds the whole reply, the
 * names of its files, and the request's own public words.
 */
export function replyQuestion(key: string, title: string, draft: { readonly text: string; readonly files: readonly string[] }, words = ''): HubQuestion {
  return {
    text: [`**May this reply to ${key}: ${oneLine(title, 200)} go out?**`, draft.text, ...(draft.files.length ? [`It goes with ${draft.files.length === 1 ? 'a file' : `${draft.files.length} files`}: ${draft.files.join(', ')}.`] : []), ...(words ? [`It answers this: "${oneLine(words, WORDS_MAX)}"`] : [])].join('\n\n'),
    shape: {
      header: REPLY_HEAD,
      why: 'A reply like this goes out only after its approvers read it, and you are one of them.',
      before: 'The team wrote a reply to a request. It is a draft, and whoever asked has not seen it.',
      silent: `With no answer, the reply to ${key} stays a draft, and whoever asked hears nothing yet.`,
      choices: [
        { label: APPROVE, line: 'You are fine with these words.', then: 'Once every approver has said yes, someone on the team can send it.' },
        { label: DECLINE, line: 'It may not go out as it reads. Say why in the box.', then: 'The team reads your reason and changes the reply. You are asked again about the new words.' },
      ],
    },
  };
}
