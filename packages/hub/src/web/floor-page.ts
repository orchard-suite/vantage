/**
 * The Floor (VAN-5017), as the app draws it: every agent at work that the
 * reader may see, one Floor card per run, grouped by agent; the runs that
 * stopped before they finished; and today's finished runs, folded. Filters
 * read the address: whose agents (the person they act for), and which
 * program or space their items are under. It replaces the Runs pages, whose
 * addresses lead here.
 */
import type { AgentCard } from '../floor/agents.ts';
import { floorGroups, spendOf, type FloorRun } from '../floor/read.ts';
import { agentName, money } from '../floor/words.ts';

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
  readonly reader: string;
  /** The filters as the address names them. */
  readonly owner: string;
  readonly scope: string;
  readonly space: string;
  readonly owners: readonly FloorChoice[];
  readonly programs: readonly FloorChoice[];
  /** The space the page is narrowed to, by name. */
  readonly spaceName?: string;
}

/** One agent's runs under its head: who it is, the line under its name, and its cards. */
export interface AgentGroup {
  readonly id: string;
  readonly name: string;
  readonly live: boolean;
  readonly line: string;
  readonly runs: readonly FloorRun[];
}

export interface FloorView {
  readonly sentence: string;
  readonly reader: string;
  readonly owners: readonly FilterOption[];
  /** Empty when the reader's spaces sit under no program. */
  readonly programs: readonly FilterOption[];
  readonly narrowed?: { readonly name: string; readonly every: string };
  readonly working: readonly AgentGroup[];
  readonly workingAgents: number;
  readonly stopped: readonly AgentGroup[];
  readonly finished: readonly FloorRun[];
  readonly finishedSpend: string;
  /** Some filter narrows the page, so an empty one says "here". */
  readonly filtered: boolean;
}

/** The Floor's address with one filter changed; an empty value drops it. */
export function floorHref(v: Pick<FloorInput, 'owner' | 'scope' | 'space'>, change: Partial<Record<'owner' | 'scope' | 'space', string>>): string {
  const next = { owner: v.owner, scope: v.scope, space: v.space, ...change };
  const q = Object.entries(next).filter(([, x]) => x).map(([k, x]) => `${k}=${encodeURIComponent(x)}`).join('&');
  return `/floor${q ? `?${q}` : ''}`;
}

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
const spendText = (runs: readonly FloorRun[]): string => spendOf(runs).map((s) => money(s.amount, s.currency)).join(' and ');

/** Runs grouped by their agent, in the order the agents first appear. */
function byAgent(runs: readonly FloorRun[]): AgentGroup[] {
  const groups = new Map<string, FloorRun[]>();
  for (const r of runs) (groups.get(r.agent.id) ?? groups.set(r.agent.id, []).get(r.agent.id)!).push(r);
  return [...groups.values()].map((g) => {
    const r = g[0]!;
    const today = spendText(g);
    return { id: r.agent.id, name: agentName(r.agent), live: g.some((x) => x.live), line: `For ${r.person.name}${r.agent.host ? ` on ${r.agent.host}` : ''}${today ? `, ${today} spent` : ''}.`, runs: g };
  });
}

/** The page's sentence: how many agents work, on how many runs, how many stopped, and today's spend. */
export function floorSentence(runs: readonly FloorRun[]): string {
  const g = floorGroups(runs);
  const agents = new Set(g.working.map((r) => r.agent.id)).size;
  const spent = spendText(g.finished.concat(g.working, g.stopped));
  if (!g.working.length && !g.stopped.length) return `No agent is at work now.${g.finished.length ? ` ${plural(g.finished.length, 'run')} finished today.` : ''}${spent ? ` ${spent} spent.` : ''}`;
  return `${plural(agents, 'agent')} at work on ${plural(g.working.length, 'run')}${g.stopped.length ? `, ${g.stopped.length} stopped` : ''}.${spent ? ` ${spent} spent.` : ''}`;
}

export function floorView(v: FloorInput): FloorView {
  const g = floorGroups(v.runs);
  return {
    sentence: floorSentence(v.runs),
    reader: v.reader,
    owners: [{ label: 'Anyone', href: floorHref(v, { owner: '' }), pressed: !v.owner }, ...v.owners.map((o) => ({ label: o.label, href: floorHref(v, { owner: o.value }), pressed: v.owner === o.value }))],
    programs: v.programs.length ? [{ label: 'All', href: floorHref(v, { scope: '', space: '' }), pressed: !v.scope && !v.space }, ...v.programs.map((o) => ({ label: o.label, href: floorHref(v, { scope: o.value, space: '' }), pressed: v.scope === o.value }))] : [],
    ...(v.space ? { narrowed: { name: v.spaceName ?? v.space, every: floorHref(v, { space: '' }) } } : {}),
    working: byAgent(g.working),
    workingAgents: new Set(g.working.map((r) => r.agent.id)).size,
    stopped: byAgent(g.stopped),
    finished: g.finished,
    finishedSpend: spendText(g.finished),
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
