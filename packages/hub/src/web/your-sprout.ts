/**
 * Your Sprout (VAN-5096): the pages at the top of Preferences where a
 * person shapes their own Sprout. The first page is eight cards, each with
 * what it says and when agents read it, and a meter of everything a
 * conversation reads. Each card opens on a page of its own: a short form
 * (cards/fields.ts), how to talk to them, their writing voice (VAN-5097),
 * their own words, and the settings that are not words. A team space's
 * publishing voice and the organization's draw from here too.
 */
import type { Answers, CardId, CardSpec, Cards, Form } from '../cards/fields.ts';
import { cardsOf, summaryOf } from '../cards/fields.ts';
import type { Fact } from '../prefs/model.ts';
import type { Stack, StackPart } from '../sprout/stack.ts';
import { CHIEF_ASKED, type StackPick } from '../sprout/stack-see.ts';
import { voiceSummary, type PersonVoice, type TeamVoice } from '../voice/model.ts';
import type { VoiceVersion } from '../voice/store.ts';
import type { Study } from '../voice/study.ts';
import type { Suggestion } from '../voice/suggestions.ts';
import type { PrefsModel } from './settings-prefs.ts';
import type { SettingsSection } from './settings-model.ts';

export const YOUR_SPROUT_PATH = '/settings/sprout';
export const sproutCardHref = (id: string): string => `${YOUR_SPROUT_PATH}/${id}`;
export const VOICE_FOUND = `${YOUR_SPROUT_PATH}/voice/found`;

/** The cards that are not forms, in their place among the ones that are. */
const VOICE = { id: 'voice', title: 'My writing voice', read: 'Read when it writes as you', blank: 'How agents write what goes out as you.' };
const WORDS = { id: 'words', title: 'In my own words', read: 'Read always', blank: 'Anything the cards do not ask.' };
const ENGINE = { id: 'engine', title: 'Engine', read: 'Settings, not words', blank: 'Model, computer, chat view, jobs.' };
/** A page beside the cards: it is read, not filled in. */
const TOOLS = { id: 'tools', title: 'What your agent can do' };

export interface SproutCard {
  readonly id: string;
  readonly title: string;
  readonly href: string;
  /** Who reads it, and when. */
  readonly read: string;
  /** What it says now; undefined while it is blank. */
  readonly summary?: string;
  /** What it is for, said while it is blank. */
  readonly blank: string;
  /** How many suggestions wait on it. */
  readonly waits?: number;
}

/** Whose words a part of the stack is, as the meter colors it. */
export type Whose = 'organization' | 'style' | 'domains' | 'space' | 'you';
export interface ReadsMeter {
  readonly size: number;
  readonly budget: number;
  readonly parts: readonly { readonly whose: Whose; readonly size: number }[];
}

export const whoseOf = (x: StackPart): Whose => ({ estate: 'organization', persona: 'style', domain: 'domains', space: 'space', area: 'space', person: 'you', role: 'organization' } as const)[x.layer];

/** How much of its room the stack takes, by whose words they are. */
export function readsMeter(stack: Stack, budget: number): ReadsMeter {
  const by = new Map<Whose, number>([['organization', 0], ['style', 0], ['domains', 0], ['space', 0], ['you', 0]]);
  for (const x of stack.parts) by.set(whoseOf(x), by.get(whoseOf(x))! + x.text.length);
  const parts = [...by].map(([whose, size]) => ({ whose, size }));
  return { parts, budget, size: parts.reduce((n, x) => n + x.size, 0) };
}

/** Every page of Your Sprout an organization asks, in the order of its cards. */
export function sproutPages(form: Form): readonly { readonly id: string; readonly title: string }[] {
  const at = new Map<string, { readonly id: string; readonly title: string }>([...cardsOf(form).map((c) => [c.id, c] as const), ...(form.off.includes('voice') ? [] : [['voice', VOICE] as const]), ['words', WORDS], ['engine', ENGINE], ['tools', TOOLS]]);
  return ['about', 'talk', 'voice', 'mail', 'work', 'week', 'words', 'engine', 'tools'].flatMap((id) => at.get(id) ?? []);
}

/** The pages as the nav lists them under Your Sprout. */
export const sproutSections = (form: Form, on?: string): SettingsSection[] => sproutPages(form).map((x) => ({ label: x.title, id: x.id, href: sproutCardHref(x.id), ...(x.id === on ? { on: true as const } : {}) }));

export interface YourSproutModel {
  readonly cards: readonly SproutCard[];
  readonly reads: ReadsMeter;
}

export function yourSproutModel(o: { readonly form: Form; readonly cards: Cards; readonly voice?: PersonVoice; readonly waits: number; readonly reads: ReadsMeter }): YourSproutModel {
  const forms = new Map<string, CardSpec>(cardsOf(o.form).map((c) => [c.id, c]));
  const own = new Map([[VOICE.id, VOICE], [WORDS.id, WORDS], [ENGINE.id, ENGINE]]);
  const cards = sproutPages(o.form).filter((x) => x.id !== TOOLS.id).map(({ id }): SproutCard => {
    const spec = forms.get(id);
    const at = spec ?? own.get(id)!;
    const summary = spec ? summaryOf(spec, o.cards[spec.id]) : id === 'voice' && o.voice ? voiceSummary(o.voice) : undefined;
    return { id, title: at.title, href: sproutCardHref(id), read: at.read, blank: at.blank, ...(summary ? { summary } : {}), ...(id === 'voice' && o.waits ? { waits: o.waits } : {}) };
  });
  return { cards, reads: o.reads };
}

