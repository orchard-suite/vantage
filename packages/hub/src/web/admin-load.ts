/**
 * The Load page at /admin/load (VAN-3107): what the hub spends its time on
 * and what it holds, over a window. The hub's time each hour by area, the
 * fullest hour and what filled it, Needs a look (what we see, why it costs,
 * what you can do), the budgets that warn and refuse, then every list
 * (admin-load-lists.ts). It reads the same view and signals as the `load`
 * text an agent reads.
 */
import { AREAS } from '../load/work.ts';
import { AREA_WORDS, WINDOWS, type LoadView, type Window } from '../load/view.ts';
import { count, said, took, type LoadSignal } from '../load/signals.ts';
import { BUDGET_ADVICE, BUDGET_KINDS, budgetState, EVERY, type BudgetKind } from '../load/budgets.ts';
import { adminPage, act, type AdminFrame } from './admin-kit.ts';
import { escapeHtml } from './html.ts';
import { pageHeader, segmented } from './grammar.ts';
import { everyList, whenSaid } from './admin-load-lists.ts';

export interface AdminLoadModel extends AdminFrame {
  readonly view: LoadView;
  readonly signals: readonly LoadSignal[];
  readonly zone: string;
}

const WINDOW_WORDS: Record<Window, string> = { 24: '24 hours', 168: '7 days', 720: '30 days' };
const LEVEL_WORDS: Record<LoadSignal['level'], string> = { limit: 'At its limit', warn: 'Past its warning', near: 'Near its warning', watch: 'Worth a look' };

/** The bars group hours into days when a window has more of them than a bar can show. */
function bars(m: AdminLoadModel): string {
  const v = m.view;
  const byDay = v.hours > 168;
  const groups = new Map<string, { label: string; at: string } & Record<(typeof AREAS)[number], number>>();
  for (const h of v.hourly) {
    const key = byDay ? whenSaid(h.hour, m.zone, 'day') : h.hour;
    const g = groups.get(key) ?? { label: byDay ? key : whenSaid(h.hour, m.zone, 'hour'), at: h.hour, people: 0, agents: 0, in: 0, jobs: 0 };
    for (const a of AREAS) g[a] += h[a];
    groups.set(key, g);
  }
  const cols = [...groups.values()];
  const total = (g: (typeof cols)[number]) => AREAS.reduce((s, a) => s + g[a], 0);
  const top = Math.max(0, ...cols.map(total));
  const html = cols.map((g) => {
    const t = total(g);
    const segs = AREAS.filter((a) => g[a] > 0).map((a) => `<i class="ld-a-${a}" style="height:${top ? ((g[a] / top) * 100).toFixed(2) : '0'}%"></i>`);
    const words = AREAS.filter((a) => g[a] > 0).map((a) => `${AREA_WORDS[a].title} ${took(g[a])}`).join(', ');
    return `<div title="${escapeHtml(`${g.label}: ${t ? words : 'nothing'}`)}">${segs.join('')}</div>`;
  });
  const sum = AREAS.reduce((s, a) => s + v.areas[a], 0);
  const key = AREAS.map((a) => `<span><i class="ld-a-${a}"></i>${AREA_WORDS[a].title} <b>${took(v.areas[a])}</b>${sum ? ` <small>${Math.round((v.areas[a] / sum) * 100)}%</small>` : ''}</span>`).join('');
  const ends = cols.length ? `<div class="ld-ends"><span>${escapeHtml(cols[0]!.label)}</span><span>${escapeHtml(cols[cols.length - 1]!.label)}</span></div>` : '';
  const peak = v.peak && v.peak.ms
    ? `<p class="st-note"><b>Fullest hour:</b> ${escapeHtml(whenSaid(v.peak.hour, m.zone, 'hour'))}, ${took(v.peak.ms)} of hub time.${v.peak.top.length ? ` Most of it: ${v.peak.top.map((t) => `${escapeHtml(t.name)} (${took(t.ms)})`).join(', ')}.` : ''}</p>`
    : '';
  return `<div class="st-panel"><h3>Hub time each hour<small>${byDay ? 'Each bar is a day' : 'Each bar is an hour'}; time spent answering and working, added up across every pod</small></h3>
<div class="ld-bars" role="img" aria-label="${escapeHtml(`Hub time by ${byDay ? 'day' : 'hour'}: ${AREAS.map((a) => `${AREA_WORDS[a].title} ${took(v.areas[a])}`).join(', ')}`)}">${html.join('')}</div>${ends}
<p class="ld-key">${key}</p>${peak}</div>`;
}

