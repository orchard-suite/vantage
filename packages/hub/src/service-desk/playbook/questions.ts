/**
 * Everything a service desk needs to settle to run well (VAN-3223), in
 * twelve parts: each question in plain words, why it matters, the answers
 * to choose from, and the one most desks start on. A new choice is a line
 * here, for every desk; a desk never writes a rule of its own.
 *
 * What an answer does is read from it in `rules.ts`, and a question whose
 * answer is a setting of the space names it in `settings.ts`.
 */
import { clockText, dateText, lengths, lengthText, listed, soonerHours } from './words.ts';

/** What was picked: the choices by id, and each detail's value. */
export interface Answer {
  readonly pick: readonly string[];
  readonly with: Readonly<Record<string, string>>;
}

export interface Choice {
  readonly id: string;
  readonly label: string;
  /** What it is good for, or what it costs. */
  readonly line: string;
  /** Only a service desk offers it. */
  readonly desk?: true;
}

export interface Detail {
  readonly id: string;
  readonly label: string;
  /** `pick`: one of its options. `switch`: `on` or `off`. `days`: days of the year, by comma. `people`: people of the desk, by comma. */
  readonly kind: 'pick' | 'switch' | 'days' | 'people';
  readonly options: readonly { readonly value: string; readonly label: string }[];
  readonly usual: string;
  /** The choices it belongs to; every one when absent. */
  readonly when?: readonly string[];
}

/** Turns a person's id into the name the desk knows them by. */
export type NameOf = (id: string) => string;

export interface PlaybookQuestion {
  readonly id: string;
  /** The number of its part. */
  readonly part: number;
  readonly ask: string;
  readonly why: string;
  /** Any number of the choices may hold together. */
  readonly many?: true;
  readonly choices: readonly Choice[];
  readonly usual: readonly string[];
  readonly details: readonly Detail[];
  /** How the desk can tell that it keeps to its answer. */
  readonly kept: string;
  /** No one answer fits most desks, so the manager is asked to pick. */
  readonly yours?: true;
  /** The space's owner alone answers it. */
  readonly owner?: true;
  /** A space with no desk answers it too. */
  readonly everyone?: true;
  /** The answer as the team reads it. */
  readonly team: (a: Answer, name: NameOf) => string;
  /** The answer in a few words. */
  readonly short: (a: Answer, name: NameOf) => string;
}

export interface Part {
  readonly n: number;
  readonly name: string;
  /** A space with no desk has it too. */
  readonly everyone?: true;
}

export const PARTS: readonly Part[] = [
  { n: 1, name: 'Who we serve' },
  { n: 2, name: 'How people reach us' },
  { n: 3, name: 'What matters most' },
  { n: 4, name: 'What we promise' },
  { n: 5, name: 'How a ticket moves' },
  { n: 6, name: 'Who is on, who covers' },
  { n: 7, name: 'When it is bigger than us' },
  { n: 8, name: 'What we do when', everyone: true },
  { n: 9, name: 'What good looks like', everyone: true },
  { n: 10, name: 'Helping a new person start', everyone: true },
  { n: 11, name: 'What we measure' },
  { n: 12, name: 'How we get better', everyone: true },
];

const has = (a: Answer, id: string): boolean => a.pick.includes(id);
const halfHours = (from: number, to: number) => Array.from({ length: (to - from) * 2 + 1 }, (_, i) => `${String(from + Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`).map((value) => ({ value, label: clockText(value) }));
/** The picked choices of a list, each as the words it stands for. */
const picked = (a: Answer, words: Readonly<Record<string, string>>): string[] => Object.keys(words).filter((id) => has(a, id)).map((id) => words[id]!);
export const daysOf = (v: string | undefined): readonly string[] => (v ?? '').split(',').filter(Boolean);
const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** The days of the week a desk of its own hours works. */
export const WEEKS = { 'mon-fri': 'Monday to Friday', 'mon-sat': 'Monday to Saturday', every: 'every day' } as const;
export type Week = keyof typeof WEEKS;

