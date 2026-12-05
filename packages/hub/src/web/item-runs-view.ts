/**
 * The runs panel on an item's page (VAN-3065): the live run step by step,
 * what it asks, what a failed run needs, and earlier tries folded below.
 * A person writes to the run, picks an answer, and retries, refines, or
 * withdraws a run from here; each button calls the same item verbs the API
 * and the agents call. The choice of an agent template to hand the item to
 * sits beside it (ORC-0060).
 */
import { escapeHtml } from './html.ts';
import { ico } from './icons.ts';
import { whenText } from '../day.ts';
import { NEEDS_SOMEONE, type LiveRun } from '../tracking/state.ts';
import type { Round, Step } from '../tracking/item-runs.ts';
import type { Offer } from '../catalog/templates.ts';
import { RUN_ACTED, RUN_ENDED } from '../tracking/event-text.ts';
import type { FloorRun } from '../floor/read.ts';
import { agentFace } from './grammar.ts';
import { floorCard } from './floor-card.ts';
import type { DelegationBox } from './item-runs-data.ts';
import type { Criterion } from '../tracking/criteria.ts';

export interface RunsPanel {
  /** The item's API, `/api/v1/items/<key>`. */
  readonly api: string;
  readonly rounds: readonly Round[];
  readonly total: number;
  readonly live: LiveRun | null;
  /** Whether the reader writes the item: notes and acts are theirs to make. */
  readonly author: boolean;
  /** The question the item waits on, when the newest move asked one. */
  readonly question?: { readonly note: string; readonly options: readonly string[] } | undefined;
}

const STEP_MARK: Readonly<Record<Step['status'], string>> = { started: 'run-now', done: 'run-ok', failed: 'run-bad', skipped: 'run-skip' };

const button = (api: string, path: string, body: unknown, label: string, primary = false): string =>
  `<button class="btn sm${primary ? ' primary' : ''}" type="button" data-work="${escapeHtml(`${api}${path}`)}" data-body="${escapeHtml(JSON.stringify(body))}">${escapeHtml(label)}</button>`;

/** A form that posts its words with the fields in data-body, to the API path it names. */
const sayForm = (api: string, path: string, body: unknown, id: string, placeholder: string, label: string): string =>
  `<form class="run-say" data-api="${escapeHtml(`${api}${path}`)}" data-body="${escapeHtml(JSON.stringify(body))}"><label class="sr-only" for="${id}">${escapeHtml(placeholder)}</label><textarea class="field" id="${id}" name="text" rows="2" maxlength="4000" placeholder="${escapeHtml(placeholder)}" required></textarea><button class="btn sm">${escapeHtml(label)}</button></form>`;

