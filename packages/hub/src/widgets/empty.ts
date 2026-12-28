/**
 * What an empty spot says (VAN-5066 point 1): for every widget kind and
 * every home page, what would be there, how it fills, one act, and what it
 * says when its read fails. Each is a full record over its keys, so a new
 * kind or home cannot build without its words. An estate's Platform admins
 * change any of them on Hub settings (`settings.ts`); these are the words
 * a hub ships with. Pure: the hub's reads and the app's draws both import it.
 */
import { WIDGET_KINDS, type WidgetKind } from './kinds.ts';

/** The places that hold one thing whole (VAN-5059 point 1) and can be empty, `mine` the Work tab of a person's own Orchestrate; Today is made of widgets, and Sprout's list says it itself. A home whose place shares a widget kind's name is keyed apart from it, so each keeps its own words. */
export const HOMES = ['inbox', 'mine', 'goals-page', 'orchestrate', 'agents-page', 'library', 'files'] as const;
export type Home = (typeof HOMES)[number];
/** A home that took a widget kind's key would overwrite that kind's words; this fails the build first. */
const apart: Extract<Home, WidgetKind> extends never ? true : false = true;
void apart;

/** A spot's one act: a question handed to Sprout for the person to send, or a page. */
export type EmptyAct = { readonly label: string; readonly ask: string } | { readonly label: string; readonly href: string };

export interface EmptyWords {
  /** What would be here, in one line. */
  readonly what: string;
  /** How it fills, in one line. */
  readonly start: string;
  readonly act?: EmptyAct;
  /** What it says when its read fails: what is missing, and that it tries again. */
  readonly failed: string;
}

export type EmptySpot = WidgetKind | Home;
/** The spots whose question is about the reader's day or many things at once, so it goes to their chief of staff (VAN-5021 point 7). */
export const CHIEF_SPOTS: ReadonlySet<EmptySpot> = new Set(['sprout', 'inbox', 'programs', 'orchestrate']);
export const EMPTY_SPOTS: readonly EmptySpot[] = [...WIDGET_KINDS, ...HOMES];

const ask = (label: string, question: string): EmptyAct => ({ label, ask: question });
const again = (what: string): string => `${what} could not be read just now. Vantage tries again in a minute.`;

export const WIDGET_EMPTY: Readonly<Record<WidgetKind, EmptyWords>> = {
  day: { what: 'Your meetings, mail, and calls today, on one line.', start: 'Fills in once Vantage can read your Microsoft 365.', failed: again('Your day') },
  asks: { what: 'Anything that waits on your answer or your yes.', start: 'When someone needs you, it shows here first.', failed: again('What waits on you') },
  sprout: { what: 'Your chief of staff: what it is doing, its news, and a button to start, catch up on, or wrap up your day.', start: 'Ask it anything about your day.', act: ask('Ask my chief of staff', 'What should I look at today?'), failed: again('Your chief of staff') },
  journal: { what: 'Your journal: what happened today, what was learned, and what was decided.', start: 'Your agents write it as you work with them, or write it yourself.', failed: again('Your journal') },
  agents: { what: 'The agents that work for you, and what each did since yesterday.', start: 'Shows once an agent works for you.', act: ask('What could an agent do?', 'What could an agent do for me here?'), failed: again('Your agents') },
  runs: { what: "Each run of your agents today, one bar from its start to its end, colored by how it stands.", start: 'Shows once an agent works for you.', act: ask('What could an agent do?', 'What could an agent do for me here?'), failed: again('Runs today') },
  delivered: { what: 'What your jobs made for you today, such as a briefing, each one tap away.', start: 'Shows once a job you turned on makes something.', failed: again('What your jobs made') },
  goals: { what: 'Goals for the year, each against where it should be by now.', start: 'Shows once you, or someone in your part of the company, sets a goal.', act: ask('Set a goal with Sprout', 'Help me set my first goal for this year.'), failed: again('Goals') },
  upkeep: { what: 'Small clean-up jobs on the work you look after, done in batches.', start: 'Shows once you look after work in Vantage.', failed: again('Clean-up jobs') },
  shipped: { what: 'Work finished today, with proof that it is done.', start: 'Shows once you or your team finish work in Vantage.', failed: again('What finished today') },
  programs: { what: 'The bigger efforts you lead, and how each one is going.', start: 'Shows once you lead a program.', act: ask('Which programs run here?', 'Which programs run here, and who leads each one?'), failed: again('Your programs') },
  item: { what: 'One piece of work you pinned, and whose move it is.', start: 'Pin an item from its own page.', failed: again('This item') },
  program: { what: 'One program you pinned, and how it is going.', start: 'Pin a program from its own page.', failed: again('This program') },
  orrery: { what: 'A saved query from Orrery, as Orrery shows it to you.', start: 'Pick one of your saved queries.', failed: again('This query') },
  analytics: { what: "One of this week's numbers from Analytics.", start: 'Pin a number from Analytics.', failed: again('This number') },
  report: { what: "An Orrery report's editions, as Orrery lets you read them.", start: 'Pick a report Orrery lets you read.', failed: again('This report') },
  action: { what: 'One self-service action you can run from here.', start: 'Pick an action Orrery lets you run.', failed: again('This action') },
  actions: { what: 'Every self-service action you may run.', start: 'Shows once Orrery offers you an action.', failed: again('Your actions') },
  'space-health': { what: 'How this space is going, in a word and a few lines.', start: 'Its owner writes it, or the hub drafts it from the work.', failed: again('How it is going') },
  'space-moves': { what: 'What to do first here, then what to unstick, decide, and tidy, each with the act that does it.', start: 'Shows once this space holds work, records, or goals.', failed: again('Next moves') },
  'space-pulse': { what: 'Its last two weeks in numbers: shipped, how long work takes, what is building, filed, and decided.', start: 'Shows once work here moves.', failed: again('Two weeks') },
  'space-start': { what: 'The ways to start something new here.', start: 'Shows once this space holds work, records, or a roadmap.', failed: again('Start something new') },
  'space-under': { what: 'The departments and programs under this one, the worst first, each in a word.', start: 'Shows once a scope sits under the one this space serves.', failed: again('Under it') },
  'space-work': { what: 'The work in this space, by where it stands.', start: 'Shows once someone adds work here.', failed: again('Its work') },
  'space-goals': { what: "This space's goals for the year, each against its pace.", start: 'Shows once someone sets a goal here.', failed: again('Its goals') },
  'space-decided': { what: 'Decisions this space accepted this week.', start: 'Shows once a decision is written down here.', failed: again('Its decisions') },
  'space-incoming': { what: 'Work filed in this space this week, and who filed it.', start: 'Shows once someone files work here.', failed: again('Incoming') },
  'space-lead': { what: 'How many days work here takes from filed to shipped.', start: 'Shows once work here ships.', failed: again('How long work takes') },
  'space-next': { what: 'What waits to be picked up next, in order.', start: 'Shows once work here is ready to start.', failed: again('What is next') },
  'space-agents': { what: 'Agents that worked on this space since last night.', start: 'Shows once an agent works here.', failed: again('Its agents') },
  'space-orders': { what: 'Work started here, and whose move it is.', start: 'Shows once someone starts work here.', failed: again('Its started work') },
  'space-docs': { what: "This space's newest documents.", start: 'Shows once someone writes one here.', act: ask('Write one with Sprout', 'Help me write a one-page summary for this space.'), failed: again('Its documents') },
  panel: { what: 'Any list, query, trend, or count, as a table, a grid, or a chart.', start: 'Nothing matches it yet.', failed: again('This panel') },
  section: { what: 'A heading that groups the widgets under it.', start: 'Give it a title.', failed: again('This section') },
};