function stats(v: LoadView): string {
  const calls = v.routes.reduce((s, r) => s + r.calls, 0);
  const failed = v.routes.reduce((s, r) => s + r.errors, 0);
  const tools = v.tools.reduce((s, r) => s + r.calls, 0);
  const jobs = v.jobs.reduce((s, r) => s + r.calls, 0);
  const due = v.jobs.reduce((s, r) => s + r.due, 0);
  const sum = AREAS.reduce((s, a) => s + v.areas[a], 0);
  const db = v.census ? ` <span><b>${said(v.census.database, 'bytes')}</b>in the database</span>` : '';
  return `<p class="st-stats"><span><b>${took(sum)}</b>of hub time</span><span><b>${count(calls)}</b>calls</span><span><b>${count(failed)}</b>failed</span><span><b>${count(tools)}</b>agent tool calls</span><span><b>${count(jobs)}</b>jobs run</span><span><b>${count(due)}</b>jobs waiting now</span>${db}</p>`;
}

function signalCard(s: LoadSignal): string {
  const tone = s.level === 'limit' ? 'bad' : s.level === 'watch' ? '' : 'warn';
  const budget = s.budget ? ` <small>warn ${count(s.budget.held.warn ?? 0)}${s.budget.held.limit ? `, limit ${count(s.budget.held.limit)}` : ''}</small>` : '';
  return `<article class="ld-sig${tone ? ` ${tone}` : ''}"><header><span class="ld-lvl">${LEVEL_WORDS[s.level]}</span><b>${escapeHtml(s.title)}</b><span class="ld-sub">${escapeHtml(s.subject)}</span><span class="sp"></span><span class="ld-val">${said(s.value, s.unit)}${budget}</span></header>
<dl><dt>What we see</dt><dd>${escapeHtml(s.seen)}</dd><dt>Why it costs</dt><dd>${escapeHtml(s.why)}</dd><dt>What you can do</dt><dd><ul>${s.fixes.map((f) => `<li>${escapeHtml(f)}</li>`).join('')}</ul></dd></dl></article>`;
}

function needsALook(m: AdminLoadModel): string {
  const list = m.signals;
  return `<section class="st-sec" aria-labelledby="h-look"><div class="st-h"><h2 id="h-look">Needs a look</h2><span class="n">${list.length || ''}</span><p>What in this window costs the hub most, or is near a budget, worst first.</p></div>
<div class="ld-sigs">${list.length ? list.map(signalCard).join('') : '<p class="st-note">Nothing in this window needs a look.</p>'}</div></section>`;
}

/** What a budget's name is used now, in the hour now running; items are counted per workspace by the census. */
function usedNow(v: LoadView, kind: BudgetKind, name: string): number | null {
  if (kind === 'items') {
    const spaces = v.census?.spaces ?? [];
    return name === EVERY ? Math.max(0, ...spaces.map((s) => s.items)) : (spaces.find((s) => s.slug === name || s.id === name)?.items ?? null);
  }
  const use = v.use[kind];
  if (name !== EVERY) return use[name]?.now ?? 0;
  return Math.max(0, ...Object.entries(use).filter(([n]) => kind !== 'calls' || !n.startsWith('person:')).map(([, u]) => u.now));
}

function budgetRow(v: LoadView, kind: BudgetKind, name: string, warn: number | null, limit: number | null): string {
  const used = usedNow(v, kind, name);
  const state = used === null ? 'ok' : budgetState(used, { warn: warn ?? undefined, limit: limit ?? undefined });
  const input = (field: 'warn' | 'limit', value: number | null) => `<input class="field" type="number" min="1" step="1" data-b="${field}" value="${value ?? ''}" placeholder="None" aria-label="${escapeHtml(`${field === 'warn' ? 'Warn at' : 'Refuse at'} for ${name}`)}">`;
  return `<div class="st-tr" data-budget="${kind}" data-name="${escapeHtml(name)}"><div class="st-td"><span class="st-who"><b>${escapeHtml(name === EVERY ? 'Every one' : name)}</b><small>${kind === 'items' ? 'items in the workspace' : 'this hour'}: ${used === null ? 'not counted yet' : count(used)}${state !== 'ok' ? ` <span class="st-over">${state === 'limit' ? 'at its limit' : state === 'warn' ? 'past its warning' : 'near its warning'}</span>` : ''}</small></span></div><div class="st-td" data-l="Warn at">${input('warn', warn)}</div><div class="st-td" data-l="Refuse at">${input('limit', limit)}</div></div>`;
}

