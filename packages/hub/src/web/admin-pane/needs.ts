/**
 * What waits on an admin, the worst first, each with what it is about so a
 * scope keeps or drops it (VAN-5048): what the hub's own facts need, as the
 * Inbox's Admin lane reads them, and what only the page of people can see:
 * somebody who left and still holds something, and money nobody counted.
 */
import type { HubFacts } from '../hub-facts.ts';
import type { Need } from '../hub-parts-shape.ts';
import { rankOf } from '../hub-parts.ts';
import { plural } from '../library.ts';
import type { Problem } from '../../sprout/watch/problems.ts';
import { nameOf, type Waiting } from '../../toolshed/holdings.ts';
import type { Held } from './held.ts';
import { partAct, partOf } from './parts.ts';
import type { PaneNeed, PanePerson } from './shape.ts';
import { sum, type Spent } from './spent.ts';

/** People who left are named one by one up to here; more are one line. */
const NAMED = 3;
/** The most the panel lists. */
const SHOWN = 10;
/** Where a person connects the agent that reports what it costs. */
export const CONNECT = '/tokens#connect';
/** What this page says of each person, in place of the hub's one line about all of them. */
const EACH = new Set(['people', 'sprout:asks']);

function hubNeed(n: Need, f: HubFacts, problems: readonly Problem[], spaceId: (slug: string) => string | undefined): PaneNeed {
  const part = partOf(n.id);
  const base = { id: n.id, tone: n.tone, title: n.title, detail: n.detail, ...(n.gated ? { gated: n.gated } : {}) };
  if (part) {
    const spaces = part === 'connectors' ? [...new Set(f.connectors.failed.flatMap((c) => spaceId(c.slug) ?? []))] : [];
    return { ...base, part, ...(spaces.length ? { spaces } : {}), act: partAct(part, 'Look') };
  }
  const problem = /^sprout:problem:(.+)$/.exec(n.id)?.[1];
  const tool = /^sprout:app:(.+)$/.exec(n.id)?.[1] ?? problems.find((x) => x.id === problem)?.app;
  return { ...base, ...(tool ? { tool: tool.toLowerCase() } : {}), ...(n.act ? { act: { label: n.act.label, href: n.act.href } } : {}) };
}

export interface NeedsAsk {
  readonly hub: readonly Need[];
  readonly facts: HubFacts;
  readonly problems: readonly Problem[];
  readonly people: readonly PanePerson[];
  readonly held: Held;
  readonly spent: Spent;
  readonly gives: boolean;
  /** Who asks for a higher limit now. */
  readonly asks: readonly { readonly id: string; readonly person: string }[];
  /** What each tool is called. */
  readonly title: (tool: string) => string;
  /** Whom a change is for, by the address or the group it names. */
  readonly whom: (c: Waiting['changes'][number]) => string;
  /** People who left and whose personal space waits for a Platform admin. */
  readonly stranded: ReadonlySet<string>;
  /** What is left of Sprout's setup. */
  readonly setup?: PaneNeed;
  readonly spaceId: (slug: string) => string | undefined;
  /** The people here are one team, so only what is about one of them is asked for. */
  readonly team?: boolean;
}

/** What is wrong with a source the whole page reads, or with everybody's agents together. */
function hubWide(o: NeedsAsk): PaneNeed[] {
  const out: PaneNeed[] = [];
  const g = o.spent.gateway;
  if (g.state === 'failed') out.push({ id: 'gateway', tone: 'bad', title: 'The AI gateway was not read', detail: `What people used is not known. ${g.error}` });
  else if (g.state === 'read' && g.error) out.push({ id: 'gateway', tone: 'warn', title: 'The AI gateway was not read again', detail: `Money is from the last read that worked. ${g.error}` });
  const u = o.spent.unstacked;
  if (u.runs) out.push({ id: 'unstacked', tone: 'warn', title: `${plural(u.runs, 'agent session')} started without instructions`, detail: `${plural(u.people, 'person', 'people')} ran agents this month that never asked for what they must follow.`, act: partAct('agents', 'Look') });
  const s = o.spent.silent;
  if (g.state !== 'read' && s.people) out.push({ id: 'silent', tone: 'warn', title: `${s.people} of ${plural(s.of, 'person', 'people')} ran agents and sent no cost`, detail: 'Their agents’ work reaches the hub, but what it cost never does.', act: { label: 'How to fix it', href: CONNECT } });
  if (o.held.shed.state === 'failed' && !o.held.shed.coming) out.push({ id: 'toolshed', tone: 'bad', title: 'The Toolshed could not be read', detail: `Who holds which tool is not all here. ${o.held.shed.error}` });
  if (o.setup) out.push(o.setup);
  return out;
}

