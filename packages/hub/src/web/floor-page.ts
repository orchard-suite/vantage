/**
 * Agents (VAN-5017, VAN-5044 point 5), as the app draws it: one sentence
 * of how many agents work now, how many runs stopped, and how many ran
 * today; each run at work with Steer and Stop; every run of the day on
 * one timeline; the runs that stopped before they finished, each with its
 * last act, Restart, and its notes; and the reader's delivered jobs,
 * newest first. Filters read the address: whose agents (the person they
 * act for), and which program or space their items are under. It
 * replaces the Runs pages, whose addresses lead here.
 */
import type { AgentCard } from '../floor/agents.ts';
import { floorGroups, type FloorRun } from '../floor/read.ts';
import { agentName, runHref, shortWhen } from '../floor/words.ts';
import type { TodayRun } from './today-model.ts';
import { dayLine, type DayLine } from './floor-day.ts';

/** A choice the Floor's filters offer: its words and the value it puts in the address. */
export interface FloorChoice {
  readonly label: string;
  readonly value: string;
}

/** One option of a filter row: its words, its address, and whether the page is narrowed by it. */
export interface FilterOption {
  readonly label: string;
  readonly href: string;
  readonly pressed: boolean;
}

export interface FloorInput {
  readonly runs: readonly FloorRun[];
  /** The reader's job runs, newest first. */
  readonly jobs: readonly TodayRun[];
  readonly reader: string;
  /** The filters as the address names them. */
  readonly owner: string;
  readonly scope: string;
  readonly space: string;
  readonly owners: readonly FloorChoice[];
  readonly programs: readonly FloorChoice[];
  /** The space the page is narrowed to, by name. */
  readonly spaceName?: string;
  readonly today: Date;
  readonly now: number;
}

/** A piece of the page's sentence; a count that has a section below links to it. */
export interface HeadPart {
  readonly text: string;
  readonly href?: string;
}

/** The act that starts a stopped run's work again: resume the run a person stopped, or hand its item back to the person's agents. */
export interface Restart {
  readonly method: 'POST' | 'PUT';
  readonly url: string;
  readonly body: Record<string, unknown>;
  readonly title: string;
}

/** A run that stopped before it finished, as the Stopped list draws it. */
export interface StoppedRow {
  readonly id: string;
  readonly agent: string;
  readonly key?: string;
  readonly itemHref?: string;
  readonly title: string;
  readonly heard: string;
  /** Its last act, in a few words. */
  readonly last: string | null;
  readonly restart: Restart | null;
  /** Where its notes are read: the run's page. */
  readonly notes: string;
}

/** A delivered job, with the day for one not from today. */
export interface DeliveredRow extends TodayRun {
  readonly when: string;
}

export interface FloorView {
  readonly head: readonly HeadPart[];
  readonly reader: string;
  readonly owners: readonly FilterOption[];
  /** Empty when the reader's spaces sit under no program. */
  readonly programs: readonly FilterOption[];
  readonly narrowed?: { readonly name: string; readonly every: string };
  /** The runs at work now. */
  readonly working: readonly FloorRun[];
  readonly day: DayLine | null;
  readonly stopped: readonly StoppedRow[];
  /** How many stopped runs the list leaves out. */
  readonly stoppedMore: number;
  readonly delivered: readonly DeliveredRow[];
  /** Some filter narrows the page, so an empty one says "here". */
  readonly filtered: boolean;
}

/** The most stopped runs and delivered jobs the page lists. */
export const STOPPED_SHOWN = 8;
export const DELIVERED_SHOWN = 8;

/** The Floor's address with one filter changed; an empty value drops it. */
export function floorHref(v: Pick<FloorInput, 'owner' | 'scope' | 'space'>, change: Partial<Record<'owner' | 'scope' | 'space', string>>): string {
  const next = { owner: v.owner, scope: v.scope, space: v.space, ...change };
  const q = Object.entries(next).filter(([, x]) => x).map(([k, x]) => `${k}=${encodeURIComponent(x)}`).join('&');
  return `/floor${q ? `?${q}` : ''}`;
}

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
const itemHref = (workspace: string, key: string): string => `/w/${encodeURIComponent(workspace)}/work/${encodeURIComponent(key)}`;

