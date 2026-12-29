/**
 * The cards an organization fills in for its Sprout (VAN-5021 point 19):
 * who it is, how Sprout talks and what it may never do here, its own words,
 * where its things are, and whom to ask when Sprout cannot help. They work
 * as a person's own cards do (fields.ts): each answer writes words set
 * ahead of time. They are kept with the organization's instructions, one
 * version for both, and touch no database here.
 */
import { lineOf, tidy, type Answers, type CardSpec } from './fields.ts';

export const ORG_CARD_IDS = ['who', 'talk', 'rules', 'words', 'where', 'cannot'] as const;
export type OrgCardId = (typeof ORG_CARD_IDS)[number];
export type OrgCards = Partial<Readonly<Record<OrgCardId, Answers>>>;

/** Two answers to one question, and the line the one picked writes. */
export interface OrgPick {
  readonly id: string;
  readonly a: { readonly says: string; readonly writes: string };
  readonly b: { readonly says: string; readonly writes: string };
}

export interface OrgCard extends Omit<CardSpec, 'id'> {
  readonly id: OrgCardId;
  /** Asked first, as two answers side by side. */
  readonly pick?: OrgPick;
}

export const ORG_CARDS: readonly OrgCard[] = [
  {
    id: 'who',
    title: 'Who we are',
    lead: 'What Sprout should know about your organization before it says a word.',
    when: 'always',
    read: 'Read always',
    blank: 'What you make or do, for whom, and where.',
    sections: [
      {
        id: 'who',
        fields: [
          { id: 'do', kind: 'text', label: 'What we do', lead: 'What this organization does:', rows: 2, hint: 'Like: We make and ship store displays.' },
          { id: 'size', kind: 'text', label: 'How big we are, and where', lead: 'Its size and places:', rows: 2, hint: 'Like: 240 people, 3 sites.' },
          { id: 'serve', kind: 'text', label: 'Who we serve', lead: 'Whom it serves:', rows: 2 },
          { id: 'now', kind: 'text', label: 'What matters most this year', lead: 'What matters most this year:', rows: 3 },
        ],
      },
    ],
  },
  {
    id: 'talk',
    title: 'How Sprout talks here',
    lead: "How it sounds to everyone. A person's own card still wins for them.",
    when: 'always',
    read: 'Read always',
    blank: 'Friendly or formal, short or full.',
    sections: [
      {
        id: 'tone',
        fields: [{ id: 'tone', kind: 'text', label: 'How it should sound', lead: 'How to sound here:', rows: 2, hint: 'Like: Friendly and plain.' }],
      },
      {
        id: 'ways',
        title: 'Ways of talking',
        fields: [
          { id: 'first', kind: 'switch', label: 'Answer first, then the reason', writes: 'Start with the answer, then the reason.' },
          { id: 'plain', kind: 'switch', label: 'Plain words', writes: 'Use everyday words, and explain a word only specialists use.' },
          { id: 'ask', kind: 'switch', label: 'Ask when a request can mean two things', writes: 'When a request can mean two things, ask which one before you do either.' },
          { id: 'next', kind: 'switch', label: 'End with what to do next', writes: 'End with what to do next.' },
        ],
      },
    ],
  },
  {
    id: 'rules',
    title: 'House rules',
    lead: 'Turn on what matters here. Each switch writes one fixed line.',
    when: 'always',
    read: 'Read always',
    blank: 'What it must always do, and never do.',
    pick: {
      id: 'facts',
      a: { says: 'The travel limit is $75 a day. That is from the Travel policy, updated in October.', writes: 'State a fact you found as a fact, once, and say how new its source is.' },
      b: { says: 'The travel limit is usually around $75 a day, but check with your manager to be safe.', writes: 'When a fact sets what someone may spend, sign, or promise, tell them to check it with their manager.' },
    },
    sections: [
      {
        id: 'rules',
        title: 'Rules',
        fields: [
          { id: 'source', kind: 'switch', label: 'Name the source of a fact', writes: 'Say where a fact came from, with its link.' },
          { id: 'price', kind: 'switch', label: 'Never promise a price or a date to a customer', writes: 'Never state a price or date to a customer as final.' },
          { id: 'hr', kind: 'switch', label: 'Send people to HR for pay and leave', writes: 'For pay, leave, or a complaint, name the HR contact and stop.' },
          { id: 'unsure', kind: 'switch', label: 'Say when it is not sure', writes: 'Say so when you are not sure.' },
          { id: 'language', kind: 'switch', label: 'Speak the language the person writes in', writes: 'Answer in the language the person writes in.' },
        ],
      },
      { id: 'else', title: 'Anything else', fields: [{ id: 'else', kind: 'text', label: 'Anything else', lead: 'Also:', rows: 3, hint: 'Like: Call our stores "partners", never "customers".' }] },
    ],
  },
  {
    id: 'words',
    title: 'Our words',
    lead: 'What your own words mean, one on each line.',
    when: 'always',
    read: 'Read always',
    blank: 'Words an outsider would get wrong.',
    sections: [{ id: 'words', fields: [{ id: 'words', kind: 'text', label: 'Our words', lead: 'Words this organization uses, and what each means:', rows: 8, hint: 'Like: drop: a delivery date' }] }],
  },
  {
    id: 'where',
    title: 'Where things live',
    lead: 'Where Sprout should look first, one on each line.',
    when: 'needed',
    read: 'Read when it looks something up',
    blank: 'Where policies, prices, and plans are kept.',
    sections: [{ id: 'where', fields: [{ id: 'where', kind: 'text', label: 'Where things live', lead: 'Where this organization keeps things:', rows: 8, hint: 'Like: Policies: the Library space' }] }],
  },
  {
    id: 'cannot',
    title: 'When it cannot help',
    lead: 'Who should people ask instead?',
    when: 'always',
    read: 'Read always',
    blank: 'Who should people ask instead?',
    sections: [
      {
        id: 'cannot',
        fields: [
          { id: 'ask', kind: 'text', label: 'Whom to ask instead', lead: 'When you cannot help, say so and name whom to ask:', rows: 4, hint: 'Like: Computers and sign-ins: the service desk' },
          { id: 'never', kind: 'text', label: 'What Sprout should not try here', lead: 'Never try these; say whom to ask instead:', rows: 3 },
        ],
      },
    ],
  },
];

