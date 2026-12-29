/**
 * One job as a row (VAN-3112): what it is, its meter, and its acts. Your
 * jobs, each space's Jobs page, and the admin's Jobs build on the same
 * rows, so a job reads the same wherever it shows. The app draws them.
 */
import { EVERY, type Values } from '../jobs/fit.ts';
import type { InstallView, MeteredInstall } from '../jobs/view.ts';
import type { JobTrigger } from '../jobs/install.ts';
import type { LastRun } from '../jobs/last-run.ts';
import { whenText } from '../day.ts';
import { plural } from './library.ts';
import { money } from './spend-words.ts';
import { itemUrl } from './work-views.ts';
import { triageLines } from '../jobs/triage-meter.ts';

export const usd = (amount: number): string => money({ currency: 'USD', amount });

/** What fires a job, in words. */
export function triggerWords(t: JobTrigger, you = true, every = false): string {
  if (t.on === 'live') return 'gives Sprout its tools for each person who belongs to its space';
  if (t.on === 'review') return 'grades a sample of the work the jobs Vantage ships do here, against each job\'s rubric';
  if (t.on === 'stale') return 'runs once for each change that puts approved work here out of date';
  if (t.on === 'plan') return 'runs when a draft plan here gains work, and when a running plan stops moving';
  if (t.on === 'released') return 'runs when work here ships and nobody closed it';
  if (t.on === 'intake') return 'runs when a request for this space comes in from another hub';
  if (t.on === 'showcase') return 'makes one showcase page for each finished item here that is owed one';
  if (t.on === 'triage') return t.itself ? 'triages each new request here by itself' : 'triages each request a person here sends it';
  if (t.on === 'turns') return you ? 'runs a few minutes after a conversation of yours goes quiet' : 'runs a few minutes after a conversation of its person goes quiet';
  if (t.on === 'journal') return you ? 'runs once a day after you write in your journal' : 'runs once a day after its person writes in their journal';
  if (t.on === 'schedule') return `runs on the schedule ${t.cron} when something changed`;
  if (t.on === 'nightly') return `runs each night at ${t.at}, in ${you ? 'your' : "its person's"} own time zone${t.each ? '' : `, when ${you ? 'your' : 'their'} journal changed that day`}`;
  if (t.on === 'times') return `runs ${every ? 'as often as' : 'at the times'} ${you ? 'you pick' : 'its person picks'}${t.each ? '' : ' when something changed'}`;
  return `runs when items are ${t.events.join(', ')}${t.kinds?.length ? ` (${t.kinds.join(', ')})` : ''}`;
}

/** Whether an install's template offers how often it runs, in place of clock times. */
const often = (i: Pick<MeteredInstall, 'options'>): boolean => i.options.some((o) => o.name === EVERY);

const actsWords = (a: MeteredInstall['acts']): string => (a === 'do' ? 'makes changes where the policy allows' : 'suggests changes for a person to accept');

/** How a triage agent weighs an outside request, and what its space holds apart from its rule, in words. */
function standLine(i: MeteredInstall): string {
  const outside = i.trigger.on === 'triage' ? (i.outside === 'strict' ? 'It checks requests from outside the team strictly.' : 'It checks requests from outside the team by the usual questions alone.') : '';
  const differs = i.differs.length ? `This space set its own ${i.differs.join(', ')}, apart from the rule that installed it.` : '';
  return [outside, differs].filter(Boolean).join(' ');
}

/** A job's meter: what it spent against its budget or this month, as a bar, then what its runs did. */
export interface JobMeter {
  /** `This month`, or `Last 30d` for a budget's window. */
  readonly label: string;
  readonly spent: string;
  readonly pct: number;
  readonly over: boolean;
  readonly lines: readonly string[];
}

