/**
 * The cards a person shapes their Sprout with (VAN-5096): each card is a
 * short form, and each answer writes words that were set ahead of time, so
 * one choice always means the same thing. This file is the whole of what a
 * card is: the fields a form may hold, the cards every hub starts with, and
 * the one function that turns answers into the text an agent reads. It
 * touches no database, so the page draws from it and shows the words a
 * save would write before the save.
 *
 * An admin's form (form.ts) turns a card off, adds questions to one, and
 * says which ways of talking the organization already sets for everyone.
 */
import { z } from 'zod';

/** When agents read a card: in every conversation, or only when a job needs it. */
export type When = 'always' | 'needed';

interface FieldBase {
  readonly id: string;
  readonly label: string;
  readonly help?: string;
  /** Added by an admin's form, not one of Vantage's own. */
  readonly added?: true;
}

/** Free text; `lead` goes before it in what agents read. */
export interface TextField extends FieldBase {
  readonly kind: 'text';
  readonly lead: string;
  readonly rows?: number;
  readonly hint?: string;
}

/** A checkbox: on, it writes one fixed line. */
export interface SwitchField extends FieldBase {
  readonly kind: 'switch';
  readonly writes: string;
  /** Its label already says what it writes, so the page shows the label alone. */
  readonly plain?: true;
}

/** People, each with an address and a word on who they are. */
export interface PeopleField extends FieldBase {
  readonly kind: 'people';
  readonly lead: string;
}

/** Which days a person works, and from where. */
export interface WeekField extends FieldBase {
  readonly kind: 'week';
}

export type Field = TextField | SwitchField | PeopleField | WeekField;

export interface Section {
  readonly id: string;
  readonly title?: string;
  readonly note?: string;
  /** Only the person changes it, on this page: no agent ever does, whatever it is asked. */
  readonly own?: true;
  readonly fields: readonly Field[];
}

export type CardId = 'about' | 'talk' | 'mail' | 'work' | 'week';

export interface CardSpec {
  readonly id: CardId;
  readonly title: string;
  /** What the page says under its name. */
  readonly lead: string;
  readonly when: When;
  /** Who reads it, as its card says. */
  readonly read: string;
  /** Said on its card while it is blank. */
  readonly blank: string;
  readonly sections: readonly Section[];
}

export const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export type Day = (typeof DAYS)[number];
export const DAY_WORDS: Readonly<Record<Day, string>> = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' };
export const PLACES = ['home', 'office', 'off'] as const;
export type Place = (typeof PLACES)[number];

export interface Person {
  readonly name: string;
  readonly email?: string | undefined;
  /** Who they are to the person: manager, for one. */
  readonly note?: string | undefined;
}

/** The most a card's text field holds, and the most people one list names. */
export const TEXT_MAX = 4000;
export const PEOPLE_MAX = 60;

export const PersonSchema = z.object({ name: z.string().trim().min(1).max(120), email: z.string().trim().max(200).optional(), note: z.string().trim().max(80).optional() }).strict();
const WeekSchema = z.partialRecord(z.enum(DAYS), z.enum(PLACES));
const AnswerSchema = z.union([z.boolean(), z.string().max(TEXT_MAX), z.array(PersonSchema).max(PEOPLE_MAX), WeekSchema]);
/** One card's answers: each field by its id. */
export const AnswersSchema = z.record(z.string().regex(/^[a-z][a-z0-9-]{0,39}$/), AnswerSchema);
export type Answers = z.output<typeof AnswersSchema>;
/** Every card's answers, by card: the person's `sprout.cards` preference. */
export const CardsSchema = z.partialRecord(z.enum(['about', 'talk', 'mail', 'work', 'week']), AnswersSchema);
export type Cards = z.output<typeof CardsSchema>;

