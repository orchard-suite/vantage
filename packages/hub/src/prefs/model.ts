/**
 * A person's preferences: the settings that follow them to every device.
 * Each has a name, a schema, and a default. To add one, add a line to PREFS;
 * the store, the API, and the frame read it from here. The look a person
 * picked stays on their account (theme.ts).
 */
import { z } from 'zod';
import { CardsSchema } from '../cards/schema.ts';
import { PERSONA_NAME } from '../sprout/personas.ts';
import { CHAT_ALOUD, CHAT_FOLDS, CHAT_TOOLS } from '../sprout/chat-view.ts';
import { TODAY_KINDS, WIDGET_SIZES } from '../widgets/kinds.ts';
import { ABOUT_MAX, ASK_MAX } from '../people/about.ts';
import { DAY_LANES, LANE_NAMES, type LaneName } from '../day/lanes.ts';
import { DayLanesSchema } from '../day/lanes-schema.ts';
import { PlacedBoardViewsSchema, PlacedDisplaysSchema, PlacedViewsSchema } from './display.ts';

/** Today's widgets a person hid, the size they picked for each, and those they show before they apply (prefs/today.ts). */
const TodayKinds = z.array(z.enum(TODAY_KINDS)).max(TODAY_KINDS.length);
const TodayWidgetsSchema = z.object({ hidden: TodayKinds, sizes: z.partialRecord(z.enum(TODAY_KINDS), z.enum(WIDGET_SIZES)), shown: TodayKinds.default([]) }).strict();

/** A rail place that shows once it applies to the person (VAN-5066 point 2), always, or never. */
const QUIET = z.enum(['applies', 'show', 'hide']);

/** Whether the runtime knows a time zone by this IANA name. */
export function knownZone(name: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: name });
    return /^[A-Za-z_]+(\/[A-Za-z0-9_+-]+)*$/.test(name);
  } catch {
    return false;
  }
}

/** The longest standing instructions a person keeps, in characters: the person's layer of their stack, the whole of what their laptop's agent was told in their own words (ORC-0080 point 7). */
export const STANDING_MAX = 40000;

/** The longest instruction file the first import keeps whole (VAN-5081 point 4): over STANDING_MAX it is served as it is, and the person trims it under STANDING_MAX before any save. */
export const IMPORT_MAX = 400_000;

/** How many facts a person keeps about themselves, each a label and its value (ORC-0080 point 7). */
export const FACTS_MAX = 40;
export const FactSchema = z.object({ label: z.string().trim().min(1).max(60), value: z.string().trim().min(1).max(300) }).strict();
export type Fact = z.output<typeof FactSchema>;

