/**
 * The Agents page (VAN-5059 point 7): what can act as the reader, sorted by
 * what each one is. Their computers, with the work each does now; their
 * apps, with what each can touch; the reader's helpers, with what each
 * does; and the helpers that work for a space on keys they made. Agents that look unused stand apart, with why, to remove together
 * or keep. Other people's agents, which the reader sees through shared
 * work, come last and only when asked for.
 */
import { unnamed } from '../auth/agents.ts';
import { calendarDay, dayOf, minuteText } from '../day.ts';
import type { AgentFacts } from '../floor/agent-list.ts';
import type { AgentCard } from '../floor/agents.ts';
import { money } from '../floor/words.ts';
import { statusOf, type AgentStatus } from './agents-page.ts';
import type { FilterOption } from './floor-page.ts';
import { plural } from './library.ts';
import { userWho, type Who } from '../auth/address.ts';

/** The owner filter's value for every agent the reader may see. */
export const EVERYONE = 'all';
/** The keys a row names before the agent's own page says the rest. */
const HOLDS = 4;

interface Row {
  readonly id: string;
  readonly title: string;
  readonly status: AgentStatus;
  /** When it was last heard from, or what it does now. */
  readonly when: string;
}

/** A row the reader may disconnect, with what that does. */
interface Endable extends Row {
  readonly end: string;
}

export interface WorkLine {
  readonly text: string;
  readonly holds: readonly string[];
}

export interface ComputerRow extends Endable {
  readonly line: string;
  readonly work: WorkLine;
  readonly month: string | null;
}

export interface AppRow extends Endable {
  readonly reach: string;
  /** What the app is, in a few words. */
  readonly about: string | null;
  /** The app's id, for one nobody named. */
  readonly appId: string | null;
  /** What it does now, when it works or stopped with work open. */
  readonly work: WorkLine | null;
}

/** An app, or several keys of one app under its name. */
export interface AppGroup {
  readonly title: string;
  readonly rows: readonly AppRow[];
}

export interface HelperRow extends Row {
  readonly does: string;
}

export interface OtherRow extends Row {
  readonly line: string;
  readonly person: Who;
}

export interface AgentsView {
  readonly sentence: string;
  readonly owners: readonly FilterOption[];
  readonly statuses: readonly FilterOption[];
  readonly unused: readonly { readonly id: string; readonly title: string; readonly why: string }[];
  readonly computers: readonly ComputerRow[];
  readonly apps: readonly AppGroup[];
  /** How many ways in the apps hold, in words. */
  readonly appCount: string;
  readonly appLead: string;
  /** Sprout, a builder, and the jobs the reader has on. */
  readonly helpers: readonly HelperRow[];
  /** The jobs that work for a space, on keys the reader made. */
  readonly spaceHelpers: readonly HelperRow[];
  readonly others: readonly OtherRow[];
  readonly otherLead: string;
  /** Why the list is empty, when filters leave nothing. */
  readonly empty: string | null;
  /** The reader has no agent yet: the page says what it holds and how it fills (VAN-5066). */
  readonly none: boolean;
}

export interface AgentsInput {
  readonly cards: readonly AgentCard[];
  /** The facts of the reader's own, by id. */
  readonly facts: ReadonlyMap<string, AgentFacts>;
  readonly reader: string;
  readonly admin: boolean;
  /** Empty for the reader, EVERYONE, or a person's id. */
  readonly owner: string;
  readonly status: '' | AgentStatus;
  readonly owners: readonly { readonly label: string; readonly value: string }[];
}

export function agentsHref(v: Pick<AgentsInput, 'owner' | 'status'>, change: Partial<Record<'owner' | 'status', string>>): string {
  const q = Object.entries({ owner: v.owner, status: v.status, ...change }).filter(([, x]) => x).map(([k, x]) => `${k}=${encodeURIComponent(x)}`).join('&');
  return `/settings/agents${q ? `?${q}` : ''}`;
}