export function meterOf(i: MeteredInstall, catalog: boolean, scale: number): JobMeter {
  const m = i.meter;
  const spent = i.budget ? (i.spent ?? 0) : (m?.month ?? 0);
  const of = i.budget?.amount ?? scale;
  const lines = [
    catalog ? `${plural(m?.runs ?? 0, 'run')}${m?.failed ? `, ${m.failed} failed` : ''}${m?.unpriced ? `, ${m.unpriced} not priced` : ''}` : 'No catalog to meter it',
    i.counts.held ? `${plural(i.counts.held, 'fire')} held back: ${i.counts.holds[0]?.why ?? ''}` : '',
    i.counts.refused ? `${plural(i.counts.refused, 'fire')} the runtime refused${i.counts.refusals[0] ? `: ${i.counts.refusals[0].why}` : ''}` : '',
    i.counts.changes ? `${plural(i.counts.changes, 'change')} here, ${i.counts.undone} undone, ${i.counts.reworked} changed again by a person; ${i.counts.accepted} accepted, ${i.counts.declined} declined` : '',
    i.counts.grade !== null ? `Graded ${Math.round(i.counts.grade * 100)} of 100 over ${plural(i.counts.graded, 'reviewed run')}` : '',
    ...(i.triage ? triageLines(i.triage) : []),
    i.counts.verdicts ? `${plural(i.counts.verdicts, 'verdict')} that out of date work still holds, ${i.counts.overturned} overturned by a person` : '',
    ...i.counts.people.map((r) => `Last run for ${r.address}, ${whenText(r.at)}: ${r.moved} moved, ${r.made} made; ${r.undone} undone, ${r.dismissed} dismissed`),
  ].filter(Boolean);
  return {
    label: i.budget ? `Last ${i.budget.per}` : 'This month',
    spent: `${usd(spent)}${i.budget !== null ? ` of ${usd(i.budget.amount)} per ${i.budget.per}` : ''}`,
    pct: Math.round((of > 0 ? Math.min(100, (spent / of) * 100) : 0) * 10) / 10,
    over: i.budget !== null && spent >= i.budget.amount,
    lines,
  };
}

/** The last time a job fired, how it went, and the items it made. */
export interface JobLastRun {
  readonly at: string;
  readonly when: string;
  /** Its page, when the run reached the hub. */
  readonly href?: string;
  readonly how: string;
  readonly made: readonly { readonly key: string; readonly href: string }[];
  readonly more: number;
}

function lastRunOf(l: LastRun | undefined): JobLastRun | null {
  if (!l) return null;
  const how = l.refused ? `the runtime refused it: ${l.refused}` : l.held ? `held back: ${l.held}` : l.state;
  return { at: l.at, when: whenText(l.at), ...(l.page ? { href: `/runs/${encodeURIComponent(l.run)}` } : {}), how, made: l.made.map((m) => ({ key: m.key, href: itemUrl(m.workspace, m.key) })), more: l.more };
}

/** A setting its template offers, with the choices picked: a pill per choice, any mix, at least one (VAN-3112). */
export interface JobPills {
  readonly name: string;
  readonly choices: readonly { readonly name: string; readonly at?: string; readonly on: boolean }[];
}

const pillsOf = (i: MeteredInstall, values: Values): JobPills[] => i.options.map((o) => ({ name: o.name, choices: o.choices.map((c) => ({ name: c.name, ...(c.at ? { at: c.at } : {}), on: (values[o.name] ?? []).includes(c.name) })) }));

/** How a job acts, as its space's owner or an admin changes it. */
export interface JobSettings {
  readonly acts: MeteredInstall['acts'];
  readonly model: string | null;
  readonly models: readonly string[];
  readonly budget: number | null;
  readonly per: string;
  readonly guidance: string;
  /** How a triage agent weighs a request from outside its space's team; none for any other job. */
  readonly outside?: MeteredInstall['outside'];
  /** Who else a change reaches: a personal job that serves more than one person keeps one budget for all of them. */
  readonly shared?: string;
}

const settingsOf = (i: MeteredInstall, models: readonly string[]): JobSettings => ({
  acts: i.acts,
  model: i.model,
  models,
  budget: i.budget?.amount ?? null,
  per: i.budget?.per ?? '30d',
  guidance: i.guidance,
  ...(i.trigger.on === 'triage' ? { outside: i.outside } : {}),
  ...(i.mode === 'personal' && i.people.length > 1 ? { shared: `These settings and the budget are shared by all ${i.people.length} people it serves.` } : {}),
});

export interface JobRow {
  readonly id: string;
  readonly template: string;
  /** The person, by address, a Platform admin's switch, picks, and Run now act for; none when they act for the reader or the workspace. */
  readonly person?: string;
  /** What it does, and whether it is on. */
  readonly lines: readonly string[];
  readonly last: JobLastRun | null;
  readonly pills: readonly JobPills[];
  readonly settings?: JobSettings;
  readonly meter: JobMeter;
  /** The switch the reader holds, with its words; none when they only read it. */
  readonly toggle?: { readonly on: boolean; readonly label: string };
  /** Run now, for a job that is on and not stopped. */
  readonly runs: boolean;
  /** On or Off, for a reader who holds no switch. */
  readonly state?: string;
  /** Remove, for an admin: where it sends and what it asks first. */
  readonly remove?: { readonly url: string; readonly confirm: string };
}