function stepsHtml(r: Round): string {
  const earlier = r.earlier ? `<li class="run-skip">${r.earlier} earlier steps</li>` : '';
  const steps = r.steps.map((s) => `<li class="${STEP_MARK[s.status]}"><span>${escapeHtml(s.step)}</span><small>${escapeHtml(s.status)}</small>${s.links.map((l) => (/^https?:\/\//.test(l) ? ` <a class="link" href="${escapeHtml(l)}">${escapeHtml(l.replace(/^https?:\/\//, '').slice(0, 60))}</a>` : ` <code>${escapeHtml(l)}</code>`)).join('')}</li>`).join('');
  return earlier || steps ? `<ol class="run-steps">${earlier}${steps}</ol>` : '';
}

/** The run's summary page, opened in place (VAN-3113), as the first of its links. */
const summaryLink = (api: string, id: string): string => `<a class="btn sm" href="${escapeHtml(`${api}/files/${encodeURIComponent(id)}/view`)}" target="_blank" rel="noopener">${ico('book', 13)}Summary</a>`;

function endHtml(r: Round, api: string): string {
  const e = r.end;
  if (!e) return '';
  const facts = [
    e.tests ? `${e.tests.passed} tests passed, ${e.tests.failed} failed` : '',
    e.seconds !== undefined ? `${Math.max(1, Math.round(e.seconds / 60))} min` : '',
    e.cost ? `${e.cost.amount.toFixed(2)} ${e.cost.currency}` : '',
  ].filter(Boolean);
  const links = [...(e.report ? [summaryLink(api, e.report)] : []), ...(['commits', 'pulls', 'pipelines'] as const).flatMap((k) => (e[k] ?? []).map((l) => `<code>${escapeHtml(l)}</code>`))];
  const evidence = e.evidence?.length ? `<ul class="run-evidence">${e.evidence.map((x) => `<li class="${x.proof.length ? 'run-ok' : 'run-bad'}"><span>${escapeHtml(x.line)}</span><small>${x.proof.length ? x.proof.map(escapeHtml).join(', ') : 'no evidence yet'}</small></li>`).join('')}</ul>` : '';
  return `<p class="run-end"><b>${escapeHtml(`${RUN_ENDED[e.outcome][0]!.toUpperCase()}${RUN_ENDED[e.outcome].slice(1)}`)}</b>${facts.length ? ` <span>${escapeHtml(facts.join(', '))}</span>` : ''}</p>${e.summary ? `<p>${escapeHtml(e.summary)}</p>` : ''}${links.length ? `<p class="run-links">${links.join(' ')}</p>` : ''}${evidence}`;
}

function roundHtml(r: Round, api: string, working: boolean): string {
  const acted = r.acted ? `<p class="run-acted">${escapeHtml(`${RUN_ACTED[r.acted.act][0]!.toUpperCase()}${RUN_ACTED[r.acted.act].slice(1)} by ${r.acted.by}, ${whenText(r.acted.at)}`)}</p>` : '';
  return `<div class="run-round"><p class="run-head">${ico('play', 13)}<b>Try ${r.round}</b> <span>${escapeHtml(`${r.agent ? `${r.agent}, ` : ''}started ${whenText(r.at)}`)}</span>${r.end || !working ? '' : ' <span class="pill">Working</span>'}</p>${stepsHtml(r)}${endHtml(r, api)}${acted}</div>`;
}

/** Whether the newest round still works: it has no end and no question waits on a person. A run that asked is not working. */
const stillWorks = (p: RunsPanel): boolean => p.live?.outcome === null && !p.question;

/** What the item needs from the reader when it waits on them, as one card above everything (VAN-5017). */
export interface MoveCard {
  readonly runs?: RunsPanel | undefined;
  /** Its Done when lines not yet met. */
  readonly open: readonly Criterion[];
  /** A move to a done state the reader may make with no note, as Mark done. */
  readonly done?: { readonly to: string; readonly label: string } | undefined;
}

/**
 * The reader's move (VAN-5017): what the agent asks or what its ended run
 * needs, in its own plain words, the Done when lines still open, and every
 * act that answers it. Nothing when nothing waits on the reader.
 */
export function yourMove(m: MoveCard): string {
  const p = m.runs;
  if (!p) return '';
  const q = p.question;
  const live = p.live;
  const needs = !q && !!live && live.outcome !== null && NEEDS_SOMEONE.includes(live.outcome) && live.acted === null && p.author;
  if (!q && !needs) return '';
  const left = m.open.length ? `<ul class="ym-left">${m.open.map((c) => `<li><span class="ym-x" aria-hidden="true">${ico('close', 12)}</span><span>${escapeHtml(c.text)}</span></li>`).join('')}</ul>` : '';
  const done = m.done && p.author ? `<button class="btn" type="button" data-work="${escapeHtml(`${p.api}/move`)}" data-body="${escapeHtml(JSON.stringify({ to: m.done.to }))}">${escapeHtml(m.done.label)}</button>` : '';
  if (q) {
    const picks = q.options.map((o, i) => button(p.api, '/answer', { option: o }, o, i === 0)).join('');
    const say = `<details class="ym-say"><summary class="btn ghost">${q.options.length ? 'Or write what to do' : 'Answer'}</summary>${sayForm(p.api, '/answer', {}, 'ym-answer', 'What should it do?', 'Send')}</details>`;
    return `<section class="ym" aria-labelledby="ym-h"><p class="ym-top">Your move</p><h2 id="ym-h">${escapeHtml(q.note)}</h2>${left}<div class="ym-acts">${picks}${done}${say}</div></section>`;
  }
  const why = live!.retry === false ? "Trying again won't help. Change the instructions, or cancel it." : 'Try again, change the instructions, or cancel it.';
  const acts = `${live!.retry === false ? '' : button(p.api, '/runs/act', { act: 'retry' }, 'Try again', true)}${done}${button(p.api, '/runs/act', { act: 'withdraw' }, 'Cancel')}<details class="ym-say"><summary class="btn ghost">Change and try again</summary>${sayForm(p.api, '/runs/act', { act: 'refine' }, 'ym-refine', 'What should the next try do differently?', 'Change and try again')}</details>`;
  return `<section class="ym" aria-labelledby="ym-h"><p class="ym-top">Your move</p><h2 id="ym-h">${escapeHtml(`Try ${live!.round} ${RUN_ENDED[live!.outcome!]}.`)}</h2><p class="ym-why">${why}</p>${left}<div class="ym-acts">${acts}</div></section>`;
}

/** The runs panel: the newest round open, earlier rounds folded below; empty when nothing ran and nothing asks. */
export function runsSection(p: RunsPanel): string {
  if (!p.rounds.length && !p.question) return '';
  const [newest, ...earlier] = p.rounds;
  const folded = earlier.length ? `<details class="run-earlier"><summary>${ico('chevron', 12)}Earlier tries <span>${p.total - 1}</span></summary>${earlier.map((r) => roundHtml(r, p.api, false)).join('')}</details>` : '';
  const write = p.author && p.rounds.length ? sayForm(p.api, '/notes', { to: 'run' }, 'run-note', stillWorks(p) ? 'Write to the agent' : "Write to the agent's next try", 'Send to the agent') : '';
  return `<section class="cs-card item-runs" id="runs" aria-labelledby="w-runs"><h2 id="w-runs">Agent runs</h2>${newest ? roundHtml(newest, p.api, stillWorks(p)) : ''}${write}${folded}</section>`;
}

/** The agent templates the owner may hand the item to, as a menu of the act; nothing when it offers none. */
export function handMenu(api: string, offer: Offer | undefined): string {
  if (!offer?.mayHand || !offer.templates.length) return '';
  const items = offer.templates.map((t) => `<button role="menuitem" type="button" data-work="${escapeHtml(`${api}/hand`)}" data-body="${escapeHtml(JSON.stringify({ template: t.name }))}" title="${escapeHtml([t.discipline === 'change' ? 'Changes a repository' : 'Does the work, and you accept it', t.version !== null ? `version ${t.version}` : '', t.tested === 'passed' ? '' : 'its tests have not passed yet'].filter(Boolean).join(', '))}">${escapeHtml(t.title)}</button>`).join('');
  return `<details class="item-more item-hand"><summary class="btn sm">${ico('play', 14)}Hand to an agent</summary><div class="menu" role="menu">${items}</div></details>`;
}

/**
 * The live strip under the item's header: the run working it as the Floor
 * card draws it, with Steer and Stop, and the step its runtime reported
 * last. A run only its runtime reports, with no session that beats, shows
 * its step alone; nothing shows when nothing works the item.
 */
export function liveStrip(floor: FloorRun | undefined, live: LiveRun | null, reader: string, asking = false): string {
  // A run that asked a person waits on them: nothing works the item until they answer.
  if (asking) return '';
  const working = live && live.outcome === null ? live : null;
  const done = working ? Math.max(0, working.steps - (working.status === 'started' ? 1 : 0)) : 0;
  const pips = working ? `<span class="run-pips" aria-hidden="true">${'<span class="d"></span>'.repeat(Math.min(done, 12))}${working.status === 'started' ? '<span class="c"></span>' : ''}</span>` : '';
  const step = working ? `<p class="run-step">${pips}<span>${escapeHtml(working.step ? `Step ${working.steps}: ${working.step}, ${working.status}` : 'Started, no step yet')}${working.stage ? `, ${escapeHtml(working.stage)}` : ''}, try ${working.round}</span></p>` : '';
  if (floor) return `<div class="item-live">${floorCard(floor, { reader })}${step}</div>`;
  if (!working) return '';
  const who = working.agent ?? working.runtime;
  return `<div class="item-live"><p class="run-head">${agentFace(who, true, 'md')}<b>${escapeHtml(who)}</b><span>${escapeHtml(`working since ${whenText(working.startedAt)}`)}</span></p>${step}</div>`;
}

/** What the agent it is delegated to may do alone, and may not do at all; every other act it asks first. */
export function delegationSection(d: DelegationBox | undefined, me?: string): string {
  if (!d) return '';
  const chips = (acts: readonly string[]): string => acts.map((a) => `<span class="chip">${escapeHtml(a)}</span>`).join('');
  const may = d.may.length ? `<span class="muted">May</span><div class="deleg-acts">${chips(d.may)}</div>` : '';
  const not = d.mayNot.length ? `<span class="muted">May not</span><div class="deleg-acts no">${chips(d.mayNot)}</div>` : '';
  const none = d.href ? '' : '<span class="muted">The agent asks you before doing anything.</span>';
  const change = d.href ? `<a class="btn sm" href="${escapeHtml(d.href)}">Change delegation</a>` : '';
  return `<section class="cs-card item-deleg" aria-labelledby="w-deleg"><h2 id="w-deleg">Delegation</h2><p>${me && d.by === me ? 'You' : `<b>${escapeHtml(d.by)}</b>`} delegated it to <b>${escapeHtml(d.agent)}</b>.</p>${may}${not}${none}${d.href && (d.may.length || d.mayNot.length) ? '<span class="muted">For anything else, it asks first.</span>' : ''}${change}</section>`;
}

/** A form of the panel posts its words with the fields its data-body names, under one key until it fails, so a double click lands once. */
export const RUNS_SCRIPT = `
document.addEventListener('submit',function(e){var f=e.target.closest('form.run-say');if(!f)return;e.preventDefault();
if(!f.dataset.key)f.dataset.key=crypto.randomUUID();var csrf=(document.querySelector('meta[name=csrf]')||{}).content||'';
var body=Object.assign(JSON.parse(f.dataset.body||'{}'),{text:f.querySelector('[name=text]').value});
fetch(f.dataset.api,{method:'POST',headers:{'content-type':'application/json','x-csrf-token':csrf,'idempotency-key':f.dataset.key},body:JSON.stringify(body)}).then(function(r){if(r.ok)return location.reload();delete f.dataset.key;return r.json().catch(function(){return {}}).then(function(j){var err=document.querySelector('.work-error[role=alert]');if(err){err.textContent=(j.details&&j.details.say)||j.message||j.error||'That did not land; try again.';err.hidden=false}})})});
`;

export const RUNS_CSS = `
.run-say{display:flex;flex-direction:column;gap:8px;align-items:flex-start;margin:10px 0 0}
.run-say .field{width:100%;max-width:640px}
.item-runs .run-round{border-top:1px solid var(--line);padding-top:10px;margin-top:10px}
.item-runs .run-round:first-of-type{border-top:0;margin-top:0}
.run-head{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin:0 0 6px}
.run-head span{color:var(--muted)}
.run-steps,.run-evidence{list-style:none;margin:0 0 8px;padding:0;display:grid;gap:4px}
.run-steps li,.run-evidence li{display:flex;flex-wrap:wrap;gap:8px;align-items:baseline;padding-left:14px;position:relative}
.run-steps li::before,.run-evidence li::before{content:'';position:absolute;left:0;top:.55em;width:7px;height:7px;border-radius:50%;background:var(--muted)}
.run-steps small,.run-evidence small{color:var(--muted)}
.run-ok::before{background:var(--ok-ink)!important}
.run-bad::before{background:var(--bad-ink)!important}
.run-now::before{background:var(--accent)!important}
.run-end{display:flex;flex-wrap:wrap;gap:8px;margin:6px 0}
.ym{margin:0 0 20px;padding:18px 20px;border:1px solid var(--accent);border-radius:var(--r-xl);background:linear-gradient(180deg,var(--accent-soft),var(--panel) 75%);display:flex;flex-direction:column;gap:12px}
.ym-top{margin:0;display:flex;align-items:center;gap:8px;font:600 12px var(--font);letter-spacing:.04em;text-transform:uppercase;color:var(--accent-ink)}
.ym-top::before{content:'';width:8px;height:8px;border-radius:50%;background:var(--accent);box-shadow:0 0 0 4px var(--accent-soft)}
.ym h2{margin:0;font:600 var(--fs-xl)/1.4 var(--font);color:var(--ink);white-space:pre-line;max-width:80ch}
.ym-why{margin:0;color:var(--ink2)}
.ym-left{list-style:none;margin:0;padding:10px 12px;border-radius:var(--r-l);background:var(--sunken);border:1px solid var(--line2);display:grid;gap:8px}
.ym-left li{display:flex;gap:10px;align-items:flex-start;color:var(--ink2)}
.ym-x{display:inline-grid;place-items:center;flex:none;width:20px;height:20px;border-radius:50%;background:var(--bad-bg);color:var(--bad-ink);border:1px solid var(--bad-line)}
.ym-acts{display:flex;flex-wrap:wrap;gap:8px;align-items:flex-start}
.ym-say{flex-basis:100%}
.ym-say[open]>summary{margin-bottom:8px}
.ym-say>summary{list-style:none;width:max-content}
.ym-say>summary::-webkit-details-marker{display:none}
.ym-acts>.ym-say:not([open]){flex-basis:auto}
.run-acts{display:flex;flex-wrap:wrap;gap:6px}
.run-earlier summary{cursor:pointer;display:flex;gap:6px;align-items:center;margin-top:10px}
.run-acted{color:var(--muted)}
.item-live{display:flex;flex-direction:column;gap:6px;margin-bottom:12px}
.run-step{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:0;color:var(--muted)}
.run-pips{display:inline-flex;gap:3px}
.run-pips span{width:8px;height:8px;border-radius:50%;background:var(--line)}
.run-pips .d{background:var(--ok-ink)}
.run-pips .c{background:var(--accent)}
.item-deleg{display:flex;flex-direction:column;gap:6px}
.item-deleg p{margin:0}
.deleg-acts{display:flex;flex-wrap:wrap;gap:4px}
.deleg-acts.no .chip{text-decoration:line-through}
`;