/** The cards every hub starts with. */
export const CARDS: readonly CardSpec[] = [
  {
    id: 'about',
    title: 'About me',
    lead: 'Who you are and what you do. Sprout reads this in every conversation.',
    when: 'always',
    read: 'Read always',
    blank: 'What you do, who you work with, and what you know well.',
    sections: [
      {
        id: 'who',
        fields: [
          { id: 'role', kind: 'text', label: 'What I do', lead: 'What they do:', rows: 2, hint: 'Like: I lead the Platform team. We run the store systems.' },
          { id: 'boss', kind: 'people', label: 'Who I report to', lead: 'They report to' },
          { id: 'team', kind: 'text', label: 'Who I work with most', lead: 'They work most with:', rows: 2 },
        ],
      },
      {
        id: 'know',
        title: 'What I know',
        fields: [
          { id: 'strong', kind: 'text', label: 'I know this well. Skip the basics.', lead: 'They know this well, so skip the basics:', rows: 2 },
          { id: 'new', kind: 'text', label: 'This is new to me. Explain it.', lead: 'This is new to them, so explain it:', rows: 2 },
        ],
      },
    ],
  },
  { id: 'talk', title: 'How to talk to me', lead: 'Which answer would you rather get?', when: 'always', read: 'Read always', blank: "Sprout talks to you in your organization's style.", sections: [] },
  {
    id: 'mail',
    title: 'Mail and people',
    lead: 'Only Inbox triage and Briefing read this.',
    when: 'needed',
    read: 'Read by Inbox triage and Briefing',
    blank: 'Whose mail matters, and what is only noise.',
    sections: [
      {
        id: 'matter',
        title: 'People who always matter',
        fields: [
          { id: 'people', kind: 'people', label: 'People who always matter', lead: 'Mail from these people always matters:' },
          { id: 'directors', kind: 'switch', label: 'Anyone at director level or above', writes: 'Mail from a director or above always matters.' },
          { id: 'direct', kind: 'switch', label: 'Any mail sent straight to me', writes: 'Mail sent straight to them, with nobody else on it, always matters.', plain: true },
        ],
      },
      {
        id: 'archive',
        title: 'Safe to archive',
        fields: [
          { id: 'newsletters', kind: 'switch', label: 'Newsletters, webinars, and vendor pitches', writes: 'Newsletters, webinars, and vendor pitches are safe to archive.', plain: true },
          { id: 'meetings', kind: 'switch', label: 'Meeting accepts and declines', writes: 'Meeting accepts and declines are safe to archive.', plain: true },
          { id: 'noise', kind: 'text', label: 'Anything else', lead: 'This is safe to archive too:', rows: 3 },
        ],
      },
      {
        id: 'delete',
        title: 'Always delete',
        own: true,
        fields: [{ id: 'delete', kind: 'text', label: 'Always delete', lead: 'Delete this mail:', rows: 3, hint: 'Nothing is on this list.' }],
      },
    ],
  },
  {
    id: 'work',
    title: 'My work',
    lead: 'Weekly status, Goals, and the jobs that file work read this.',
    when: 'needed',
    read: 'Read by Weekly status and Goals',
    blank: 'Where your work goes, and who hears how it went.',
    sections: [
      {
        id: 'owe',
        title: 'Work I owe',
        fields: [
          { id: 'vantage', kind: 'switch', label: 'Put it in my tasks in Vantage', writes: 'Work they owe goes to their own tasks in Vantage.' },
          { id: 'where', kind: 'text', label: 'Put some of it somewhere else', lead: 'Some of their work goes elsewhere:', rows: 2, hint: 'Like: Requests from the store teams go to their ticket queue.' },
          { id: 'mine', kind: 'text', label: 'What is mine to do, and what is not', lead: 'What is theirs to do, and what is not:', rows: 3 },
        ],
      },
      {
        id: 'status',
        title: 'My status',
        fields: [
          { id: 'readers', kind: 'people', label: 'Who gets my status', lead: 'Their status goes to' },
          { id: 'covers', kind: 'text', label: 'What it covers', lead: 'Their status covers:', rows: 2 },
          { id: 'skip', kind: 'text', label: 'What to leave out', lead: 'Leave this out of their status:', rows: 2 },
        ],
      },
      { id: 'goals', title: 'My goals', fields: [{ id: 'goals', kind: 'text', label: 'What I am working toward', lead: 'What they are working toward:', rows: 3 }] },
    ],
  },
  {
    id: 'week',
    title: 'My week',
    lead: 'When and where you work. Sprout reads this in every conversation.',
    when: 'always',
    read: 'Read always',
    blank: 'The days you work, and from where.',
    sections: [
      {
        id: 'days',
        fields: [
          { id: 'days', kind: 'week', label: 'My days' },
          { id: 'hours', kind: 'text', label: 'My hours', lead: 'Their hours:', rows: 1, hint: 'Like: 8 to 5. No meetings before 9.' },
          { id: 'focus', kind: 'text', label: 'Time to keep free', lead: 'Keep this time free for them:', rows: 1 },
        ],
      },
    ],
  },
];