/** One card that is a short form. */
export interface SproutCardModel {
  readonly card: CardSpec;
  readonly answers: Answers;
  /** The person's facts, which their agents are handed beside About me. */
  readonly facts?: readonly Fact[];
}

export interface SproutTalkModel {
  readonly answers: Answers;
  /** The ways of talking the organization sets for everyone. */
  readonly everyone: readonly string[];
  /** The persona it starts from. */
  readonly persona?: string;
}

/** One layer of what an agent reads, whole. */
export interface ReadsPart {
  readonly whose: Whose;
  readonly title: string;
  /** Who sets it, and its version where it keeps versions. */
  readonly by: string;
  readonly text: string;
}

/** Everything an agent reads, whole, in the order it is read. */
export interface SproutReadsModel {
  readonly reads: ReadsMeter;
  readonly parts: readonly ReadsPart[];
  /** Whose it is and where, with the others to look up; none on a page that shows one stack alone. */
  readonly ask?: { readonly who: string; readonly at: string; readonly picks: { readonly who: readonly StackPick[]; readonly at: readonly StackPick[] } };
}

const PART: Readonly<Record<string, string>> = { facts: 'Facts about you', cards: 'Your cards', standing: 'Your own words' };

/** What a layer is called on the page, and who sets it. `their` is whose tools its handed layers came with. */
function rowOf(x: Pick<StackPart, 'layer' | 'name'> & { readonly version?: string }, their: 'your' | 'its'): Omit<ReadsPart, 'text' | 'whose'> {
  const at = x.version ? `, version ${x.version}` : '';
  switch (x.layer) {
    case 'estate':
      return { title: 'Your organization', by: `Set by its admins${at}` };
    case 'persona':
      return { title: `Style: ${x.name}`, by: `Set by the organization's admins${at}` };
    case 'domain':
      return { title: x.name, by: `Handed out with ${their} tools${at}` };
    case 'space':
      return { title: `Space: ${x.name}`, by: `Set by the space's owner${at}` };
    case 'area':
      return { title: `Area: ${x.name}`, by: `Set by the space's owner and the area's steward${at}` };
    case 'person':
      return { title: PART[x.name] ?? x.name, by: 'Yours' };
    case 'role':
      return { title: 'Chief of staff', by: "Set by the organization's admins" };
  }
}

export function sproutReadsModel(stack: Stack, reads: ReadsMeter, ask?: SproutReadsModel['ask']): SproutReadsModel {
  const their = ask?.who && ask.who !== CHIEF_ASKED ? 'its' : 'your';
  // A space and an area by their names, as the picker says them, never their slugs.
  const placed = (x: StackPart): StackPart => {
    const label = x.layer === 'space' || x.layer === 'area' ? ask?.picks.at.find((k) => k.value === x.name)?.label : undefined;
    return label ? { ...x, name: x.layer === 'area' ? label.slice(label.indexOf(': ') + 2) : label } : x;
  };
  const rows: ReadsPart[] = stack.parts.map((x) => ({ whose: whoseOf(x), text: x.text, ...rowOf(placed(x), their) }));
  // A layer handed out with no words yet stands in its place, so an admin sees what is owed.
  for (const name of stack.missing) {
    const before = new Set(stack.handed.layers.slice(0, stack.handed.layers.indexOf(name)));
    const last = Math.max(rows.findLastIndex((r) => r.whose === 'domains' && before.has(r.title)), rows.findLastIndex((r) => r.whose === 'organization' && r.title !== 'Chief of staff'), rows.findLastIndex((r) => r.whose === 'style'));
    rows.splice(last + 1, 0, { whose: 'domains', text: '', ...rowOf({ layer: 'domain', name }, their) });
  }
  return { reads, parts: rows, ...(ask ? { ask } : {}) };
}

/** Where a voice saves and what waits on it, the same for a person's, a team's, and the organization's. */
interface VoicePage {
  /** The voice's own API address: GET, PUT, and what hangs under it. */
  readonly api: string;
  readonly version: number;
  readonly versions: readonly VoiceVersion[];
  readonly suggestions: readonly Suggestion[];
  readonly study?: Study;
}

export interface SproutVoiceModel extends VoicePage {
  readonly page: 'voice' | 'found';
  readonly voice: PersonVoice;
}

export interface TeamVoiceModel extends VoicePage {
  readonly voice: TeamVoice;
  /** The team space whose voice it is; the organization's own has none. */
  readonly space?: { readonly slug: string; readonly name: string };
  /** The organization's voice, which holds for every team, on a team's page. */
  readonly org?: TeamVoice;
  /** The reader changes it. */
  readonly mine: boolean;
}

export type SproutWordsModel = Pick<PrefsModel, 'api' | 'prefs'>;
export type SproutEngineModel = PrefsModel;

export const cardOf = (form: Form, id: string): CardSpec | undefined => cardsOf(form).find((c) => c.id === (id as CardId));