export const PREFS = {
  /** The Spaces panel beside the rail: open, or folded away. */
  'spaces.open': { schema: z.boolean(), fallback: true },
  /** Spaces the person hid from the Spaces panel, and mirrors they chose to show, by slug; a mirror they were not granted by name and hold nothing in starts hidden (VAN-5017). */
  'spaces.hidden': { schema: z.object({ hide: z.array(z.string().max(63)).max(500), show: z.array(z.string().max(63)).max(500) }).strict(), fallback: { hide: [], show: [] } },
  /** The view each list opens on, by place (prefs/display.ts). */
  'display.view': { schema: PlacedViewsSchema, fallback: {} },
  /** The shared board view a person opened last, by place (VAN-3101). */
  'board.view': { schema: PlacedBoardViewsSchema, fallback: {} },
  /** Each view's grouping, ordering, properties, and density, by place: one name per view. */
  'display.list': { schema: PlacedDisplaysSchema, fallback: {} },
  'display.board': { schema: PlacedDisplaysSchema, fallback: {} },
  'display.ranked': { schema: PlacedDisplaysSchema, fallback: {} },
  'display.timeline': { schema: PlacedDisplaysSchema, fallback: {} },
  'display.path': { schema: PlacedDisplaysSchema, fallback: {} },
  'display.table': { schema: PlacedDisplaysSchema, fallback: {} },
  'display.tree': { schema: PlacedDisplaysSchema, fallback: {} },
  /** The folds of an item's page the person opened (VAN-5084): each stays open on every item, on every device, until they shut it. */
  'item.folds': { schema: z.array(z.string().max(60)).max(40), fallback: [] as readonly string[] },
  /** The spaces of Sprout's conversation lists, by slug: the order the person dragged them to, and those they folded; the rest follow by name. The empty slug is the chats of no space, always last. Theirs alone. */
  'sprout.spaces': { schema: z.object({ order: z.array(z.string().max(63)).max(500), shut: z.array(z.string().max(63)).max(500) }).strict(), fallback: { order: [], shut: [] }, personal: true },
  /** How tall rows are: comfortable, or compact for more on a screen. */
  'look.density': { schema: z.enum(['comfortable', 'compact']), fallback: 'comfortable' },
  /** How wide a page of text grows on a large screen: a comfortable column, a wider one, or the whole page. */
  'look.read': { schema: z.enum(['comfortable', 'wide', 'full']), fallback: 'comfortable' },
  /** What opening the hub shows (VAN-5044): Today, the Inbox, Orchestrate, the Desk for someone who works one, or one program's space by slug (`space:<slug>`). */
  'start.page': { schema: z.string().regex(/^(today|inbox|orchestrate|desk|space:[a-z0-9][a-z0-9-]{0,62})$/), fallback: 'today' },
  /** Today's widgets the person hid, and the size they picked for each (prefs/today.ts, VAN-5058). */
  'today.widgets': { schema: TodayWidgetsSchema, fallback: { hidden: [], sizes: {}, shown: [] } },
  /** What each lane of Your day shows: mail and Teams in and out, real people only, and each other lane's kinds (day/lanes.ts, VAN-5056). Today, its full day, and the day an agent reads all follow it. */
  'day.lanes': { schema: DayLanesSchema, fallback: DAY_LANES },
  /** The lanes of Your day the person keeps folded to one line (VAN-5062 point 12). It hides nothing, so the day an agent reads never follows it. */
  'day.slim': { schema: z.array(z.enum(LANE_NAMES)).max(LANE_NAMES.length), fallback: [] as readonly LaneName[] },
  /** The shared dashboards the person hid from their home, as `<workspace>/<slug>` (VAN-5059 point 11). */
  'dashboards.hidden': { schema: z.array(z.string().regex(/^[a-z0-9][a-z0-9-]*\/[a-z0-9][a-z0-9-]*$/)).max(200), fallback: [] },
  /** The notes under a journal day show beside its story (JNL-5005): off until the person turns them on, then on every day. */
  'journal.notes': { schema: z.enum(['show', 'hide']), fallback: 'hide' },
  /** The columns of the Control room's grid the person hid, each a tool or a space (VAN-5048). */
  'control.columns': { schema: z.array(z.string().max(120)).max(500), fallback: [] as readonly string[] },
  /** How the Inbox shows (VAN-5044 point 2): its list beside the open card, the card alone, or the list alone. A phone opens in Focus whatever this says. */
  'inbox.view': { schema: z.enum(['inbox', 'focus', 'list']), fallback: 'inbox' },
  /** Inbox in the rail: shown, shown only while it holds something (its badge), or hidden. Orchestrate and Goals: shown once they apply to the person (VAN-5066 point 2), always, or never. Library, and Starred in the Spaces panel: shown or hidden. */
  'rail.inbox': { schema: z.enum(['show', 'badged', 'hide']), fallback: 'show' },
  /** What the Inbox's badge counts (VAN-5044 point 3): the real asks alone, or the asks and the upkeep the hub noticed. */
  'badge.counts': { schema: z.enum(['asks', 'all']), fallback: 'asks' },
  'rail.orchestrate': { schema: QUIET, fallback: 'applies' },
  'rail.goals': { schema: QUIET, fallback: 'applies' },
  'rail.library': { schema: z.enum(['show', 'hide']), fallback: 'show' },
  'panel.starred': { schema: z.enum(['show', 'hide']), fallback: 'show' },
  /** The hub's pulse in the top bar (VAN-5067 point 4). */
  'bar.pulse': { schema: z.enum(['show', 'hide']), fallback: 'show' },
  /** How a time reads: relative (3h ago), month and day, year first, or day first. */
  'dates.form': { schema: z.enum(['relative', 'month', 'year', 'day']), fallback: 'relative' },
  /** A 12 or 24 hour clock. */
  'dates.clock': { schema: z.enum(['12', '24']), fallback: '12' },
  /** The zone times read in: the hub's own (its TIME_ZONE), the device's, or an IANA zone such as Europe/Berlin. */
  'time.zone': { schema: z.string().max(64).refine((v) => v === 'hub' || v === 'device' || knownZone(v), 'an IANA time zone, hub, or device'), fallback: 'hub' },
  /** The first day of a week the hub draws: a calendar, a week's span. */
  'week.start': { schema: z.enum(['monday', 'sunday']), fallback: 'monday' },
  /** How a person reads in a row: full name, first name, or face alone. */
  'names.show': { schema: z.enum(['full', 'first', 'face']), fallback: 'full' },
  /** The key beside each act on a wide screen. */
  'keys.hints': { schema: z.boolean(), fallback: true },
  /** What the person wrote for their own Sprout to follow in every conversation (VAN-5031). Theirs alone: an organization sets no default for it. A save holds at most STANDING_MAX; only the first import holds more (VAN-5081). */
  'sprout.instructions': { schema: z.string().max(IMPORT_MAX), fallback: '', personal: true },
  /** Facts about the person, as data, never instructions: their addresses, machines, and accounts (ORC-0080 point 7). Every session of theirs is handed them beside their standing instructions. Theirs alone. */
  'person.facts': { schema: z.array(FactSchema).max(FACTS_MAX), fallback: [], personal: true },
  /** What the person set on their Sprout cards (VAN-5096): each card's answers, which cards/fields.ts turns into the words an agent reads. Changed one card at a time (cards/cards.ts), every change a version. Theirs alone. */
  'sprout.cards': { schema: CardsSchema, fallback: {}, personal: true },
  /** Whether Sprout reads the person's Desk each morning and writes its pick on each card (VAN-5042 point 13), where an admin turned the read on. Theirs alone. */
  'sprout.desk-read': { schema: z.boolean(), fallback: false, personal: true },
  /** The model the person's new conversations start on (ORC-0080 point 6); empty follows what an admin set for them, else the agent template's or the hub's. Theirs alone. */
  'sprout.model': { schema: z.string().trim().max(100), fallback: '', personal: true },
  /** The machine of the person's own their conversations run on first, while the hub reaches it (ORC-0077 point 4); empty, or a machine away, runs them where the hub's settings say. Theirs alone. */
  'sprout.host': { schema: z.string().trim().max(200), fallback: '', personal: true },
  /** The persona the person's conversations follow when they pick none in one (VAN-5046 point 7); empty follows the organization's. Theirs alone. */
  'sprout.persona': { schema: z.union([z.literal(''), z.string().regex(PERSONA_NAME)]), fallback: '', personal: true },
  /** How a new badge shows itself (VAN-5102): a card in the corner, only on the person's own page, or never. */
  'badges.show': { schema: z.enum(['card', 'page', 'never']), fallback: 'card' },
  /** The badges a person keeps to themselves: all of them, or some by id. Theirs alone. */
  'badges.hide': { schema: z.object({ all: z.boolean(), ids: z.array(z.string().max(120)).max(400) }).strict(), fallback: { all: false, ids: [] }, personal: true },
  /** What a person's page says about them, in their own words, and what to ask them (VAN-5102). Theirs alone to write, and everyone's to read. */
  'profile.about': { schema: z.object({ text: z.string().trim().max(ABOUT_MAX), ask: z.array(z.string().trim().min(1).max(40)).max(ASK_MAX) }).strict(), fallback: { text: '', ask: [] }, personal: true },
  /** Which of Sprout's steps the chat draws (sprout/chat-view.ts). */
  'sprout.tools': { schema: z.enum(CHAT_TOOLS), fallback: 'showAll' },
  /** What a finished turn of Sprout's folds (sprout/chat-view.ts). */
  'sprout.fold': { schema: z.enum(CHAT_FOLDS), fallback: 'notes' },
  /** How much of a turn a screen reader hears as Sprout works (sprout/chat-view.ts). */
  'sprout.aloud': { schema: z.enum(CHAT_ALOUD), fallback: 'status' },
} as const satisfies Record<string, { readonly schema: z.ZodType; readonly fallback: unknown; readonly personal?: true }>;

