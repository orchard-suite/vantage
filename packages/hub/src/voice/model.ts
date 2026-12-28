/**
 * A writing voice (VAN-5097): how an agent writes something other people
 * get. A person has one, for the mail and chat that go out as them: what is
 * true always, then groups of readers that hold only what differs. A team
 * space has one, and the organization, for what is published for many: how
 * it sounds, what it never does, and what each kind of page adds. This file
 * is the whole of what a voice says, and the text an agent reads of it. It
 * touches no database, so the pages draw from it too.
 */
import { z } from 'zod';
import { PersonSchema, type Person } from '../cards/fields.ts';

/** The longest text a voice keeps in one part: a whole profile a person already wrote comes in as it is. */
export const VOICE_TEXT_MAX = 60_000;
const Words = z.string().max(VOICE_TEXT_MAX);
const Id = z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/, 'a short name in lower case');
const Dial = z.number().int().min(0).max(100);

export const DialsSchema = z.object({ formal: Dial, guarded: Dial, humor: Dial }).strict();
export type Dials = z.output<typeof DialsSchema>;

const GroupSchema = z.object({ id: Id, name: z.string().trim().min(1).max(60), dials: DialsSchema, text: Words.default(''), people: z.array(PersonSchema).max(200).default([]), examples: z.array(z.string().trim().min(1).max(1200)).max(8).default([]) }).strict();
export type Group = z.output<typeof GroupSchema>;

/** A way of writing used only when it is asked for by name, or by the job that names it: a status report's form, for one. */
const StyleSchema = z.object({ id: Id, name: z.string().trim().min(1).max(80), when: z.string().trim().max(200).default(''), text: Words }).strict();
export type Style = z.output<typeof StyleSchema>;

export const LEVELS = ['director', 'vp', 'chief'] as const;
export type Level = (typeof LEVELS)[number];
export const LEVEL_WORDS: Readonly<Record<Level, string>> = { director: 'Directors and above', vp: 'VP and above', chief: 'Chiefs and presidents' };

/** The group of everyone in no other; it is always there. */
export const EVERYONE = 'everyone';

export const USES = ['email', 'teams', 'status', 'documents'] as const;
export type Use = (typeof USES)[number];
export const USE_WORDS: Readonly<Record<Use, string>> = { email: 'Email', teams: 'Teams', status: 'Weekly status', documents: 'Documents' };

export const PersonVoiceSchema = z
  .object({
    rules: z.array(z.string().trim().min(1).max(200)).max(60).default([]),
    text: Words.default(''),
    groups: z.array(GroupSchema).min(1).max(12),
    titles: z.object({ on: z.boolean(), from: z.enum(LEVELS), group: Id }).strict(),
    use: z.array(z.enum(USES)).max(USES.length),
    learn: z.boolean(),
    styles: z.array(StyleSchema).max(20).default([]),
  })
  .strict()
  .refine((v) => v.groups.some((g) => g.id === EVERYONE), 'the group for everyone else is always there')
  .refine((v) => new Set(v.groups.map((g) => g.id)).size === v.groups.length, 'each group has a name of its own');
export type PersonVoice = z.output<typeof PersonVoiceSchema>;

export const KINDS = ['docs', 'blog', 'news'] as const;
export type PageKind = (typeof KINDS)[number];
export const KIND_WORDS: Readonly<Record<PageKind, string>> = { docs: 'Docs', blog: 'Blog', news: 'News' };

export const TeamVoiceSchema = z
  .object({ sound: Words.default(''), never: Words.default(''), kinds: z.object({ docs: Words.default(''), blog: Words.default(''), news: Words.default('') }).strict().default({ docs: '', blog: '', news: '' }), styles: z.array(StyleSchema).max(20).default([]) })
  .strict();
export type TeamVoice = z.output<typeof TeamVoiceSchema>;
export type Voice = PersonVoice | TeamVoice;

/** The three groups a person's voice starts with, before they or a study tune any. */
export const PERSON_START: PersonVoice = {
  rules: [],
  text: '',
  groups: [
    { id: 'peers', name: 'Close peers', dials: { formal: 15, guarded: 10, humor: 75 }, text: '', people: [], examples: [] },
    { id: 'leaders', name: 'Leaders', dials: { formal: 75, guarded: 80, humor: 8 }, text: '', people: [], examples: [] },
    { id: EVERYONE, name: 'Everyone else', dials: { formal: 42, guarded: 40, humor: 32 }, text: '', people: [], examples: [] },
  ],
  titles: { on: true, from: 'vp', group: 'leaders' },
  use: ['email', 'teams', 'status'],
  learn: true,
  styles: [],
};
export const TEAM_START: TeamVoice = { sound: '', never: '', kinds: { docs: '', blog: '', news: '' }, styles: [] };