/** `Used 10:27 AM`, `Used yesterday, 9:30 PM`, `Used Dec 20`. */
export function heardText(verb: string, at: string, today: string = dayOf()): string {
  const day = dayOf(at);
  if (day === today) return `${verb} ${minuteText(at)}`;
  const yesterday = new Date(Date.parse(`${today}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  return day === yesterday ? `${verb} yesterday, ${minuteText(at)}` : `${verb} ${calendarDay(day, today)}`;
}

/** A month's spend at a glance: whole units once the cents say nothing. */
const roundMoney = (amount: number, currency: string): string => (amount < 100 ? money(amount, currency) : currency.toUpperCase() === 'USD' ? `$${Math.round(amount).toLocaleString('en-US')}` : `${Math.round(amount).toLocaleString('en-US')} ${currency.toUpperCase()}`);

/** What disconnecting an agent does, said before the press that does it. */
export function endText(f: Pick<AgentFacts, 'kind' | 'title' | 'signIn'>, a: Pick<AgentCard, 'working'>): string {
  if (f.signIn) return `${f.title} leaves your agents and its history stays. It signs in with your company account, so it comes back the next time it runs.`;
  if (f.kind === 'computer') return `Every agent on ${f.title} stops reaching Vantage at once${a.working ? `, with ${plural(a.working, 'session')} at work now` : ''}. Its history stays. To come back, sign in there again.`;
  return `${f.title} stops reaching Vantage at once. Its history stays. To come back it needs a new ${f.kind === 'helper' ? 'key, and its job stops until then' : 'key'}.`;
}

function workOf(a: AgentCard): WorkLine {
  const holds = [...a.holds, ...a.handed.map((h) => h.key)].slice(0, HOLDS);
  return { text: a.working ? `Working, ${plural(a.working, 'session')}` : a.stopped ? 'Stopped before it finished' : 'Idle', holds };
}

const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** One key of an app that has several, by what sets it apart: the machine it runs on, or its key's name without the app's. */
function keyTitle(a: AgentCard, f: AgentFacts): string {
  if (a.host) return capital(a.host);
  const name = f.key ?? f.title;
  return capital(name.toLowerCase().startsWith(`${f.title.toLowerCase()} `) ? name.slice(f.title.length + 1) : name);
}

export function agentsView(v: AgentsInput): AgentsView {
  const mine = v.cards.filter((c) => c.person.id === v.reader);
  const working = mine.filter((c) => c.working).length;
  const shows = (c: AgentCard): boolean => !v.status || statusOf(c) === v.status;
  const listed = v.owner === '' || v.owner === EVERYONE ? mine.flatMap((c) => { const f = v.facts.get(c.id); return f ? [{ c, f }] : []; }) : [];
  const unused = listed.filter((x) => x.f.unused);
  const rows = listed.filter((x) => !x.f.unused && shows(x.c));
  // An agent of the company sign-in is made by its first call, so one with no call on record was used all the same.
  const used = ({ c, f }: { c: AgentCard; f: AgentFacts }): string => (c.lastCalled ? heardText('Used', c.lastCalled) : f.signIn ? `No call on record since ${calendarDay(dayOf(c.since))}` : 'Not used yet');
  // A helper's key may be called with no work done: a runtime tries every key it holds.
  const ran = ({ f }: { f: AgentFacts }): string => (f.ran ? heardText('Ran', f.ran) : 'No work on record');
  const byLast = (a: { c: AgentCard }, b: { c: AgentCard }): number => (b.c.lastCalled ?? '').localeCompare(a.c.lastCalled ?? '');

  const apps = new Map<string, { c: AgentCard; f: AgentFacts }[]>();
  // An app nobody named stands alone: two of them share the words, not the app.
  for (const x of rows.filter((r) => r.f.kind === 'app').sort(byLast)) {
    const at = x.f.appId ?? x.f.title;
    apps.set(at, [...(apps.get(at) ?? []), x]);
  }
  const groups = [...apps.values()].sort((a, b) => Number(a.length > 1) - Number(b.length > 1));
  const appRows = groups.flat();
  const keysOnly = appRows.every((x) => x.f.key !== null);
  const others = v.owner === '' ? [] : v.cards.filter((c) => c.person.id !== v.reader && (v.owner === EVERYONE || c.person.id === v.owner) && shows(c));
  const forSpaces = mine.filter((c) => v.facts.get(c.id)?.spaces != null).length;
  const forYou = mine.length - forSpaces;
  const spaceText = (n: number): string => (n ? `in ${plural(n, 'space')}` : 'in no space');
  const helpers = rows.filter((x) => x.f.kind === 'helper').sort((a, b) => (b.f.ran ?? '').localeCompare(a.f.ran ?? '') || a.f.title.localeCompare(b.f.title));
  const helperRow = (x: { c: AgentCard; f: AgentFacts }): HelperRow => ({ id: x.c.id, title: x.f.title, status: statusOf(x.c), does: x.f.spaces === null ? (x.f.does ?? '') : `${x.f.does ?? ''}, ${spaceText(x.f.spaces)}`, when: x.c.working ? 'Working now' : ran(x) });
  const acts = [forYou ? `${plural(forYou, 'agent')} ${forYou === 1 ? 'acts' : 'act'} for you` : '', forSpaces ? `${forYou ? forSpaces : plural(forSpaces, 'agent')} ${forSpaces === 1 ? 'works' : 'work'} for spaces on your keys` : ''].filter(Boolean).join(', and ');
  const none = !mine.length && (v.owner === '' || v.owner === EVERYONE) && !others.length;

  return {
    sentence: mine.length ? `${acts}. ${working ? `${working} ${working === 1 ? 'is' : 'are'} working now.` : 'None is working now.'}` : 'No agent acts for you yet.',
    owners: v.owners.map((o) => ({ label: o.label, href: agentsHref(v, { owner: o.value }), pressed: v.owner === o.value })),
    statuses: (['', 'working', 'stopped', 'idle'] as const).map((s) => ({ label: s ? capital(s) : 'All', href: agentsHref(v, { status: s }), pressed: v.status === s })),
    unused: unused.map(({ c, f }) => ({ id: c.id, title: f.title, why: f.unused! })),
    computers: rows.filter((x) => x.f.kind === 'computer').sort(byLast).map(({ c, f }) => ({
      id: c.id,
      title: f.title,
      status: statusOf(c),
      line: `${f.program ?? (f.title === c.name ? 'Connected' : c.client === 'vantage' ? 'Vantage plugin' : c.name)}, since ${calendarDay(dayOf(c.since))}`,
      work: workOf(c),
      month: c.month ? roundMoney(c.month.amount, c.month.currency) : null,
      when: c.working ? 'Now' : used({ c, f }),
      end: endText(f, c),
    })),
    apps: groups.map((g) => ({
      title: g[0]!.f.title,
      rows: g.map(({ c, f }) => ({ id: c.id, title: g.length > 1 ? keyTitle(c, f) : f.title, status: statusOf(c), reach: f.reach, about: g.length > 1 ? null : f.about, appId: f.appId, work: c.working || c.holds.length ? workOf(c) : null, when: c.working ? 'Now' : used({ c, f }), end: endText(f, c) })),
    })),
    appCount: keysOnly ? plural(appRows.length, 'key') : String(appRows.length),
    appLead: `Each holds a key ${keysOnly ? 'you or an admin made for it' : 'made for it, or signed in as you'}. Disconnect one and that app stops reaching Vantage.`,
    helpers: helpers.filter((x) => x.f.spaces === null).map(helperRow),
    spaceHelpers: helpers.filter((x) => x.f.spaces !== null).map(helperRow),
    others: others.map((c) => ({ id: c.id, title: c.host ?? (c.name === unnamed(c.client) ? 'App with no name' : c.name), status: statusOf(c), line: c.host ? 'Computer' : 'App', person: userWho(c.person.id, c.person.name), when: c.working ? `Working, ${plural(c.working, 'session')}` : c.lastCalled ? heardText(c.host ? 'Last heard' : 'Used', c.lastCalled) : 'Not used yet' })),
    otherLead: `You see these because you share their work. Only their owner${v.admin ? ' or an admin' : ''} can disconnect them.`,
    empty: none || rows.length || unused.length || others.length ? null : 'No agent matches these filters.',
    none,
  };
}