/** A personal job for one person it serves: as that person sees it, or as a Platform admin who acts for them sees it, with their switch, their picks, and what they spent. With `models`, the admin also holds how it acts and its budget. */
export function personalRow(i: MeteredInstall, person: string, reader: string, catalog: boolean, scale: number, last?: LastRun, models?: readonly string[]): JobRow {
  const theirs = i.people.find((x) => x.address === person)!;
  const you = person === reader;
  const whom = you ? 'you' : person;
  const by = theirs.by && theirs.by !== person ? ` for ${you ? 'you' : 'them'} by ${theirs.by === reader ? 'you' : theirs.by}` : '';
  const who = `${theirs.on ? (by ? 'Turned on' : 'On') : by ? 'Turned off' : 'Off'}${by}`;
  const own = i.meter?.people.get(person);
  return {
    id: i.id,
    template: i.template,
    ...(you ? {} : { person }),
    lines: [`Works for ${whom} in ${i.workspace}; ${triggerWords(i.trigger, you, often(i))}, and ${actsWords(i.acts)}.`, `${who}${i.stopped ? '; the space stopped its jobs' : ''}${theirs.waits ? `; it starts after ${you ? 'your' : 'their'} next visit to the hub` : ''}.`, i.after ? `At a time ${you ? 'you' : 'they'} also picked for ${i.after}, it starts after that run ends.` : ''].filter(Boolean),
    last: lastRunOf(last),
    pills: pillsOf(i, theirs.values),
    ...(models ? { settings: settingsOf(i, models) } : {}),
    meter: meterOf({ ...i, meter: i.meter ? { ...i.meter, month: own?.spent ?? 0, runs: own?.runs ?? 0 } : null }, catalog, scale),
    toggle: { on: theirs.on, label: `${i.template} for ${whom}` },
    runs: theirs.on && !i.stopped,
  };
}

/** A workspace job: its owner (or an admin) holds the switch, Run now, and how it acts; anyone else reads it. */
export function workspaceRow(i: MeteredInstall, opts: { readonly holds: boolean; readonly models: readonly string[]; readonly catalog: boolean; readonly scale: number; readonly last?: LastRun | undefined }): JobRow {
  const who = i.on ? `On since ${(i.at ?? '').slice(0, 10)}, by ${i.by ?? ''}` : 'Off';
  return {
    id: i.id,
    template: i.template,
    lines: [`Works on ${i.workspace}; ${triggerWords(i.trigger, true, often(i))}, and ${actsWords(i.acts)}.`, `${who}${i.stopped ? '; stopped with every job here' : ''}.`, standLine(i)].filter(Boolean),
    last: lastRunOf(opts.last),
    pills: opts.holds ? pillsOf(i, i.values) : [],
    ...(opts.holds ? { settings: settingsOf(i, opts.models) } : {}),
    meter: meterOf(i, opts.catalog, opts.scale),
    ...(opts.holds ? { toggle: { on: i.on, label: `${i.template} in ${i.workspace}` } } : { state: i.on ? 'On' : 'Off' }),
    runs: opts.holds && i.on && !i.stopped,
  };
}

/** A live template installed in a space (ORC-0067): tools for Sprout, and no job, so it has no run, meter, or settings. */
export type ToolRow = Pick<JobRow, 'id' | 'template' | 'lines' | 'toggle' | 'state'> & { readonly workspace: string };

/** A live install: the space's owner (or an admin) holds its switch; anyone else reads it. */
export function toolRow(i: InstallView, holds: boolean): ToolRow {
  const who = i.on ? `On since ${(i.at ?? '').slice(0, 10)}, by ${i.by ?? ''}` : 'Off';
  return {
    id: i.id,
    template: i.template,
    workspace: i.workspace,
    lines: [`Gives Sprout its tools in ${i.workspace}, for each person who belongs there.`, `${who}${i.stopped ? '; stopped with every job here' : ''}.`],
    ...(holds ? { toggle: { on: i.on, label: `${i.template} in ${i.workspace}` } } : { state: i.on ? 'On' : 'Off' }),
  };
}

/** The stop on every job in a space its owner holds. */
export interface JobStop {
  readonly slug: string;
  /** The space's name, or its slug where the page lists several. */
  readonly name: string;
  readonly stopped: boolean;
}