/** Whether a voice says anything of its own yet. */
export const isBlankPerson = (v: PersonVoice): boolean => JSON.stringify(v) === JSON.stringify(PERSON_START);
export const isBlankTeam = (v: TeamVoice): boolean => !v.sound.trim() && !v.never.trim() && !KINDS.some((k) => v.kinds[k].trim()) && !v.styles.length;

/** What a voice's card says of it, in a line; undefined while it says nothing of its own. */
export function voiceSummary(v: PersonVoice): string | undefined {
  const lines = v.rules.length ? v.rules : v.text.split('\n').map((l) => l.replace(/^[\s>#*-]+/, '').replace(/\*\*/g, '').trim()).filter((l) => l && !/^[A-Z][^.!?]{0,40}$/.test(l));
  let said = '';
  for (const l of lines) {
    const next = `${said}${said ? ' ' : ''}${/[.!?]$/.test(l) ? l : `${l}.`}`;
    if (next.length > 110) break;
    said = next;
  }
  if (said) return said;
  return isBlankPerson(v) ? undefined : `${v.groups.length} groups of readers.`;
}

/** The more careful of two groups: the more guarded, then the more formal. A message with a mix takes the most careful of all. */
export const careful = (a: Group, b: Group): Group => (b.dials.guarded - a.dials.guarded || b.dials.formal - a.dials.formal) > 0 ? b : a;

/** How high a job title stands: none, a director, a VP, or a chief. "Vice president" holds the word president, so it is read first, and an assistant to a chief is no chief. */
export function levelOf(title: string | undefined): Level | undefined {
  const t = (title ?? '').toLowerCase();
  if (!t || /\b(assistant|secretary|coordinator) (to|for)\b|\bexecutive assistant\b/.test(t)) return undefined;
  if (/\b(vice president|vp|svp|evp|avp)\b/.test(t)) return 'vp';
  if (/\b(chief [a-z]+(?: [a-z]+)? officer|ceo|cfo|coo|cto|cio|ciso|cmo|cpo|president|founder|owner)\b/.test(t) && !/\b(product|process|service|business) owner\b/.test(t)) return 'chief';
  if (/\b(director|head of)\b/.test(t)) return 'director';
  return undefined;
}

/** A person a message goes to, as the hub knows them: their title when the directory gave one. */
export interface Reader {
  readonly address: string;
  readonly name?: string | undefined;
  readonly title?: string | undefined;
  readonly copied?: boolean | undefined;
}

export interface Placed {
  readonly reader: Reader;
  readonly group: Group;
  readonly by: 'name' | 'title' | 'rest';
}

const same = (a: string | undefined, b: string | undefined): boolean => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();

/** The group one reader falls in: placed by name wins, then the title rule, then everyone else. */
export function placeOf(v: PersonVoice, reader: Reader): Placed {
  const named = v.groups.find((g) => g.people.some((p) => same(p.email, reader.address) || (!p.email && same(p.name, reader.name))));
  if (named) return { reader, group: named, by: 'name' };
  const level = levelOf(reader.title);
  const up = v.titles.on && level && LEVELS.indexOf(level) >= LEVELS.indexOf(v.titles.from) ? v.groups.find((g) => g.id === v.titles.group) : undefined;
  if (up) return { reader, group: up, by: 'title' };
  return { reader, group: v.groups.find((g) => g.id === EVERYONE)!, by: 'rest' };
}

export interface Choice {
  readonly group: Group;
  /** Why this group, in a sentence a person reads on the draft. */
  readonly why: string;
  readonly placed: readonly Placed[];
  /** The reader who settled it: the one a person moves when they pick another group. */
  readonly decider?: Reader | undefined;
}

const called = (r: Reader): string => r.name?.trim().split(/\s+/)[0] || r.address;

/** The group a message is written for: the most careful of everyone on it, copied people too. */
export function chooseGroup(v: PersonVoice, readers: readonly Reader[]): Choice {
  const placed = readers.map((r) => placeOf(v, r));
  if (!placed.length) return { group: v.groups.find((g) => g.id === EVERYONE)!, why: 'It names nobody, so it is written for everyone else.', placed };
  const group = placed.map((p) => p.group).reduce(careful);
  const first = placed.find((p) => p.group.id === group.id)!;
  const who = called(first.reader);
  const mixed = new Set(placed.map((p) => p.group.id)).size > 1;
  const why = mixed
    ? `${who} is ${first.reader.copied ? 'copied' : 'on it'}, so the careful one wins.`
    : first.by === 'name'
      ? `${who} is in this group.`
      : first.by === 'title'
        ? `${who}'s title puts them here.`
        : placed.length === 1
          ? `${who} is in no other group.`
          : 'They are in no other group.';
  return { group, why, placed, decider: first.reader };
}

const step = (n: number, low: string, mid: string, high: string): string => (n < 30 ? low : n < 60 ? mid : high);

/** Three dials as the words an agent follows. */
export function dialWords(d: Dials): string {
  return [step(d.formal, 'Casual.', 'Friendly and professional.', 'Formal.'), step(d.guarded, 'Say it straight, with nothing held back.', 'Say what matters and leave the inside talk out.', 'Be careful: facts only, no guesses, no blame, nothing that could be read two ways.'), step(d.humor, 'No jokes.', 'Light, but no jokes at the reader.', 'Jokes and dry asides are welcome.')].join(' ');
}

/** The three made-up messages a person sees each group in. */
export const SAMPLES = [
  { id: 'slip', label: 'A date slipped' },
  { id: 'no', label: 'Saying no' },
  { id: 'good', label: 'Good news' },
] as const;
export type SampleId = (typeof SAMPLES)[number]['id'];

const SAMPLE: Readonly<Record<SampleId, { readonly casual: string; readonly quip: string; readonly middle: string; readonly warm: string; readonly careful: string }>> = {
  slip: {
    casual: "Rollout's slipping a week. Two sites need new wiring,",
    quip: ' because of course they do.',
    middle: 'Quick update: the rollout moves to March 10. Two sites need wiring first. Nothing you need to do.',
    warm: ' The wiring had other plans.',
    careful: "The rollout moves from March 3 to March 10. Two sites need new wiring first. The budget doesn't change.",
  },
  no: {
    casual: "Nope, not this one. It'd break the nightly run",
    quip: " and we'd both hear about it.",
    middle: "We can't do this one as written, since it would stop the nightly run. Here's a way that works.",
    warm: ' The nightly run holds a grudge.',
    careful: "I don't recommend this. It puts the nightly run at risk. There's a safer way, and I can have it to you Thursday.",
  },
  good: {
    casual: "It's live, and nothing caught fire.",
    quip: ' Drinks are on you.',
    middle: "Good news, the new checkout is live. If anything looks off, tell us and we'll fix it.",
    warm: ' Go ahead, buy something.',
    careful: 'The new checkout is live as of this morning. Orders are flowing with no errors.',
  },
};

/** One made-up message as a group's dials would have it. */
export function sampleOf(id: SampleId, d: Dials): string {
  const s = SAMPLE[id];
  const care = Math.max(d.formal, d.guarded);
  if (care >= 60) return s.careful;
  if (care >= 30) return `${s.middle}${d.humor >= 60 ? s.warm : ''}`;
  return d.humor >= 40 ? `${s.casual}${s.quip}` : `${s.casual.replace(/,$/, '')}${/[.]$/.test(s.casual) ? '' : '.'}`;
}

const bullets = (xs: readonly string[]): string => xs.map((x) => `- ${x}`).join('\n');
const part = (title: string, body: string): string[] => (body.trim() ? [`## ${title}`, body.trim()] : []);

/** A person's voice for one group, as an agent reads it before it writes as them. */
export function personText(name: string, v: PersonVoice, group: Group): string {
  return [
    `# Write as ${name}, to ${group.name.toLowerCase()}`,
    'Write it as they would, so the reader hears them and never an assistant. Say only what they know and asked for.',
    ...part('True every time', [bullets(v.rules), v.text.trim()].filter(Boolean).join('\n\n')),
    ...part(`For ${group.name.toLowerCase()}`, [dialWords(group.dials), group.text.trim()].filter(Boolean).join('\n\n')),
    ...part('Messages they wrote to this group', group.examples.map((e) => `> ${e.replace(/\n/g, '\n> ')}`).join('\n\n')),
    ...(v.styles.length ? part('Styles to use only when one is asked for by name', bullets(v.styles.map((s) => `${s.name}${s.when ? `: ${s.when}` : ''}. Read voice/@me/style/${s.id}`))) : []),
  ].join('\n\n');
}

/** The styles a page in a space may be asked for in: the team's own first, where both keep one by the same name. */
export const stylesOf = (org: TeamVoice, team?: TeamVoice): readonly Style[] => [...(team?.styles ?? []), ...org.styles.filter((s) => !team?.styles.some((x) => x.id === s.id))];

/** What a page in a team's space, or the organization's, is written by: the organization's part holds for every team, then the team's own, then what its kind adds. */
export function teamText(org: TeamVoice, team: { readonly name: string; readonly voice: TeamVoice } | undefined, kind: PageKind | undefined, at: string): string {
  const kinds = kind ? [kind] : KINDS;
  const own = (title: string, v: TeamVoice): string[] => [...part(`${title}: how it sounds`, v.sound), ...part(`${title}: never`, v.never), ...kinds.flatMap((k) => part(`${title}: ${KIND_WORDS[k].toLowerCase()}`, v.kinds[k]))];
  const styles = stylesOf(org, team?.voice);
  return [
    `# Write as ${team ? team.name : 'the organization'}, for many readers`,
    `This is published, so it sounds the same whoever writes it. Do not write it in one person's own voice.`,
    ...own('The organization', org),
    ...(team ? own(team.name, team.voice) : []),
    ...(styles.length ? part('Styles to use only when one is asked for by name', bullets(styles.map((s) => `${s.name}${s.when ? `: ${s.when}` : ''}. Read ${at}/style/${s.id}`))) : []),
  ].join('\n\n');
}

/** The part of a voice a suggestion changes: its rules, its text, one group's or style's, how a team sounds, what it never does, or what a kind adds. */
export function sectionText(v: Voice, section: string): string | undefined {
  const [head, id] = section.split(':') as [string, string | undefined];
  if ('groups' in v) {
    if (head === 'rules') return v.rules.join('\n');
    if (head === 'text') return v.text;
    if (head === 'group') return v.groups.find((g) => g.id === id)?.text;
  } else {
    if (head === 'sound' || head === 'never') return v[head];
    if (head === 'kind' && (KINDS as readonly string[]).includes(id ?? '')) return v.kinds[id as PageKind];
  }
  return head === 'style' ? v.styles.find((s) => s.id === id)?.text : undefined;
}

/** What a section is called on the page. */
export function sectionName(v: Voice, section: string): string {
  const [head, id] = section.split(':') as [string, string | undefined];
  if (head === 'rules' || head === 'text') return 'True in every group';
  if (head === 'group') return 'groups' in v ? (v.groups.find((g) => g.id === id)?.name ?? 'A group') : 'A group';
  if (head === 'sound') return 'How we sound';
  if (head === 'never') return 'Never';
  if (head === 'kind') return KIND_WORDS[id as PageKind] ?? 'A kind of page';
  return v.styles.find((s) => s.id === id)?.name ?? 'A style';
}

/** The voice with one section's text replaced. */
export function withSection(v: Voice, section: string, text: string): Voice {
  const [head, id] = section.split(':') as [string, string | undefined];
  if (head === 'style') return { ...v, styles: v.styles.map((s) => (s.id === id ? { ...s, text } : s)) } as Voice;
  if ('groups' in v) {
    if (head === 'rules') return { ...v, rules: [...new Set(text.split('\n').map((l) => l.trim()).filter(Boolean))] };
    if (head === 'text') return { ...v, text };
    return { ...v, groups: v.groups.map((g) => (g.id === id ? { ...g, text } : g)) };
  }
  if (head === 'kind') return { ...v, kinds: { ...v.kinds, [id as PageKind]: text } };
  return { ...v, [head]: text } as TeamVoice;
}

/** Puts a person in a group by name, and takes them out of every other. */
export function placePerson(v: PersonVoice, person: Person, group: string): PersonVoice {
  const other = (p: Person): boolean => !(same(p.email, person.email) || (!person.email && same(p.name, person.name)));
  return { ...v, groups: v.groups.map((g) => ({ ...g, people: [...g.people.filter(other), ...(g.id === group ? [person] : [])] })) };
}