/** One way of talking a person picks between two of: each side writes its own line, so what is shown is what is sent. */
export interface TalkChoice {
  readonly id: string;
  readonly label: string;
  readonly small?: string;
  /** The two sides: what the control says, and the line each writes. A switch says neither; its sides are off and on. */
  readonly a: { readonly value: string; readonly label: string; readonly writes: string };
  readonly b: { readonly value: string; readonly label: string; readonly writes: string };
  readonly switch?: true;
  /** The same made-up news told both ways, for one asked as a quick pick. */
  readonly pick?: readonly [a: string, b: string];
}

const on = (writes: string): TalkChoice['a'] => ({ value: 'on', label: 'On', writes });
const off = (writes: string): TalkChoice['b'] => ({ value: 'off', label: 'Off', writes });

export const TALK: readonly TalkChoice[] = [
  { id: 'length', label: 'Length', pick: ['The backup failed last night. The disk was full. I cleared space and ran it again. It worked.', "Last night's backup did not complete because the target volume had reached capacity. After removing expired snapshots, I started a second run, which finished without errors. You may want to review how long snapshots are kept."], a: { value: 'short', label: 'Short', writes: 'Keep answers short: small words, short sentences.' }, b: { value: 'full', label: 'Full', writes: 'Give full answers, with the detail behind them.' } },
  { id: 'first', label: 'Start with', pick: ['The backup worked. It took two tries, because the disk was full the first time.', 'The disk was full, so the first try stopped. I cleared space and ran it again. The backup worked.'], a: { value: 'answer', label: 'The answer', writes: 'Start with the answer, then the reason.' }, b: { value: 'reason', label: 'The reason', writes: 'Start with the reason, then the answer.' } },
  { id: 'form', label: 'Lay it out as', pick: ['The backup failed last night because the disk was full. I cleared space and ran it again, and it worked.', "• What failed: last night's backup\n• Why: the disk was full\n• Now: space cleared, run again, worked"], a: { value: 'sentences', label: 'Sentences', writes: 'Write in sentences, not lists.' }, b: { value: 'list', label: 'A list', writes: 'Lay an answer out as a short list.' } },
  { id: 'next', label: 'Tell me what to do next', pick: ['The backup worked. Next: let me clear old copies each week, so the disk never fills.', 'The backup worked.'], switch: true, a: on('End with what to do next.'), b: off('Leave next steps out unless they ask.') },
  { id: 'push', label: 'Push back when I am wrong', pick: ['I would not turn the backup off. You restored from it on December 9.', 'Done. The backup is off.'], switch: true, a: on('Say so when they are wrong, and why.'), b: off('Do as they ask without pushing back.') },
  { id: 'humor', label: 'Use a little humor', pick: ['The backup worked. The disk has been told to lose some weight.', 'The backup worked. The disk has room again.'], switch: true, a: on('A little dry humor is welcome.'), b: off('No jokes.') },
  { id: 'sources', label: 'Show where facts came from', switch: true, a: on('Say where a fact came from.'), b: off('Leave out where facts came from unless they ask.') },
];
export const TALK_IDS: readonly string[] = TALK.map((t) => t.id);

export type TalkAnswers = Readonly<Record<string, string>>;

/** The card as it stands with nothing saved: a short, plain answer first, as most people pick. */
export const TALK_START: TalkAnswers = { length: 'short', first: 'answer', form: 'sentences', next: 'on', push: 'on', humor: 'off', sources: 'on' };

/** The talk answers a card holds, each one a side the choice has. */
export function talkOf(answers: Answers | undefined): TalkAnswers {
  return Object.fromEntries(TALK.flatMap((t): [string, string][] => { const v = answers?.[t.id]; return typeof v === 'string' && (v === t.a.value || v === t.b.value) ? [[t.id, v]] : []; }));
}

/** What the sample answer says under a set of picks: one made-up exchange, so a person sees each switch change it. */
export const TALK_ASK = "Did the backup run? I'm going to turn it off, we never use it.";
export function talkSample(t: TalkAnswers): string {
  const short = t['length'] !== 'full';
  const answer = short ? 'Yes. It ran at 2:05 AM and it worked.' : 'Yes. It ran at 2:05 AM, finished in 11 minutes, and saved all four databases with no errors.';
  const why = short ? 'The first try hit a full disk, so it ran twice.' : 'The first try stopped on a full disk. I removed old copies, and the second try had the room it needed.';
  const parts = t['first'] === 'reason' ? [why, answer] : [answer, why];
  if (t['push'] !== 'off') parts.push('I would not turn it off. You restored from it on December 9.');
  if (t['next'] !== 'off') parts.push('Next: keep it on, and let me clear old copies each week.');
  if (t['humor'] === 'on') parts.push('The disk has been told to lose some weight.');
  if (t['sources'] !== 'off') parts.push('(From the backup log.)');
  return t['form'] === 'list' ? parts.map((p) => `• ${p}`).join('\n') : parts.join(' ');
}