function budgetsSection(m: AdminLoadModel): string {
  const v = m.view;
  const kinds = BUDGET_KINDS.map((kind) => {
    const rows = Object.entries(v.budgets[kind]).map(([name, b]) => budgetRow(v, kind, name, b.warn ?? null, b.limit ?? null));
    const a = BUDGET_ADVICE[kind];
    return `<div class="ld-bk"><h3>${kind === 'calls' ? 'Calls each hour, by caller' : kind === 'changes' ? 'Item changes each hour, by source' : 'Items, by workspace'}<small>${escapeHtml(a.what)}</small></h3>
<div class="st-tbl" style="--cols:minmax(0,1.6fr) 140px 140px" data-kind="${kind}"><div class="st-tr h"><span>Name</span><span>Warn at</span><span>Refuse at</span></div>${rows.join('')}
<div class="st-tr ld-new"><div class="st-td"><input class="field" data-b="name" list="ld-names-${kind}" placeholder="${kind === 'items' ? 'A workspace, or * for every one' : 'A caller or source, or * for every one'}" aria-label="New budget's name"></div><div class="st-td">${'<input class="field" type="number" min="1" step="1" data-b="warn" placeholder="None" aria-label="Warn at">'}</div><div class="st-td"><input class="field" type="number" min="1" step="1" data-b="limit" placeholder="None" aria-label="Refuse at"></div></div></div>
<datalist id="ld-names-${kind}">${names(v, kind).map((n) => `<option value="${escapeHtml(n)}">`).join('')}</datalist></div>`;
  });
  return `<details class="st-sec ld-fold" id="budgets"${m.signals.some((s) => s.budget) ? ' open' : ''}><summary class="st-h"><h2>Budgets</h2><span class="n">${BUDGET_KINDS.reduce((s, k) => s + Object.keys(v.budgets[k]).length, 0) || ''}</span><p>Past its warning, a budget raises a look here. At its limit the hub refuses more until the hour turns, and says when to try again. A person in the browser is never refused. Empty both numbers to remove one.</p></summary>
<div class="ld-in">${kinds.join('')}<p><button class="btn primary sm" type="button" data-save-budgets>Save the budgets</button></p></div></details>`;
}

/** Names a new budget could hold: callers and sources seen in the window, and workspaces. */
function names(v: LoadView, kind: BudgetKind): string[] {
  if (kind === 'items') return (v.census?.spaces ?? []).map((s) => s.slug);
  if (kind === 'calls') return v.callers.filter((c) => !c.id.startsWith('person:')).map((c) => c.id);
  return ['people', 'agents', 'hub', ...v.writes.map((w) => w.source).filter((s) => !['people', 'agents', 'hub'].includes(s))];
}

/** Gathers every budget row into the shape the admin API takes and saves it, then reads the page again. */
const BUDGETS_SCRIPT = `document.addEventListener('click',function(e){var b=e.target.closest('[data-save-budgets]');if(!b)return;var out={calls:{},changes:{},items:{}};
document.querySelectorAll('.ld-bk .st-tbl').forEach(function(t){var k=t.getAttribute('data-kind');t.querySelectorAll('.st-tr:not(.h)').forEach(function(r){var nm=r.getAttribute('data-name');var ni=r.querySelector('[data-b=name]');if(ni)nm=ni.value.trim();if(!nm)return;var w=r.querySelector('[data-b=warn]').value.trim(),l=r.querySelector('[data-b=limit]').value.trim();if(w===''&&l==='')return;var o={};if(w!=='')o.warn=Number(w);if(l!=='')o.limit=Number(l);out[k][nm]=o})});
b.disabled=true;vtSend('PUT','/api/v1/admin/load/budgets',out).then(function(){location.reload()}).catch(function(x){b.disabled=false;vtSay(x.message||'That did not save.')})});`;

export function adminLoadHtml(m: AdminLoadModel): string {
  const v = m.view;
  const range = segmented('Window', WINDOWS.map((h) => ({ label: WINDOW_WORDS[h], href: `?hours=${h}`, pressed: v.hours === h })));
  const counted = v.census ? `Holdings as counted ${escapeHtml(v.census.day)}` : 'Holdings not counted yet';
  const body = `${pageHeader({ tile: { form: 'icon', icon: 'monitor' }, title: 'Load', sub: ['What the hub spends its time on and what it holds, counted each minute.', `${counted}. ${act('Count now', 'POST', '/api/v1/admin/load/census')}`], actions: range })}
${stats(v)}
${bars(m)}
${needsALook(m)}
${budgetsSection(m)}
${everyList(m.view, m.zone)}`;
  return adminPage(m, 'load', 'Load', [], body, BUDGETS_SCRIPT);
}
