/**
 * Agents as members (VAN-5017): the list of every agent the reader may
 * see, what each holds now and how it stands, and one agent's page: what
 * it holds, its runs newest first (each folded to one line), its spend this
 * week, and the standing delegations people gave it.
 */
import type { AgentCard, AgentDelegation, AgentWhole } from '../floor/agents.ts';
import type { FloorRun } from '../floor/read.ts';
import { ACT_WORDS, actStands, type PolicyAct } from '../tracking/standing.ts';
import { whenText } from '../day.ts';
import { tookText } from '../tracking/runs-text.ts';
import { escapeHtml } from './html.ts';
import { ico } from './icons.ts';
import { agentFace, keyChip, pageHeader, personLine, segmented } from './grammar.ts';
import { agentName, floorCard, money, runHref, runStatus, shortWhen } from './floor-card.ts';

/** How an agent stands, as the list and its page say it. */
export type AgentStatus = 'working' | 'stopped' | 'idle';

export const statusOf = (a: Pick<AgentCard, 'working' | 'stopped'>): AgentStatus => (a.working ? 'working' : a.stopped ? 'stopped' : 'idle');

function statusText(a: AgentCard): string {
  if (a.working) return `working, ${a.working} run${a.working === 1 ? '' : 's'}`;
  if (a.stopped) return 'stopped before it finished';
  return a.lastRun ? `idle since ${shortWhen(a.lastRun)}` : 'idle, no runs yet';
}

const dot = (s: AgentStatus): string => `<span class="ag-dot ${s}" aria-hidden="true"></span>`;
const keyOf = (key: string): string => keyChip(key);
const holdsHtml = (a: AgentCard): string => (a.holds.length || a.handed.length ? [...a.holds, ...a.handed.map((h) => h.key)].slice(0, 4).map(keyOf).join(' ') : '<span class="nobody">Nothing</span>');

export interface AgentsView {
  readonly cards: readonly AgentCard[];
  readonly owner: string;
  readonly status: '' | AgentStatus;
  readonly owners: readonly { readonly label: string; readonly value: string }[];
}

export function agentsHref(v: Pick<AgentsView, 'owner' | 'status'>, change: Partial<Record<'owner' | 'status', string>>): string {
  const next = { owner: v.owner, status: v.status, ...change };
  const q = Object.entries(next).filter(([, x]) => x).map(([k, x]) => `${k}=${encodeURIComponent(x)}`).join('&');
  return `/agents${q ? `?${q}` : ''}`;
}

/** The sentence under the list's title: how many agents, how they stand, and this month's spend. */
export function agentsSentence(cards: readonly AgentCard[]): string {
  const n = (s: AgentStatus): number => cards.filter((c) => statusOf(c) === s).length;
  const by = new Map<string, number>();
  for (const c of cards) if (c.month) by.set(c.month.currency, (by.get(c.month.currency) ?? 0) + c.month.amount);
  const spent = [...by].map(([cur, amount]) => money(amount, cur)).join(' and ');
  return `${cards.length} member${cards.length === 1 ? '' : 's'} of this hub: ${n('working')} at work, ${n('stopped')} stopped, ${n('idle')} idle.${spent ? ` ${spent} spent this month.` : ''}`;
}

function agentRow(a: AgentCard): string {
  const name = agentName(a);
  const s = statusOf(a);
  return `<tr><td><a class="ag-who" href="/agents/${encodeURIComponent(a.id)}">${agentFace(name, s === 'working', 'lg')}<span><b>${escapeHtml(name)}</b><small>${escapeHtml(a.client)}</small></span></a></td><td data-label="Acts for">${personLine(a.person.name)}</td><td data-label="Runs on">${escapeHtml(a.host ?? 'the hub')}</td><td data-label="Status"><span class="ag-st">${dot(s)}${escapeHtml(statusText(a))}</span></td><td data-label="Holds">${holdsHtml(a)}</td><td data-label="This month" class="ag-num">${a.month ? escapeHtml(money(a.month.amount, a.month.currency)) : '<span class="nobody">Nothing</span>'}</td></tr>`;
}