/** An admin's form: the cards turned off, the questions added, and the ways of talking the organization sets for everyone. */
export interface Form {
  readonly off: readonly string[];
  readonly questions: readonly Question[];
  readonly everyone: readonly string[];
}
export const FORM_START: Form = { off: [], questions: [], everyone: [] };

/** A question an admin added: a checkbox that writes a line, or free text after one. */
export interface Question {
  readonly id: string;
  readonly card: Exclude<CardId, 'talk'>;
  readonly kind: 'switch' | 'text';
  readonly label: string;
  /** The line a checkbox writes, or the words before free text. */
  readonly writes: string;
  /** Kept, and not asked: turned off without losing anyone's answer. */
  readonly off?: boolean | undefined;
}

/** The cards an organization asks: its form's questions on them, and those it turned off left out. */
export function cardsOf(form: Form): readonly CardSpec[] {
  return CARDS.filter((c) => !form.off.includes(c.id)).map((c) => {
    const more = form.questions.filter((q) => q.card === c.id && !q.off);
    if (!more.length) return c;
    const fields = more.map((q): Field => (q.kind === 'switch' ? { id: q.id, kind: 'switch', label: q.label, writes: q.writes, added: true } : { id: q.id, kind: 'text', label: q.label, lead: q.writes, rows: 2, added: true }));
    return { ...c, sections: [...c.sections, { id: 'added', title: 'From your organization', fields }] };
  });
}

const flat = (s: string): string => s.trim().replace(/\s*\n+\s*/g, '; ');
const people = (v: unknown): Person[] => (Array.isArray(v) ? (v as Person[]) : []);
const named = (p: Person): string => [p.name, [p.note, p.email].filter(Boolean).join(', ')].filter(Boolean).join(' (') + (p.note || p.email ? ')' : '');
const join = (xs: readonly string[]): string => (xs.length < 3 ? xs.join(' and ') : `${xs.slice(0, -1).join(', ')}, and ${xs.at(-1)}`);

/** A run of days as a person says it: Tuesday to Thursday, or Monday and Friday. */
function daysText(days: readonly Day[]): string {
  const at = days.map((d) => DAYS.indexOf(d));
  const run = days.length > 2 && at.every((n, i) => i === 0 || n === at[i - 1]! + 1);
  return run ? `${DAY_WORDS[days[0]!]} to ${DAY_WORDS[days.at(-1)!]}` : join(days.map((d) => DAY_WORDS[d]));
}

const PLACE_WORDS: Readonly<Record<Place, readonly [own: string, told: string]>> = { home: ['Home', 'at home'], office: ['Office', 'at the office'], off: ['Off', 'off'] };

function weekParts(v: unknown): [Place, Day[]][] {
  const week = v && typeof v === 'object' && !Array.isArray(v) ? (v as Partial<Record<Day, Place>>) : {};
  return PLACES.flatMap((p): [Place, Day[]][] => { const days = DAYS.filter((d) => week[d] === p); return days.length ? [[p, days]] : []; });
}

/** The line one answer writes, or nothing for a blank one. */
export function lineOf(f: Field, v: Answers[string] | undefined): string | undefined {
  if (v === undefined) return undefined;
  if (f.kind === 'switch') return v === true ? f.writes : undefined;
  if (f.kind === 'text') return typeof v === 'string' && v.trim() ? `${f.lead} ${flat(v)}`.trim() : undefined;
  if (f.kind === 'people') { const all = people(v); return all.length ? `${f.lead} ${join(all.map(named))}.` : undefined; }
  const parts = weekParts(v);
  return parts.length ? `They are ${join(parts.map(([p, days]) => `${PLACE_WORDS[p][1]} ${daysText(days)}`))}.` : undefined;
}

/** The lines a talk card writes: none until it is saved, then one for every choice but those the organization sets for everyone. */
export function talkLines(answers: Answers | undefined, everyone: readonly string[] = []): string[] {
  const t = talkOf(answers);
  if (!Object.keys(t).length) return [];
  const all = { ...TALK_START, ...t };
  return TALK.filter((c) => !everyone.includes(c.id)).map((c) => (all[c.id] === c.a.value ? c.a.writes : c.b.writes));
}