/** The page's sentence: how many agents work now, how many runs stopped before they finished, and how many ran today. */
export function floorHead(runs: readonly FloorRun[], today: Date): HeadPart[] {
  const g = floorGroups(runs, today);
  const agents = new Set(g.working.map((r) => r.agent.id)).size;
  const ran = runs.filter((r) => r.state === 'working' || Date.parse(r.heard) >= today.getTime()).length;
  const parts: HeadPart[] = [{ text: agents ? `${plural(agents, 'agent')} at work.` : 'No agent is at work.' }];
  if (g.stopped.length) {
    parts.push({ text: ' ' }, { text: plural(g.stopped.length, 'run'), href: '#stopped' }, { text: ` stopped before ${g.stopped.length === 1 ? 'it' : 'they'} finished${ran ? ', and ' : '.'}` });
    if (ran) parts.push({ text: `${ran} ran today`, href: '#day' }, { text: '.' });
  } else if (ran) parts.push({ text: ' ' }, { text: `${plural(ran, 'run')} today`, href: '#day' }, { text: '.' });
  return parts;
}

/** How a stopped run starts again: a run a person stopped resumes while it beats; else its item goes back to its person's agents, and the next run takes it up where this one stopped. */
function restartOf(r: FloorRun): Restart | null {
  if (r.stop?.resumable) return { method: 'POST', url: `/api/v1/runs/${encodeURIComponent(r.id)}/resume`, body: {}, title: 'It picks the item up again' };
  if (!r.item) return null;
  return { method: 'PUT', url: '/api/v1/items', body: { item: r.item.key, delegate: true }, title: 'The next agent run takes it up where this one stopped' };
}

const stoppedRow = (r: FloorRun): StoppedRow => ({
  id: r.id,
  agent: agentName(r.agent),
  ...(r.item ? { key: r.item.key, itemHref: itemHref(r.item.workspace, r.item.key) } : {}),
  title: r.item?.title ?? r.name,
  heard: shortWhen(r.heard),
  last: r.last ? r.last.what.slice(0, 200) : null,
  restart: restartOf(r),
  notes: runHref(r.id),
});

export function floorView(v: FloorInput): FloorView {
  const g = floorGroups(v.runs, v.today);
  const stopped = [...g.stopped].sort((a, b) => b.heard.localeCompare(a.heard));
  return {
    head: floorHead(v.runs, v.today),
    reader: v.reader,
    owners: [{ label: 'Anyone', href: floorHref(v, { owner: '' }), pressed: !v.owner }, ...v.owners.map((o) => ({ label: o.label, href: floorHref(v, { owner: o.value }), pressed: v.owner === o.value }))],
    programs: v.programs.length ? [{ label: 'All', href: floorHref(v, { scope: '', space: '' }), pressed: !v.scope && !v.space }, ...v.programs.map((o) => ({ label: o.label, href: floorHref(v, { scope: o.value, space: '' }), pressed: v.scope === o.value }))] : [],
    ...(v.space ? { narrowed: { name: v.spaceName ?? v.space, every: floorHref(v, { space: '' }) } } : {}),
    working: g.working,
    day: dayLine(v.runs, v.today, v.now),
    stopped: stopped.slice(0, STOPPED_SHOWN).map(stoppedRow),
    stoppedMore: Math.max(0, stopped.length - STOPPED_SHOWN),
    delivered: [...v.jobs]
      .sort((a, b) => b.at.localeCompare(a.at))
      .slice(0, DELIVERED_SHOWN)
      // The time alone for today; the day with it for any other.
      .map((j) => ({ ...j, when: shortWhen(j.at) })),
    filtered: !!(v.owner || v.scope || v.space),
  };
}

/** The owners the Floor offers: you first, then each person whose agents ran, by name. */
export function ownerChoices(cards: readonly Pick<AgentCard, 'person'>[], runs: readonly FloorRun[], reader: string): FloorChoice[] {
  const seen = new Map<string, string>();
  for (const x of [...cards.map((c) => c.person), ...runs.flatMap((r) => (r.person.id ? [{ id: r.person.id, name: r.person.name }] : []))]) if (!seen.has(x.id)) seen.set(x.id, x.name);
  const out: FloorChoice[] = [{ label: 'You', value: 'me' }];
  for (const [id, name] of [...seen].sort((a, b) => a[1].localeCompare(b[1]))) if (id !== reader) out.push({ label: name.split(/[\s@]/)[0] || name, value: id });
  return out.slice(0, 6);
}