export function agentsBody(v: AgentsView): string {
  const shown = v.cards.filter((c) => (!v.status || statusOf(c) === v.status) && (!v.owner || c.person.id === v.owner));
  const owners = segmented('Whose agents', [{ label: 'Anyone', href: agentsHref(v, { owner: '' }), pressed: !v.owner }, ...v.owners.map((o) => ({ label: o.label, href: agentsHref(v, { owner: o.value }), pressed: v.owner === o.value }))]);
  const statuses = segmented('Status', (['', 'working', 'stopped', 'idle'] as const).map((s) => ({ label: s ? s.charAt(0).toUpperCase() + s.slice(1) : 'All', href: agentsHref(v, { status: s }), pressed: v.status === s })));
  const table = shown.length
    ? `<div class="ag-tablebox"><table class="ag-table"><thead><tr><th>Agent</th><th>Acts for</th><th>Runs on</th><th>Status</th><th>Holds</th><th>This month</th></tr></thead><tbody>${shown.map(agentRow).join('')}</tbody></table></div>`
    : `<p class="fl-empty">${v.cards.length ? 'No agent matches these filters.' : 'No agent acts on anything you can see yet. Connect one from Account, and it shows here once it acts.'}</p>`;
  const head = pageHeader({ tile: { form: 'floor' }, title: 'Agents', sub: [escapeHtml(agentsSentence(v.cards))] });
  return `<div class="fl-page">${head}<div class="fl-filters"><div class="fl-fl"><span>Owner</span>${owners}</div><div class="fl-fl"><span>Status</span>${statuses}</div></div>${table}<p class="fl-note">An agent is a member like a person: it holds items, writes on timelines, and asks on a Desk. It acts alone only inside a standing delegation; everything else it asks first.</p></div>`;
}

/** A run folded to one line on an agent's page: how it stands, its item, when, how long, and its cost. */
function runLine(r: FloorRun, reader: string): string {
  const st = runStatus(r, reader);
  const href = r.item ? `/w/${encodeURIComponent(r.item.workspace)}/work/${encodeURIComponent(r.item.key)}` : undefined;
  const what = r.item ? `${keyChip(r.item.key, href)}<span>${escapeHtml(r.item.title)}</span>` : `<span>${escapeHtml(r.name)}</span>`;
  const took = tookText(Math.max(0, Date.parse(r.state === 'working' ? new Date().toISOString() : r.heard) - Date.parse(r.started)));
  return `<li class="ag-run"><span class="ag-run-st ${st.tone}">${escapeHtml(st.text)}</span><span class="ag-run-on">${what}${r.items > 1 ? `<small>and ${r.items - 1} more</small>` : ''}</span><span class="ag-run-w">${escapeHtml(shortWhen(r.started))}</span><span class="ag-run-w">${escapeHtml(took)}</span><span class="ag-num">${r.spend ? escapeHtml(money(r.spend.amount, r.spend.currency)) : ''}</span><a class="btn sm" href="${escapeHtml(runHref(r.id))}" aria-label="Open the run">${ico('open', 14)}</a></li>`;
}