export const isOrgCard = (id: string): id is OrgCardId => (ORG_CARD_IDS as readonly string[]).includes(id);
export const orgCard = (id: OrgCardId): OrgCard => ORG_CARDS.find((c) => c.id === id)!;

/** The lines one card writes; none while it is blank. */
export function orgCardLines(card: OrgCard, answers: Answers | undefined): string[] {
  if (!answers || !Object.keys(tidy(answers)).length) return [];
  const pick = card.pick && answers[card.pick.id];
  return [...(card.pick && (pick === 'a' || pick === 'b') ? [card.pick[pick].writes] : []), ...card.sections.flatMap((s) => s.fields.flatMap((f) => lineOf(f, answers[f.id]) ?? []))];
}

/** One card as Markdown under its name; empty while it is blank. */
export function orgCardText(card: OrgCard, answers: Answers | undefined): string {
  const lines = orgCardLines(card, answers);
  return lines.length ? `### ${card.title}\n${lines.map((l) => `- ${l}`).join('\n')}` : '';
}

/** Where a card read only when needed is read. */
export const orgCardAddress = (id: OrgCardId): string => `instructions/@org/cards/${id}`;

/** What every session reads of the cards, and then of the words an admin wrote beside them. */
export function estateTold(cards: OrgCards, text: string): string {
  const always = ORG_CARDS.filter((c) => c.when === 'always').map((c) => orgCardText(c, cards[c.id]));
  const where = orgCardLines(orgCard('where'), cards.where).length ? `Before you look for a document, a number, or a person's part in something, read ${orgCardAddress('where')}: it says where this organization keeps things.` : '';
  return [...always, where, text.trim()].filter(Boolean).join('\n\n');
}

/** What a card says of its answers on its page: its first words, and how many switches are on; none while it is blank. */
export function orgSummary(card: OrgCard, answers: Answers | undefined): string | undefined {
  if (!orgCardLines(card, answers).length) return undefined;
  const fields = card.sections.flatMap((s) => s.fields);
  const words = fields.flatMap((f) => (f.kind === 'text' && typeof answers?.[f.id] === 'string' ? String(answers[f.id]).split('\n').map((l) => l.trim()).filter(Boolean) : []));
  const on = fields.filter((f) => f.kind === 'switch' && answers?.[f.id] === true).map((f) => f.label);
  if (card.id === 'words') return `${words.length} ${words.length === 1 ? 'word' : 'words'}, such as ${words[0]}.`;
  const says = card.id === 'rules' ? [`${on.length} on.`, ...on.slice(0, 2).map(stop)] : [...words.slice(0, 2).map(stop), ...on.slice(0, 2).map(stop)];
  const line = says.join(' ');
  return line.length > 140 ? `${line.slice(0, 138).trimEnd()}…` : line;
}
const stop = (s: string): string => (/[.!?…]$/.test(s) ? s : `${s}.`);

/** One made-up question and the answer Sprout would give under a set of house rules, so an admin sees each switch change it. */
export const ORG_ASK = 'What can I spend on dinner in Chicago?';
export function orgSample(a: Answers): string {
  const parts = [a['facts'] === 'b' ? 'It is usually $75 a day for all meals, but check with your manager.' : '$75 a day covers all meals.'];
  if (a['source'] === true) parts.push('That is from the Travel policy.');
  if (a['unsure'] === true) parts.push('I could not tell whether tips count, so ask before you add them.');
  return parts.join(' ');
}