/** What makes a ticket High, as a person reads it on one. */
export const HIGH_WORDS: Readonly<Record<string, string>> = { site: 'a whole store, site, or team cannot work', person: 'one person cannot work at all', money: 'money or an order is at risk today', harm: 'someone could be hurt, or private data could get out', senior: 'someone senior asks for it' };
const GOOD_WORDS: Readonly<Record<string, string>> = { plain: 'uses no word only we know', next: 'says what happens next, and when', why: 'says what was wrong', once: 'asks for everything we need at once', late: 'says sorry when we are late' };
const START_WORDS: Readonly<Record<string, string>> = { read: 'reads this Playbook', beside: 'sits beside someone for a day', easy: 'takes tickets that are not High', checked: 'has someone read their first ten answers before they go' };
const NUMBER_WORDS: Readonly<Record<string, string>> = { first: 'first answers on time', word: 'next words kept', calls: 'calls answered', solved: 'people who said it was solved', age: 'how old the open tickets are' };
const TALK_WORDS: Readonly<Record<string, string>> = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday' };

export const QUESTIONS: readonly PlaybookQuestion[] = [
  {
    id: 'who-asks',
    part: 1,
    owner: true,
    ask: 'Who may ask this desk for help?',
    why: 'When people are not sure they may ask you, they ask someone they know. That work is never written down, and nobody counts it.',
    choices: [
      { id: 'everyone', label: 'Everyone in the organization', line: 'Anyone who signs in may send you a ticket.' },
      { id: 'named', label: 'Only the people you name', line: "Good for a desk that serves one group. You name them in the space's settings." },
    ],
    usual: ['everyone'],
    details: [],
    kept: "The form for a new ticket opens for these people and for nobody else. The space's settings show the same answer.",
    team: (a) => (has(a, 'everyone') ? 'Everyone in the organization may ask us for help.' : "Only the people named in our space's settings may ask us for help."),
    short: (a) => (has(a, 'everyone') ? 'Everyone' : 'People we name'),
  },
  {
    id: 'hours',
    part: 2,
    ask: 'When is the desk open?',
    why: 'Every time the desk promises counts only the hours it is open. Nobody is late at night, and a call on a holiday is not a call you missed.',
    choices: [
      { id: 'org', label: "The organization's working day", line: 'The hours and days off the whole organization keeps.' },
      { id: 'own', label: 'Hours of our own', line: 'Good for a desk that opens early, closes late, or works a Saturday.' },
    ],
    usual: ['org'],
    details: [
      { id: 'opens', label: 'We open at', kind: 'pick', options: halfHours(5, 12), usual: '08:00', when: ['own'] },
      { id: 'closes', label: 'We close at', kind: 'pick', options: halfHours(13, 23), usual: '17:00', when: ['own'] },
      { id: 'week', label: 'We work', kind: 'pick', options: Object.entries(WEEKS).map(([value, label]) => ({ value, label: capital(label) })), usual: 'mon-fri', when: ['own'] },
      { id: 'closed', label: 'Other days we are closed', kind: 'days', options: [], usual: '' },
    ],
    kept: 'Each late time on the queue counts these hours alone.',
    team: (a) => {
      const off = daysOf(a.with['closed']);
      return `${has(a, 'own') ? `We are open ${clockText(a.with['opens']!)} to ${clockText(a.with['closes']!)}, ${WEEKS[a.with['week'] as Week]}.` : "We are open the organization's working day."}${off.length ? ` We are also closed on ${listed(off.map(dateText))}.` : ''}`;
    },
    short: (a) => (has(a, 'own') ? `${clockText(a.with['opens']!)} to ${clockText(a.with['closes']!)}` : "The organization's hours"),
  },
  {
    id: 'call-back',
    part: 2,
    ask: 'How soon do we call a missed caller back?',
    why: 'Someone who calls wants an answer now. The longer they wait, the more of them call again, or stop asking you.',
    choices: [
      { id: '1h', label: 'Within an hour', line: 'Good when a call means a store has stopped.' },
      { id: '2h', label: 'Within 2 hours', line: 'Time to finish what you are on, and still the same half day.' },
      { id: '4h', label: 'Within 4 hours', line: 'Good for a small desk with few calls.' },
      { id: '1d', label: 'Within a working day', line: 'Good when calls are rare, and most people write.' },
    ],
    usual: ['2h'],
    details: [],
    kept: 'A missed call past its time stands at the top of the queue, in red.',
    team: (a) => `We call a missed caller back within ${lengthText(a.pick[0]!)}.`,
    short: (a) => `Call back in ${lengthText(a.pick[0]!)}`,
  },
  {
    id: 'high',
    part: 3,
    yours: true,
    many: true,
    ask: 'What makes a ticket High?',
    why: 'When everything is High, nothing is. With one short list, two people mark the same ticket the same way.',
    choices: [
      { id: 'site', label: 'A whole store, site, or team cannot work', line: 'Many people wait on one fix.' },
      { id: 'person', label: 'One person cannot work at all', line: 'Good for a desk that gets few of these.' },
      { id: 'money', label: 'Money or an order is at risk today', line: 'Tomorrow is too late.' },
      { id: 'harm', label: 'Someone could be hurt, or private data could get out', line: 'Rare, and never small.' },
      { id: 'senior', label: 'Someone senior asks for it', line: 'Honest, if it is how you work. It can crowd out everyone else.' },
    ],
    usual: ['site', 'money', 'harm'],
    details: [],
    kept: 'The list shows on a ticket when someone marks it High.',
    team: (a) => `A ticket is High when ${listed(picked(a, HIGH_WORDS), 'or when')}.`,
    short: (a) => `${a.pick.length} reason${a.pick.length === 1 ? '' : 's'} for High`,
  },
  {
    id: 'order',
    part: 3,
    ask: 'What comes first in the queue?',
    why: 'The first row is the next thing everyone does, so the order is what the desk truly puts first.',
    choices: [
      { id: 'soonest', label: 'What runs out of time first', line: 'Keeps every promise. A High ticket has a shorter time, so it still comes early.' },
      { id: 'high', label: 'High tickets, then the rest by time', line: 'Good when one stopped store costs more than ten small questions. Small ones may run late.' },
    ],
    usual: ['soonest'],
    details: [],
    kept: 'The queue stands in this order, and Take the next one follows it.',
    team: (a) => (has(a, 'high') ? 'We work High tickets first, then the one that runs out of time next.' : 'We work the ticket that runs out of time next.'),
    short: (a) => (has(a, 'high') ? 'High first' : 'Soonest first'),
  },
  {
    id: 'answer',
    part: 4,
    yours: true,
    ask: 'How soon does everyone get a first answer?',
    why: 'A first answer tells someone that a person has it. Without one they ask again, or ask somebody else.',
    choices: [
      { id: '2h', label: 'Within 2 hours', line: 'Good for a desk with someone free all day.' },
      { id: '4h', label: 'Within 4 hours', line: 'Ask in the morning, and hear by the afternoon.' },
      { id: '1d', label: 'Within a working day', line: 'A time most desks can keep every day.' },
      { id: '2d', label: 'Within 2 working days', line: 'Good for a small desk with other work.' },
    ],
    usual: ['1d'],
    details: [{ id: 'high', label: 'A High ticket gets one within', kind: 'pick', options: lengths('1h', '2h', '4h'), usual: '2h' }],
    kept: 'The share of first answers that went out on time.',
    // A High time that is no shorter promises nothing of its own.
    team: (a) => `Everyone gets a first answer within ${lengthText(a.pick[0]!)}${soonerHours(a.with['high']!, a.pick[0]!) ? `, and a High ticket within ${lengthText(a.with['high']!)}` : ''}.`,
    short: (a) => `First answer in ${lengthText(a.pick[0]!)}`,
  },
  {
    id: 'solve',
    part: 4,
    ask: 'Do we promise when it is solved?',
    why: 'A promise you cannot keep is worse than none. Every ticket says when the customer hears from you next, whatever you pick here.',
    choices: [
      { id: 'none', label: 'No, we promise the next word', line: 'People always know when they hear from us. A fix takes as long as it takes.' },
      { id: '2d', label: 'Within 2 working days', line: 'Good when most tickets are small and alike.' },
      { id: '5d', label: 'Within 5 working days', line: 'Good when some need a part or a visit.' },
      { id: '10d', label: 'Within 10 working days', line: 'Good when most tickets are work of their own.' },
    ],
    usual: ['none'],
    details: [],
    kept: 'The share of questions and problems solved in time. A request for something new shows when its work is due instead.',
    team: (a) => (has(a, 'none') ? 'We promise when someone hears from us next, never when it is solved.' : `We solve a question or a problem within ${lengthText(a.pick[0]!)}.`),
    short: (a) => (has(a, 'none') ? 'No time to solve' : `Solved in ${lengthText(a.pick[0]!)}`),
  },
  {
    id: 'take',
    part: 5,
    ask: 'Who takes the next ticket?',
    why: 'A ticket with no name on it is one that everybody thinks somebody else has.',
    choices: [
      { id: 'each', label: 'Whoever is free takes the next one', line: 'Nothing waits for a manager, and the work spreads by itself.' },
      { id: 'manager', label: 'The manager gives them out', line: 'Good when only some people know some things. Tickets wait while the manager is away.' },
    ],
    usual: ['each'],
    details: [],
    kept: 'How long a ticket stands with nobody.',
    team: (a) => (has(a, 'manager') ? 'The manager gives each ticket to someone.' : 'Whoever is free takes the next ticket.'),
    short: (a) => (has(a, 'manager') ? 'Given out' : 'Each takes the next'),
  },
  {
    id: 'chase',
    part: 5,
    yours: true,
    ask: 'When does a ticket stop being ours to chase?',
    why: 'A customer who never answers keeps a ticket open for months. Close too fast, and they feel dropped. Pick how long you chase, and the desk does it for you.',
    choices: [
      { id: 'once', label: 'Ask once, then close', line: 'Good for small, quick questions.' },
      { id: 'twice', label: 'Ask twice, then call, then close', line: 'Good when a customer is someone you will see again.' },
      { id: 'never', label: 'Never close until they answer', line: 'Keeps every ticket, and the queue grows.' },
    ],
    usual: ['twice'],
    details: [
      { id: 'after', label: 'Ask again after', kind: 'pick', options: lengths('1d', '2d', '3d', '5d'), usual: '2d' },
      { id: 'high', label: 'A High ticket asks again after', kind: 'pick', options: lengths('2h', '4h', '1d'), usual: '4h' },
      { id: 'sprout', label: 'Sprout writes the follow up, and a person sends it', kind: 'switch', options: [], usual: 'on' },
      { id: 'opens', label: 'If they write after we close, it opens again for', kind: 'pick', options: [{ value: '14', label: '14 days' }, { value: '30', label: '30 days' }, { value: '90', label: '90 days' }], usual: '30', when: ['once', 'twice'] },
    ],
    kept: 'The share of waiting tickets that were asked about on time.',
    team: (a) =>
      `When someone goes quiet, we ask again after ${lengthText(a.with['after']!)}, or ${lengthText(a.with['high']!)} when it is High. ${has(a, 'once') ? 'If they still say nothing, the ticket closes.' : has(a, 'twice') ? 'We ask twice, then we call. If they still say nothing, the ticket closes.' : 'We keep asking until they answer.'}${has(a, 'never') ? '' : ` If they write within ${a.with['opens']} days, it opens again.`}`,
    short: (a) => (has(a, 'once') ? 'Ask once, then close' : has(a, 'twice') ? 'Ask twice, call, close' : 'Chase until they answer'),
  },
  {
    id: 'hears',
    part: 5,
    ask: 'How often do they hear from us while we work on it?',
    why: 'People do not mind waiting nearly as much as not knowing. Each ticket shows when its next word is due, so nobody has to remember.',
    choices: [
      { id: '1d', label: 'Every working day', line: 'A line is enough, even to say nothing changed.' },
      { id: '2d', label: 'Every 2 working days', line: 'Good when most fixes take a few days.' },
      { id: '5d', label: 'Once a week', line: 'Good for long work, when everyone knows it is long.' },
    ],
    usual: ['1d'],
    details: [
      { id: 'high', label: 'On a High ticket, every', kind: 'pick', options: lengths('2h', '4h', '1d'), usual: '4h' },
      { id: 'work', label: "While it waits on someone else's work, every", kind: 'pick', options: lengths('2d', '5d', '10d'), usual: '5d' },
    ],
    kept: 'The share of next words that went out when we said.',
    team: (a) => `While we work on a ticket, they hear from us every ${lengthText(a.pick[0]!).replace(/^1 /, '')}, and every ${lengthText(a.with['high']!).replace(/^1 /, '')} when it is High.`,
    short: (a) => `A word every ${lengthText(a.pick[0]!).replace(/^1 /, '')}`,
  },
  {
    id: 'clock',
    part: 5,
    ask: 'When does the time to solve stop counting?',
    why: 'If it counts while you wait on a customer, you look late for time they took. If it stops too easily, nobody sees how long people really wait.',
    choices: [
      { id: 'with-them', label: 'Whenever it is with them', line: 'Your time counts while the ticket is yours to move.' },
      { id: 'question', label: 'Only while a question waits on them', line: 'A reply that says "let us know" does not stop it.' },
      { id: 'never', label: 'Never', line: 'The time the customer feels, from the day they asked.' },
    ],
    usual: ['with-them'],
    details: [],
    kept: 'Numbers that compare desks say which of these each one uses.',
    team: (a) => (has(a, 'never') ? 'The time to solve counts from the day someone asked, and never stops.' : has(a, 'question') ? 'The time to solve stops only while a question waits on them.' : 'The time to solve stops whenever the ticket is with them.'),
    short: (a) => (has(a, 'never') ? 'Time never stops' : has(a, 'question') ? 'Time stops on a question' : 'Time stops with them'),
  },
  {
    id: 'cover',
    part: 6,
    ask: "Who gets a person's tickets when they are away?",
    why: 'A ticket whose owner is on holiday looks fine on every list, and nobody works it.',
    choices: [
      { id: 'manager', label: 'The manager gives them out', line: 'Each one goes to someone who can take it.' },
      { id: 'desk', label: 'They go back to the desk', line: 'Whoever is free takes them, like any other ticket.' },
    ],
    usual: ['manager'],
    details: [],
    kept: 'No ticket sits with someone who is away.',
    team: (a) => (has(a, 'desk') ? 'When someone is away, their tickets go back to the desk, and whoever is free takes them.' : 'When someone is away, the manager gives their tickets to someone else.'),
    short: (a) => (has(a, 'desk') ? 'Back to the desk' : 'The manager gives them out'),
  },
  {
    id: 'help',
    part: 7,
    yours: true,
    ask: 'Who do we go to when we are stuck?',
    why: 'Someone who does not know whom to ask holds on too long, or hands it to the wrong person.',
    choices: [
      { id: 'anyone', label: 'Anyone on the desk', line: 'Good for a small desk where everyone knows most of it.' },
      { id: 'named', label: 'The people we name', line: 'They come first when a ticket is handed on.' },
    ],
    usual: ['anyone'],
    details: [{ id: 'people', label: 'They are', kind: 'people', options: [], usual: '', when: ['named'] }],
    kept: 'How many tickets are handed on more than once.',
    team: (a, name) => (has(a, 'named') ? `When we are stuck, we go to ${listed(daysOf(a.with['people']).map(name), 'or')}.` : 'When we are stuck, we ask anyone on the desk.'),
    short: (a, name) => (has(a, 'named') ? listed(daysOf(a.with['people']).map((id) => name(id).split(' ')[0]!)) : 'Anyone on the desk'),
  },
  {
    id: 'late',
    part: 7,
    ask: 'When does the manager hear that a ticket is in trouble?',
    why: 'Told too late, you can only say sorry. Told about everything, you stop reading.',
    choices: [
      { id: 'soon', label: 'When a promised time has nearly run out', line: 'There is still time to help. You hear of more tickets.' },
      { id: 'late', label: 'When a promised time has passed', line: 'Only the ones that need you.' },
      { id: 'never', label: 'Only when someone asks', line: 'Good for a manager who works the queue too, and sees it all day.' },
    ],
    usual: ['late'],
    details: [],
    kept: 'The manager gets a notice, and the ticket says so.',
    team: (a) => (has(a, 'never') ? 'The manager hears of a ticket in trouble when one of us says so.' : `The manager is told when a promised time has ${has(a, 'soon') ? 'nearly run out' : 'passed'}.`),
    short: (a) => (has(a, 'never') ? 'When we ask' : has(a, 'soon') ? 'Told before it is late' : 'Told when it is late'),
  },
  {
    id: 'good',
    part: 9,
    everyone: true,
    many: true,
    ask: 'What does a good answer look like?',
    why: 'Everyone writes their own way until someone says what good is. Three or four points are enough to remember.',
    choices: [
      { id: 'plain', label: 'It uses no word only we know', line: 'The reader is not one of us.' },
      { id: 'next', label: 'It says what happens next, and when', line: 'Nobody has to ask "any news?"' },
      { id: 'why', label: 'It says what was wrong', line: 'They know it if it comes back.' },
      { id: 'once', label: 'It asks for everything we need at once', line: 'Each extra question costs a day.' },
      { id: 'late', label: 'It says sorry when we are late', line: 'Short, and only when it is true.' },
    ],
    usual: ['plain', 'next', 'once'],
    details: [],
    kept: 'The manager reads some answers each week with this list beside them.',
    team: (a) => `A good answer ${listed(picked(a, GOOD_WORDS))}.`,
    short: (a) => `${a.pick.length} point${a.pick.length === 1 ? '' : 's'} of a good answer`,
  },
  {
    id: 'asked',
    part: 9,
    ask: 'What do we ask them when it is solved?',
    why: 'You closed it. Only they know whether it works. One short question is answered far more often than a long form.',
    choices: [
      { id: 'solved', label: 'Did this solve it?', line: 'One press. A no opens the ticket again.' },
      { id: 'rating', label: 'That, and a rating from 1 to 5', line: 'With room for a comment. Good when how it felt matters as much as the fix.' },
      { id: 'nothing', label: 'Nothing', line: 'They can still write back. You will not know how many were solved.' },
    ],
    usual: ['solved'],
    details: [{ id: 'often', label: 'The same person is asked', kind: 'pick', options: [{ value: 'each', label: 'Each time' }, { value: 'week', label: 'Once a week at most' }, { value: 'month', label: 'Once a month at most' }], usual: 'each', when: ['solved', 'rating'] }],
    kept: 'How many said yes, beside how many were asked.',
    team: (a) => (has(a, 'nothing') ? 'We ask nothing when a ticket is solved.' : `When a ticket is solved we ask "Did this solve it?"${has(a, 'rating') ? ', and for a rating from 1 to 5' : ''}${a.with['often'] === 'each' ? '' : `, and the same person at most once a ${a.with['often']}`}.`),
    short: (a) => (has(a, 'nothing') ? 'No question when solved' : has(a, 'rating') ? 'A question and a rating when solved' : 'One question when solved'),
  },
  {
    id: 'read',
    part: 9,
    ask: 'How many solved tickets does the manager read each week?',
    why: 'Numbers say how fast. Only reading says how well, and a few are enough to see a pattern.',
    choices: [
      { id: '3', label: 'Three', line: 'Ten minutes, and you do it every week.' },
      { id: '5', label: 'Five', line: 'Good while someone is new.' },
      { id: '10', label: 'Ten', line: 'Good for a large desk.' },
      { id: '0', label: 'None', line: 'You read them when someone complains.' },
    ],
    usual: ['3'],
    details: [],
    kept: 'The manager sees how many are left to read this week.',
    team: (a) => (has(a, '0') ? 'The manager reads a solved ticket when someone asks.' : `The manager reads ${({ 3: 'three', 5: 'five', 10: 'ten' } as Record<string, string>)[a.pick[0]!]} solved tickets each week.`),
    short: (a) => (has(a, '0') ? 'None read each week' : `${a.pick[0]} read a week`),
  },
  {
    id: 'start',
    part: 10,
    everyone: true,
    many: true,
    ask: 'What does a new person do first?',
    why: 'Without a plan, a new person learns from whoever sits nearest. A short list makes the first week the same for everyone.',
    choices: [
      { id: 'read', label: 'Reads this Playbook', line: 'It is short, and it is how you really work.' },
      { id: 'beside', label: 'Sits beside someone for a day', line: 'They hear what no page says.' },
      { id: 'easy', label: 'Takes tickets that are not High', line: 'Real work, with room to be slow.', desk: true },
      { id: 'checked', label: 'Has someone read their first ten answers before they go', line: 'They learn how you write, and nobody gets a wrong answer.' },
    ],
    usual: ['read', 'beside'],
    details: [],
    kept: 'You and the new person go through the list at the end of the first week.',
    team: (a) => `A new person ${listed(picked(a, START_WORDS))}.`,
    short: (a) => `${a.pick.length} step${a.pick.length === 1 ? '' : 's'}`,
  },
  {
    id: 'numbers',
    part: 11,
    many: true,
    ask: 'Which numbers do we look at?',
    why: 'What you look at is what the desk works for. A few honest ones are better than a wall of them.',
    choices: [
      { id: 'first', label: 'First answers on time', line: 'Did someone get back to them?' },
      { id: 'word', label: 'Next words kept', line: 'Did we write when we said we would?' },
      { id: 'calls', label: 'Calls answered', line: 'Did somebody pick up?' },
      { id: 'solved', label: 'People who said it was solved', line: 'Did it work?' },
      { id: 'age', label: 'How old the open tickets are', line: 'Is anything forgotten?' },
    ],
    usual: ['first', 'word', 'calls', 'solved'],
    details: [],
    kept: "These stand at the top of the desk's numbers.",
    team: (a) => `We look at ${listed(picked(a, NUMBER_WORDS))}.`,
    short: (a) => `${a.pick.length} number${a.pick.length === 1 ? '' : 's'}`,
  },
  {
    id: 'talk',
    part: 12,
    yours: true,
    everyone: true,
    ask: 'When do we talk about how it goes?',
    why: 'A Playbook nobody talks about is soon wrong. Put it on a day, and bring what did not hold.',
    choices: [
      { id: 'month', label: 'Once a month', line: 'Enough has happened to see a pattern.' },
      { id: 'two-weeks', label: 'Every two weeks', line: 'Good while much is changing.' },
      { id: 'never', label: 'We do not', line: 'You change the Playbook when something breaks.' },
    ],
    usual: ['month'],
    details: [{ id: 'day', label: 'On a', kind: 'pick', options: Object.entries(TALK_WORDS).map(([value, label]) => ({ value, label })), usual: 'wed', when: ['month', 'two-weeks'] }],
    kept: 'The page lists what to talk about before the day.',
    team: (a) => (has(a, 'never') ? 'We have no fixed day to talk about how it goes.' : `We talk about how it goes ${has(a, 'month') ? `on the first ${TALK_WORDS[a.with['day']!]} of each month` : `every second ${TALK_WORDS[a.with['day']!]}`}.`),
    short: (a) => (has(a, 'never') ? 'No fixed day' : has(a, 'month') ? 'Once a month' : 'Every two weeks'),
  },
];