/** Spend by day this week, as bars with their amounts. */
function weekBars(w: AgentWhole): string {
  const max = Math.max(...w.days.map((d) => d.amount), 0);
  const total = w.days.reduce((a, d) => a + d.amount, 0);
  if (!max || !w.currency) return '<p class="fl-note">No run named a cost this week.</p>';
  const bars = w.days.map((d, i) => {
    const day = new Date(`${d.day}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'narrow', timeZone: 'UTC' });
    return `<div class="ag-bar${i === w.days.length - 1 ? ' today' : ''}"><small>${d.amount ? escapeHtml(money(d.amount, w.currency!)) : ''}</small><i style="height:${Math.max(2, Math.round((d.amount / max) * 64))}px"></i><span>${escapeHtml(day)}</span></div>`;
  });
  return `<div class="ag-bars" role="img" aria-label="${escapeHtml(`${money(total, w.currency)} spent this week`)}">${bars.join('')}</div><p class="fl-note">${escapeHtml(money(total, w.currency))} this week${w.card.month ? `, ${escapeHtml(money(w.card.month.amount, w.card.month.currency))} this month` : ''}.</p>`;
}

const actChips = (acts: readonly PolicyAct[], tone: string): string => acts.map((a) => `<span class="ag-act ${tone}">${escapeHtml(ACT_WORDS[a].split(' (')[0]!)}</span>`).join('');

/** One standing delegation: what it covers, from whom, until when, and how each act stands. */
export function delegationCard(d: AgentDelegation, agentId: string, editable: boolean): string {
  const stands = actStands(d);
  const ask = (Object.keys(stands) as PolicyAct[]).filter((a) => stands[a] === 'ask');
  const over = d.over.kind === 'scope' ? `<b>${escapeHtml(d.over.name)}</b>` : `the kind ${keyChip(d.over.prefix)} ${escapeHtml(d.over.name)}`;
  const state = d.state === 'in force' ? '' : `<span class="pill warn">${d.state === 'revoked' ? 'Revoked' : 'Ended'}</span>`;
  return `<article class="ag-dg${d.state === 'in force' ? '' : ' ended'}"><p>${over}, from ${escapeHtml(d.grantedBy)} on ${escapeHtml(whenText(d.grantedAt).split(', ')[0]!)}, until ${escapeHtml(d.ends)} ${state}</p>${d.policy.length ? `<h4>May, alone</h4><div class="ag-acts">${actChips(d.policy, 'alone')}</div>` : ''}${ask.length ? `<h4>Asks first</h4><div class="ag-acts">${actChips(ask, 'ask')}</div>` : ''}${d.never.length ? `<h4>Never</h4><div class="ag-acts">${actChips(d.never, 'never')}</div>` : ''}${editable && d.state === 'in force' ? `<a class="btn sm" href="/agents/${encodeURIComponent(agentId)}/delegations/${d.number}">${ico('sliders', 14)}Edit</a>` : ''}</article>`;
}

export function agentBody(w: AgentWhole, reader: string, own: boolean): string {
  const a = w.card;
  const name = agentName(a);
  const s = statusOf(a);
  const working = w.runs.filter((r) => r.state !== 'finished');
  const stopAll = working.filter((r) => r.claimed).map((r) => r.id);
  const actions = `<span class="ag-st">${dot(s)}${escapeHtml(s === 'working' ? 'working now' : s === 'stopped' ? 'stopped before it finished' : 'idle')}</span>${stopAll.length ? `<button class="btn" type="button" data-stop-all="${escapeHtml(stopAll.join(' '))}">${ico('stop', 14)}Stop all runs</button>` : ''}`;
  const head = pageHeader({ tile: { form: 'agent', label: name, live: s === 'working' }, title: name, sub: [`Acts for ${escapeHtml(a.person.name)}${a.host ? ` on ${escapeHtml(a.host)}` : ''}, through ${escapeHtml(a.client)}.`, `A member since ${escapeHtml(whenText(a.since).split(', ')[0]!)}.`], actions });
  const holds = working.length || a.handed.length
    ? `${working.length ? `<div class="fcards">${working.map((r) => floorCard(r, { reader, bare: true })).join('')}</div>` : ''}${a.handed.length ? `<ul class="ag-handed">${a.handed.map((h) => `<li>${keyChip(h.key)}<span>${escapeHtml(h.title)}</span><small>handed to it, waits for its next run</small></li>`).join('')}</ul>` : ''}`
    : '<p class="fl-note">It holds nothing now.</p>';
  const runs = w.runs.length ? `<ol class="ag-runs">${w.runs.map((r) => runLine(r, reader)).join('')}</ol>` : '<p class="fl-note">No run in the last 30 days acted on anything you can see.</p>';
  const dgs = w.delegations.length ? w.delegations.map((d) => delegationCard(d, a.id, own)).join('') : '<p class="fl-note">No standing delegation. It acts alone on nothing; it asks first.</p>';
  const give = own ? `<a class="btn sm" href="/agents/${encodeURIComponent(a.id)}/delegations/new">${ico('plus', 14)}Give a delegation</a>` : '';
  const identity = `<dl class="ag-id"><dt>Kind</dt><dd>${escapeHtml(a.client)}</dd><dt>Acts for</dt><dd>${personLine(a.person.name)}</dd><dt>Runs on</dt><dd>${escapeHtml(a.host ?? 'the hub')}</dd><dt>Member since</dt><dd>${escapeHtml(whenText(a.since))}</dd><dt>Last called</dt><dd>${a.lastCalled ? escapeHtml(whenText(a.lastCalled)) : 'never'}</dd></dl>`;
  return `<div class="fl-page ag-page">${head}<div class="ag-cols"><div class="ag-main"><section aria-labelledby="ag-holds"><h2 class="fl-h" id="ag-holds">Holds now <span>${working.length + a.handed.length} item${working.length + a.handed.length === 1 ? '' : 's'}</span></h2>${holds}</section><section aria-labelledby="ag-runs"><h2 class="fl-h" id="ag-runs">Runs <span>${w.runs.length}, the last 30 days</span></h2>${runs}</section></div><aside class="ag-side"><section aria-labelledby="ag-spend"><h2 class="fl-h" id="ag-spend">Spend this week</h2>${weekBars(w)}</section><section aria-labelledby="ag-dg"><h2 class="fl-h" id="ag-dg">Standing delegations <span>${w.delegations.filter((d) => d.state === 'in force').length} in force</span></h2>${dgs}${give}</section><section aria-labelledby="ag-idh"><h2 class="fl-h" id="ag-idh">Identity</h2>${identity}</section></aside></div></div>`;
}

/** Stop all runs on an agent's page: one stop per run, then the page again. */
export const AGENT_SCRIPT = `(function(){var b=document.querySelector('[data-stop-all]');if(!b)return;b.addEventListener('click',function(){b.disabled=true;var ids=b.getAttribute('data-stop-all').split(' ');Promise.all(ids.map(function(id){return vtSend('POST','/api/v1/runs/'+encodeURIComponent(id)+'/stop').catch(function(x){return x})})).then(function(){location.reload()})})})();`;