export function needsOf(o: NeedsAsk): PaneNeed[] {
  const out: PaneNeed[] = (o.team ? [] : o.hub).filter((n) => !EACH.has(n.id)).map((n) => hubNeed(n, o.facts, o.problems, o.spaceId));
  const about = (p: PanePerson): Pick<PaneNeed, 'person'> => ({ person: p.id });
  const open = (p: PanePerson, label: string): NonNullable<PaneNeed['act']> => ({ label: o.team ? 'Look' : label, open: `person:${p.id}` });
  const holds = (p: PanePerson): number => Object.keys(p.hold).length;
  const left = o.people.filter((p) => p.left && holds(p));
  const waits = (p: PanePerson): string => (o.stranded.has(p.id) ? ' Their personal space waits too.' : '');
  if (left.length > NAMED) out.push({ id: 'left', tone: 'bad', title: `${left.length} people left and still hold tools`, detail: 'Their accounts are off, and nobody took the tools back.', act: { label: 'See them', href: '/hub?list=left' } });
  else for (const p of left) out.push({ id: `left:${p.id}`, tone: 'bad', title: `${p.name} left and still holds ${plural(holds(p), 'tool')}`, detail: `Their account is off, and nobody took ${holds(p) === 1 ? 'it' : 'them'} back.${waits(p)}`, ...about(p), act: open(p, o.gives ? 'Take them all' : 'Look') });
  for (const p of o.people) if (o.stranded.has(p.id) && !holds(p)) out.push({ id: `space:${p.id}`, tone: 'warn', title: `${p.name} left, and their personal space waits`, detail: 'A Platform admin takes it, with what it holds.', ...about(p), act: open(p, 'Look') });
  for (const a of o.asks) {
    const p = o.people.find((x) => x.id === a.person);
    if (p) out.push({ id: `ask:${a.id}`, tone: 'warn', title: `${p.name} asks for a higher limit`, detail: p.limit === null ? '' : `$${Math.round(p.counted)} counts against their $${p.limit} this month.`, ...about(p), act: open(p, 'Answer') });
  }
  for (const w of o.held.shed.state === 'read' ? o.held.shed.holds.waiting : []) {
    const [tools, whom] = [[...new Set(w.changes.map((c) => nameOf(c.tool ?? c.shelf ?? '')))], [...new Set(w.changes.map(o.whom))]];
    const p = whom.length === 1 ? o.people.find((x) => x.name === whom[0]) : undefined;
    const things = tools.length > 2 ? plural(tools.length, 'tool') : tools.map(o.title).join(' and ');
    out.push({ id: `tools:${w.id}`, tone: 'warn', title: `${things} for ${whom.length > 1 ? plural(whom.length, 'person', 'people') : (whom[0] ?? 'somebody')} ${tools.length === 1 ? 'waits' : 'wait'} for a second yes`, detail: (w.reasons ?? []).join(' '), gated: true, ...(p ? about(p) : {}), ...(tools.length === 1 ? { tool: tools[0]! } : {}), ...(w.url ? { act: { label: 'Decide', href: w.url } } : {}) });
  }
  if (!o.team) out.push(...hubWide(o));
  const loud = (n: PaneNeed): number => (n.person && !o.team ? sum(o.people.find((p) => p.id === n.person)?.spend ?? []) : 0);
  return out.sort((a, b) => rankOf(a) - rankOf(b) || loud(b) - loud(a)).slice(0, SHOWN);
}