/** What agents read from one card, as Markdown under its name; empty while it is blank. */
export function cardText(card: CardSpec, answers: Answers | undefined, form: Form = FORM_START): string {
  if (card.id === 'talk') return section(card.title, talkLines(answers, form.everyone));
  const by = card.sections.map((s) => s.fields.flatMap((f) => lineOf(f, answers?.[f.id]) ?? []));
  return section(card.title, by.flat());
}
const TOLD: Readonly<Record<string, string>> = { 'About me': 'About them', 'How to talk to me': 'How to talk to them', 'My work': 'Their work', 'My week': 'Their week' };
const section = (title: string, lines: readonly string[]): string => (lines.length ? `### ${TOLD[title] ?? title}\n${lines.map((l) => `- ${l}`).join('\n')}` : '');

/** The cards every conversation reads, as one text. */
export function alwaysText(form: Form, cards: Cards): string {
  return cardsOf(form).filter((c) => c.when === 'always').map((c) => cardText(c, cards[c.id], form)).filter(Boolean).join('\n\n');
}

const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;
const sentence = (s: string): string => { const line = flat(s); const cut = line.length > 90 ? `${line.slice(0, 88).trimEnd()}…` : line; return /[.!?…]$/.test(cut) ? cut : `${cut}.`; };

/** What a card says of its answers on the page, in the person's own voice; undefined while it is blank. */
export function summaryOf(card: CardSpec, answers: Answers | undefined): string | undefined {
  const a = answers ?? {};
  if (card.id === 'talk') {
    const t = talkOf(a);
    if (!Object.keys(t).length) return undefined;
    const all = { ...TALK_START, ...t };
    return `${all['length'] === 'short' ? 'Short' : 'Full'}, ${all['first'] === 'answer' ? 'answer' : 'reason'} first, ${all['form'] === 'list' ? 'as a list' : 'in sentences'}.${all['push'] === 'on' ? ' Pushes back.' : ''}`;
  }
  if (card.id === 'mail') {
    const matter = people(a['people']).length;
    const noise = [a['newsletters'], a['meetings']].filter((x) => x === true).length + String(a['noise'] ?? '').split('\n').filter((l) => l.trim()).length;
    const said = [matter ? `${count(matter, 'person', 'people')} who always ${matter === 1 ? 'matters' : 'matter'}.` : '', noise ? `${count(noise, 'kind', 'kinds')} of noise.` : ''].filter(Boolean).join(' ');
    if (said) return said;
  }
  if (card.id === 'week') {
    const parts = weekParts(a['days']);
    if (parts.length) return parts.map(([p, days]) => `${PLACE_WORDS[p][0]} ${daysText(days)}.`).join(' ');
  }
  if (card.id === 'about') {
    const said = [typeof a['role'] === 'string' && a['role'].trim() ? sentence(a['role']) : '', people(a['boss']).length ? `Reports to ${join(people(a['boss']).map((p) => p.name))}.` : ''].filter(Boolean).join(' ');
    if (said) return said;
  }
  if (card.id === 'work') {
    const said = [a['vantage'] === true ? 'Work I owe goes to my Vantage tasks.' : '', people(a['readers']).length ? `Status goes to ${join(people(a['readers']).map((p) => p.name))}.` : ''].filter(Boolean).join(' ');
    if (said) return said;
  }
  const n = card.sections.flatMap((s) => s.fields).filter((f) => lineOf(f, a[f.id])).length;
  return n ? `${count(n, 'answer', 'answers')} filled in.` : undefined;
}

/** The section a field sits in, on a card an organization asks. */
export const sectionOf = (card: CardSpec, field: string): Section | undefined => card.sections.find((s) => s.fields.some((f) => f.id === field));

/** The answers with every blank one left out, so a card emptied by hand is the same as one never filled. */
export function tidy(answers: Answers): Answers {
  return Object.fromEntries(Object.entries(answers).flatMap(([k, v]) => {
    if (v === false || v === '' || (typeof v === 'string' && !v.trim()) || (Array.isArray(v) && !v.length)) return [];
    if (typeof v === 'object' && !Array.isArray(v) && !Object.keys(v).length) return [];
    return [[k, typeof v === 'string' ? v.trim() : v]];
  }));
}