const BY_ID = new Map(QUESTIONS.map((q) => [q.id, q]));
export const questionOf = (id: string): PlaybookQuestion | undefined => BY_ID.get(id);

/** The questions a space answers: a desk's are all of them. */
export const asked = (q: PlaybookQuestion, desk: boolean): boolean => desk || q.everyone === true;

/** Whether two whole answers have a desk work the same way. */
export const sameAnswer = (a: Answer, b: Answer): boolean => [...a.pick].sort().join() === [...b.pick].sort().join() && [...new Set([...Object.keys(a.with), ...Object.keys(b.with)])].every((k) => a.with[k] === b.with[k]);

/** The details that go with these picks. */
export const detailsFor = (q: PlaybookQuestion, pick: readonly string[]): readonly Detail[] => q.details.filter((d) => !d.when || d.when.some((id) => pick.includes(id)));

/** An answer with every detail its picks need, each left out on its usual value; a value the question no longer offers reads as the usual. */
export function wholeAnswer(q: PlaybookQuestion, a: Answer | undefined): Answer {
  const held = a?.pick.filter((id) => q.choices.some((c) => c.id === id)) ?? [];
  const pick = held.length ? held : q.usual;
  return { pick, with: Object.fromEntries(detailsFor(q, pick).map((d) => [d.id, valueOf(d, a?.with[d.id])])) };
}

const valueOf = (d: Detail, v: string | undefined): string => (v !== undefined && (d.kind !== 'pick' || d.options.some((o) => o.value === v)) ? v : d.usual);
