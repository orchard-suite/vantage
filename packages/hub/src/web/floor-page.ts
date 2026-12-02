/**
 * The Floor (VAN-5017): every agent at work that the reader may see, one
 * Floor card per run, grouped by agent; the runs that stopped before they
 * finished; and today's finished runs, folded. Filters read the address:
 * whose agents (the person they act for), and which program or space their
 * items are under. It replaces the Runs pages, whose addresses lead here.
 */
import type { AgentCard } from '../floor/agents.ts';
import { floorGroups, spendOf, type FloorRun } from '../floor/read.ts';
import { escapeHtml } from './html.ts';
import { agentFace, keyChip, pageHeader, segmented } from './grammar.ts';
import { agentName, floorCard, money, runHref, shortWhen } from './floor-card.ts';

/** A choice the Floor's filters offer: its words and the value it puts in the address. */
export interface FloorChoice {
  readonly label: string;
  readonly value: string;
}

export interface FloorView {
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

/** The Floor's address with one filter changed; an empty value drops it. */
export function floorHref(v: Pick<FloorView, 'owner' | 'scope' | 'space'>, change: Partial<Record<'owner' | 'scope' | 'space', string>>): string {
  const next = { owner: v.owner, scope: v.scope, space: v.space, ...change };
  const q = Object.entries(next).filter(([, x]) => x).map(([k, x]) => `${k}=${encodeURIComponent(x)}`).join('&');
  return `/floor${q ? `?${q}` : ''}`;
}

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
const spendText = (runs: readonly FloorRun[]): string => spendOf(runs).map((s) => money(s.amount, s.currency)).join(' and ');

/** The runs of one agent under its head: its face, its name, and who it acts for. */
function agentGroup(runs: readonly FloorRun[], reader: string): string {
  const r = runs[0]!;
  const today = spendText(runs);
  const line = `For ${escapeHtml(r.person.name)}${r.agent.host ? ` on ${escapeHtml(r.agent.host)}` : ''}${today ? `, ${escapeHtml(today)} spent` : ''}.`;
  return `<section class="fl-agent" aria-label="${escapeHtml(agentName(r.agent))}"><a class="fl-agh" href="/agents/${encodeURIComponent(r.agent.id)}">${agentFace(agentName(r.agent), runs.some((x) => x.live), 'lg')}<span><b>${escapeHtml(agentName(r.agent))}</b><span>${line}</span></span></a><div class="fcards">${runs.map((x) => floorCard(x, { reader })).join('')}</div></section>`;
}

/** Runs grouped by their agent, in the order the agents first appear. */
function byAgent(runs: readonly FloorRun[], reader: string): string {
  const groups = new Map<string, FloorRun[]>();
  for (const r of runs) (groups.get(r.agent.id) ?? groups.set(r.agent.id, []).get(r.agent.id)!).push(r);
  return [...groups.values()].map((g) => agentGroup(g, reader)).join('');
}

/** One finished run in a row: its agent, its item, its window, its cost, and what it said it did. */
function finishedRow(r: FloorRun): string {
  const href = r.item ? `/w/${encodeURIComponent(r.item.workspace)}/work/${encodeURIComponent(r.item.key)}` : undefined;
  const what = r.item ? `${keyChip(r.item.key, href)} ${escapeHtml(r.item.title)}` : escapeHtml(r.name);
  return `<li class="fl-frow"><span class="fl-fwho">${agentFace(agentName(r.agent), false, 'sm')}<span>${escapeHtml(agentName(r.agent))}</span></span><span class="fl-ft">${what}${r.summary ? `<small>${escapeHtml(r.summary.split('\n')[0]!.slice(0, 160))}</small>` : ''}</span><span class="fl-fw">${escapeHtml(shortWhen(r.started))} to ${escapeHtml(shortWhen(r.heard))}</span><span class="fl-fc">${r.spend ? escapeHtml(money(r.spend.amount, r.spend.currency)) : ''}</span><a class="btn sm" href="${escapeHtml(runHref(r.id))}">Open</a></li>`;
}

/** The page's sentence: how many agents work, on how many runs, how many stopped, and today's spend. */
export function floorSentence(runs: readonly FloorRun[]): string {
  const g = floorGroups(runs);
  const agents = new Set(g.working.map((r) => r.agent.id)).size;
  const spent = spendText(g.finished.concat(g.working, g.stopped));
  if (!g.working.length && !g.stopped.length) return `No agent is at work now.${g.finished.length ? ` ${plural(g.finished.length, 'run')} finished today.` : ''}${spent ? ` ${spent} spent.` : ''}`;
  return `${plural(agents, 'agent')} at work on ${plural(g.working.length, 'run')}${g.stopped.length ? `, ${g.stopped.length} stopped` : ''}.${spent ? ` ${spent} spent.` : ''}`;
}

export function floorBody(v: FloorView): string {
  const g = floorGroups(v.runs);
  const owners = segmented('Whose agents', [{ label: 'Anyone', href: floorHref(v, { owner: '' }), pressed: !v.owner }, ...v.owners.map((o) => ({ label: o.label, href: floorHref(v, { owner: o.value }), pressed: v.owner === o.value }))]);
  const programs = v.programs.length ? segmented('Program', [{ label: 'All', href: floorHref(v, { scope: '', space: '' }), pressed: !v.scope && !v.space }, ...v.programs.map((o) => ({ label: o.label, href: floorHref(v, { scope: o.value, space: '' }), pressed: v.scope === o.value }))]) : '';
  const narrowed = v.space ? `<p class="fl-note">Only runs on items in ${escapeHtml(v.spaceName ?? v.space)}. <a href="${escapeHtml(floorHref(v, { space: '' }))}">Every space</a></p>` : '';
  const filters = `<div class="fl-filters"><div class="fl-fl"><span>Owner</span>${owners}</div>${programs ? `<div class="fl-fl"><span>Program</span>${programs}</div>` : ''}</div>${narrowed}`;
  const at = g.working.length ? `<section class="fl-group" aria-labelledby="fl-work"><h2 class="fl-h" id="fl-work">At work <span>${plural(new Set(g.working.map((r) => r.agent.id)).size, 'agent')}, ${plural(g.working.length, 'run')}</span></h2>${byAgent(g.working, v.reader)}</section>` : '';
  const stopped = g.stopped.length ? `<section class="fl-group" aria-labelledby="fl-stop"><h2 class="fl-h" id="fl-stop">Stopped before it finished <span>${g.stopped.length}</span></h2>${byAgent(g.stopped, v.reader)}</section>` : '';
  const finished = g.finished.length ? `<details class="fl-group fl-done"><summary class="fl-h">Finished today <span>${plural(g.finished.length, 'run')}${spendText(g.finished) ? `, ${escapeHtml(spendText(g.finished))}` : ''}</span></summary><ol class="fl-fin">${g.finished.map(finishedRow).join('')}</ol></details>` : '';
  const empty = !at && !stopped ? `<div class="fl-empty"><p><b>No agent is at work${v.owner || v.scope || v.space ? ' here' : ''} right now.</b> When one claims an item, its card shows here with its step, its time, and what it cost, and you can steer or stop it.</p><a class="btn" href="/agents">See every agent</a></div>` : '';
  const head = pageHeader({ tile: { form: 'floor' }, title: 'Floor', sub: [escapeHtml(floorSentence(v.runs))] });
  return `<div class="fl-page">${head}${filters}${at}${stopped}${empty}${finished}</div>`;
}

/** The owners the Floor offers: you first, then each person whose agents ran, by name. */
export function ownerChoices(cards: readonly Pick<AgentCard, 'person'>[], runs: readonly FloorRun[], reader: string): FloorChoice[] {
  const seen = new Map<string, string>();
  for (const x of [...cards.map((c) => c.person), ...runs.flatMap((r) => (r.person.id ? [{ id: r.person.id, name: r.person.name }] : []))]) if (!seen.has(x.id)) seen.set(x.id, x.name);
  const out: FloorChoice[] = [{ label: 'You', value: 'me' }];
  for (const [id, name] of [...seen].sort((a, b) => a[1].localeCompare(b[1]))) if (id !== reader) out.push({ label: name.split(/[\s@]/)[0] || name, value: id });
  return out.slice(0, 6);
}