export const HOME_EMPTY: Readonly<Record<Home, EmptyWords>> = {
  inbox: { what: 'Anything that waits on your answer or your yes: approvals, questions, and decisions.', start: 'When someone needs you, it lands here, and the Inbox shows how many.', act: ask('Ask my chief of staff what is next', 'What should I look at today?'), failed: again('Approvals from other systems') },
  mine: { what: 'The work you hold, from what is due now to what comes later.', start: 'Shows once someone hands you a task, or you write one.', act: ask('Write a task with Sprout', 'Help me write down my first task.'), failed: again('Your work') },
  'goals-page': { what: "Goals for the year, from the company's down to each team's, and how each is going.", start: 'Shows once you, or someone in your part of the company, sets a goal.', act: ask('Set a goal with Sprout', 'Help me set my first goal for this year.'), failed: again('Goals') },
  orchestrate: { what: 'The bigger efforts under way, who works on each, and what is stuck.', start: 'Shows once you hold work, lead a program, or hand work to an agent.', act: ask('Which programs run here?', 'Which programs run here, and who leads each one?'), failed: again('The work under way') },
  'agents-page': { what: 'No agents yet', start: 'Connect Claude, Codex, or another agent. It can then read and write here as you.', act: { label: 'Connect an agent', href: '/settings/tokens#connect' }, failed: again('Your agents') },
  library: { what: 'Documents, slides, diagrams, and decisions your company keeps.', start: 'Make one with New document, or ask Sprout to write one.', act: ask('Write one with Sprout', 'Help me write a one-page summary.'), failed: again('The library') },
  files: { what: 'Files you work on here will show up here.', start: 'Find one above, or ask Sprout to change one. Each change Sprout makes is listed here, with Undo. Only you see this list.', act: ask('Ask Sprout about a file', 'Help me find one of my files, and tell me what is in it.'), failed: again('Your files') },
};

/** The words an estate changed, by spot, each a part of its words. */
export type EmptyChanges = Readonly<Partial<Record<EmptySpot, Partial<EmptyWords>>>>;

/** Every spot's words: the hub's own, with what the estate changed laid over them. */
export function emptyWords(changes: EmptyChanges): Readonly<Record<EmptySpot, EmptyWords>> {
  const base: Record<string, EmptyWords> = { ...WIDGET_EMPTY, ...HOME_EMPTY };
  return Object.fromEntries(EMPTY_SPOTS.map((k) => [k, { ...base[k]!, ...changes[k] }])) as Record<EmptySpot, EmptyWords>;
}