export type PrefName = keyof typeof PREFS;
export type Prefs = { readonly [K in PrefName]: z.output<(typeof PREFS)[K]['schema']> };

export const PREF_NAMES = Object.keys(PREFS) as PrefName[];

/** The preferences every page carries. What a person wrote at length stays out: the page that edits it and the session that follows it read it for themselves. */
export type PagePrefs = Omit<Prefs, 'sprout.instructions' | 'sprout.cards'>;

export function pagePrefs(prefs: Prefs): PagePrefs {
  const { 'sprout.instructions': _standing, 'sprout.cards': _cards, ...rest } = prefs;
  return rest;
}

export const isPrefName = (name: string): name is PrefName => Object.hasOwn(PREFS, name);

/** A preference only its person sets: an organization keeps no default for it. */
export const isPersonal = (name: PrefName): boolean => 'personal' in PREFS[name];

/** Every preference at its default. */
export function defaultPrefs(): Prefs {
  return Object.fromEntries(PREF_NAMES.map((n) => [n, PREFS[n].fallback])) as Prefs;
}

/** A change to some preferences: each named one checked against its own schema, an unknown name refused. */
export const PrefsPatchSchema = z
  .object(Object.fromEntries(PREF_NAMES.map((n) => [n, PREFS[n].schema.optional()])) as { [K in PrefName]: z.ZodOptional<(typeof PREFS)[K]['schema']> })
  .strict();
export type PrefsPatch = z.output<typeof PrefsPatchSchema>;
