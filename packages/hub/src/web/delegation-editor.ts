/**
 * The delegation editor (VAN-5017, VAN-2010): one control per act, Alone,
 * Ask first, or Never, with presets, and a lock where the ruling policy
 * keeps an act from agents. It writes the same model the hub always kept:
 * the acts alone are the delegation's policy, the acts never its never
 * list, and every other act it asks first. A new one picks what it covers,
 * a scope and those under it or a kind; a change keeps what it covers.
 * Beside it, the terms in plain words, and what changed from now.
 */
import type { AgentCard, AgentDelegation } from '../floor/agents.ts';
import { ACT_WORDS, actStands, POLICY_ACTS, QUIET_DAYS, type ActStand, type PolicyAct } from '../tracking/standing.ts';
import { whenText } from '../day.ts';
import { escapeHtml } from './html.ts';
import { ico } from './icons.ts';
import { agentFace, pageHeader, segmented } from './grammar.ts';
import { agentName } from './floor-card.ts';

/** The presets a person starts from: everything asked first, keeping a board, or running the work. */
export const PRESETS: Readonly<Record<'ask' | 'board' | 'work', { readonly label: string; readonly alone: readonly PolicyAct[] }>> = {
  ask: { label: 'Asks first for everything', alone: [] },
  board: { label: 'Keeps the board', alone: ['file', 'link', 'order', 'dates', 'horizon', 'triage', 'status', 'ask'] },
  work: { label: 'Runs the work', alone: ['file', 'split', 'link', 'order', 'dates', 'horizon', 'triage', 'risk', 'status', 'ask'] },
};

/** A place a new delegation may cover. */
export interface Reach {
  readonly value: string;
  readonly name: string;
  readonly note: string;
  readonly depth: number;
  /** The ruling policy there does not let agents rule, so `rule` is held at Ask first. */
  readonly ruleLocked: boolean;
}

export interface EditorView {
  readonly agent: AgentCard;
  /** The delegation being changed; absent for a new one. */
  readonly existing?: AgentDelegation;
  /** Scopes and kinds a new one may cover. */
  readonly scopes: readonly Reach[];
  readonly kinds: readonly Reach[];
  /** For a change: the ruling policy where it reaches keeps agents from ruling, and the layer that says so. */
  readonly ruleLock?: string | null;
  readonly today: string;
}

const LABEL: Record<ActStand, string> = { alone: 'Alone', ask: 'Ask first', never: 'Never' };
const words = (a: PolicyAct): string => ACT_WORDS[a].split(' (')[0]!;

/** A list in words: "a, b, and c". */
const listed = (xs: readonly string[]): string => (xs.length < 3 ? xs.join(' and ') : `${xs.slice(0, -1).join(', ')}, and ${xs[xs.length - 1]}`);

/** The terms in plain words, as the side panel says them. */
export function plainWords(agent: string, where: string, ends: string, stands: Readonly<Record<PolicyAct, ActStand>>): string[] {
  const of = (s: ActStand): string[] => POLICY_ACTS.filter((a) => stands[a] === s).map(words);
  const alone = of('alone');
  const ask = of('ask');
  const never = of('never');
  return [
    alone.length ? `${agent} may ${listed(alone)} alone in ${where} until ${ends}.` : `${agent} takes no act alone in ${where}.`,
    ...(ask.length ? [`It asks you first before it would ${listed(ask)}.`] : []),
    ...(never.length ? [`It never ${listed(never)}, not even in a proposal.`] : []),
    'It never approves, accepts a proposal, or grants an exception: those stay with people.',
  ];
}

function actRow(a: PolicyAct, stand: ActStand, lock: string | null): string {
  const seg = segmented(words(a), (['alone', 'ask', 'never'] as const).map((s) => ({ label: LABEL[s], value: s, pressed: stand === s })), `act:${a}`);
  const row = lock !== null ? seg.replace('data-value="alone"', 'data-value="alone" disabled') : seg;
  return `<div class="dg-act" data-act="${a}"${lock !== null ? ' data-locked' : ''}><span class="dg-aw">${escapeHtml(words(a))}${lock !== null ? `<small class="dg-lock">${ico('lock', 12)}${escapeHtml(lock)}</small>` : ''}</span>${row}</div>`;
}

const reachRow = (r: Reach, kind: 'scope' | 'kind', checked: boolean): string =>
  `<label class="dg-reach" style="--d:${r.depth}"><input type="radio" name="over" value="${escapeHtml(`${kind}:${r.value}`)}"${checked ? ' checked' : ''}${r.ruleLocked ? ' data-rule-lock' : ''} data-name="${escapeHtml(r.name)}"><span>${escapeHtml(r.name)}</span><small>${escapeHtml(r.note)}</small></label>`;

const LOCK_WORDS = 'The ruling policy here does not let agents rule';

export function editorBody(v: EditorView): string {
  const name = agentName(v.agent);
  const d = v.existing;
  const stands = d ? actStands(d) : actStands({ policy: PRESETS.board.alone, never: [] });
  const locked = (a: PolicyAct): string | null => (a === 'rule' && (d ? v.ruleLock !== undefined && v.ruleLock !== null : false) ? `${LOCK_WORDS} (${v.ruleLock})` : null);
  if (d && v.ruleLock && stands.rule === 'alone') stands.rule = 'ask';
  const where = d ? (d.over.kind === 'scope' ? d.over.name : `the kind ${d.over.prefix}`) : 'the place you pick';
  const head = pageHeader({ tile: { form: 'agent', label: name }, title: d ? 'Standing delegation' : 'A new standing delegation', sub: [d ? `Granted ${escapeHtml(whenText(d.grantedAt).split(', ')[0]!)} by ${escapeHtml(d.grantedBy)}` : `For ${escapeHtml(name)}, acting for ${escapeHtml(v.agent.person.name)}`] });
  const who = `<section class="dg-sec" aria-labelledby="dg-who"><h2 class="fl-h" id="dg-who">Agent <span>Who may act</span></h2><div class="dg-agent">${agentFace(name, false, 'lg')}<span><b>${escapeHtml(name)}</b><small>for ${escapeHtml(v.agent.person.name)}${v.agent.host ? `, on ${escapeHtml(v.agent.host)}` : ''}</small></span></div></section>`;
  const reach = d
    ? `<section class="dg-sec" aria-labelledby="dg-where"><h2 class="fl-h" id="dg-where">Where <span>What it covers stays; a new reach is a new delegation</span></h2><p class="dg-fixed">${d.over.kind === 'scope' ? `<b>${escapeHtml(d.over.name)}</b> and every scope and space under it` : `Every item of the kind <b>${escapeHtml(d.over.prefix)}</b> ${escapeHtml(d.over.name)}`}</p></section>`
    : `<section class="dg-sec" aria-labelledby="dg-where"><h2 class="fl-h" id="dg-where">Where <span>A scope reaches every program and space below it</span></h2><fieldset class="dg-reaches"><legend class="sr-only">What it covers</legend>${v.scopes.map((r, i) => reachRow(r, 'scope', i === 0)).join('')}${v.kinds.length ? `<p class="dg-or">Or one kind of item, wherever it lives</p>${v.kinds.map((r) => reachRow(r, 'kind', false)).join('')}` : ''}</fieldset></section>`;
  const presets = `<div class="dg-presets" role="group" aria-label="Start from">${(Object.keys(PRESETS) as (keyof typeof PRESETS)[]).map((k) => `<button class="btn sm" type="button" data-preset="${k}">${escapeHtml(PRESETS[k].label)}</button>`).join('')}</div>`;
  const acts = `<section class="dg-sec" aria-labelledby="dg-acts"><h2 class="fl-h" id="dg-acts">What it may do <span>${POLICY_ACTS.length} acts, each Alone, Ask first, or Never</span></h2>${presets}<div class="dg-acts">${POLICY_ACTS.map((a) => actRow(a, stands[a], locked(a))).join('')}</div></section>`;
  const ends = d?.ends ?? new Date(Date.parse(`${v.today}T12:00:00Z`) + 90 * 86_400_000).toISOString().slice(0, 10);
  const terms = `<section class="dg-sec" aria-labelledby="dg-terms"><h2 class="fl-h" id="dg-terms">Until <span>Its last day, and how long an item rests before it may close it</span></h2><div class="dg-terms"><label>Last day<input class="field" type="date" name="ends" min="${escapeHtml(v.today)}" value="${escapeHtml(ends)}" required></label><label>Quiet days before a close<input class="field" type="number" name="quiet" min="1" max="365" value="${d?.quietDays ?? QUIET_DAYS}"></label></div></section>`;
  const plain = plainWords(name, where, ends, stands);
  const side = `<aside class="dg-side" aria-label="In plain words"><h2 class="fl-h">In plain words</h2><div class="dg-plain" aria-live="polite">${plain.map((p) => `<p>${escapeHtml(p)}</p>`).join('')}</div>${d ? '<h2 class="fl-h">Changed from now</h2><ul class="dg-diff" aria-live="polite"><li class="same">Nothing yet</li></ul>' : ''}</aside>`;
  const act = d
    ? `<div class="dg-bar"><button class="btn primary" type="submit">Save the delegation</button><a class="btn" href="/agents/${encodeURIComponent(v.agent.id)}">Cancel</a><span class="sp"></span><button class="btn stop" type="button" data-revoke>Revoke it now</button></div>`
    : `<div class="dg-bar"><button class="btn primary" type="submit">Grant the delegation</button><a class="btn" href="/agents/${encodeURIComponent(v.agent.id)}">Cancel</a></div>`;
  const data = { agent: v.agent.id, name, number: d?.number ?? null, where, was: d ? actStands(d) : null, words: Object.fromEntries(POLICY_ACTS.map((a) => [a, words(a)])), presets: Object.fromEntries(Object.entries(PRESETS).map(([k, p]) => [k, p.alone])), lock: LOCK_WORDS };
  return `<div class="fl-page dg-page">${head}<form class="dg-form" data-dg="${escapeHtml(JSON.stringify(data))}"><div class="dg-cols"><div class="dg-main">${who}${reach}${acts}${terms}<p class="fl-note bad" role="alert" hidden></p>${act}</div>${side}</div></form></div>`;
}

/** The editor in the browser: presets, locks, the plain words and the change as you pick, and the save through the API. */
export const EDITOR_SCRIPT = `(function(){var f=document.querySelector('form[data-dg]');if(!f)return;var D=JSON.parse(f.getAttribute('data-dg')),say=f.querySelector('[role=alert]');
function rows(){return [].slice.call(f.querySelectorAll('.dg-act'))}
function stand(r){var b=r.querySelector('[aria-pressed=true]');return b?b.getAttribute('data-value'):'ask'}
function set(r,v){r.querySelectorAll('[data-value]').forEach(function(b){b.setAttribute('aria-pressed',String(b.getAttribute('data-value')===v))})}
function picks(){var o={};rows().forEach(function(r){o[r.getAttribute('data-act')]=stand(r)});return o}
function list(xs){return xs.length<3?xs.join(' and '):xs.slice(0,-1).join(', ')+', and '+xs[xs.length-1]}
function where(){if(D.number)return D.where;var o=f.querySelector('input[name=over]:checked');return o?o.getAttribute('data-name'):'the place you pick'}
function lock(){if(D.number)return;var o=f.querySelector('input[name=over]:checked'),on=!!(o&&o.hasAttribute('data-rule-lock')),r=f.querySelector('.dg-act[data-act=rule]');if(!r)return;r.toggleAttribute('data-locked',on);var al=r.querySelector('[data-value=alone]');if(al)al.disabled=on;var s=r.querySelector('.dg-lock');if(on&&!s){s=document.createElement('small');s.className='dg-lock';s.textContent=D.lock;r.querySelector('.dg-aw').appendChild(s)}if(!on&&s)s.remove();if(on&&stand(r)==='alone')set(r,'ask')}
function draw(){var p=picks(),of=function(s){return Object.keys(p).filter(function(a){return p[a]===s}).map(function(a){return D.words[a]})},al=of('alone'),ak=of('ask'),nv=of('never'),e=f.querySelector('input[name=ends]').value,w=where(),out=[];
out.push(al.length?D.name+' may '+list(al)+' alone in '+w+' until '+e+'.':D.name+' takes no act alone in '+w+'.');if(ak.length)out.push('It asks you first before it would '+list(ak)+'.');if(nv.length)out.push('It never '+list(nv)+', not even in a proposal.');out.push('It never approves, accepts a proposal, or grants an exception: those stay with people.');
var pl=f.querySelector('.dg-plain');pl.textContent='';out.forEach(function(t){var x=document.createElement('p');x.textContent=t;pl.appendChild(x)});
var dl=f.querySelector('.dg-diff');if(dl&&D.was){dl.textContent='';var ch=Object.keys(p).filter(function(a){return p[a]!==D.was[a]}),L={alone:'alone',ask:'ask first',never:'never'};if(!ch.length){var n=document.createElement('li');n.className='same';n.textContent='Nothing yet';dl.appendChild(n)}ch.forEach(function(a){[['del',D.was[a]],['add',p[a]]].forEach(function(x){var li=document.createElement('li');li.className=x[0];li.textContent=(x[0]==='del'?'- ':'+ ')+D.words[a]+': '+L[x[1]];dl.appendChild(li)})})}}
f.addEventListener('click',function(e){var b=e.target.closest('[data-preset]');if(b){var on=D.presets[b.getAttribute('data-preset')];rows().forEach(function(r){var a=r.getAttribute('data-act');if(r.hasAttribute('data-locked')&&on.indexOf(a)>=0)return;set(r,on.indexOf(a)>=0?'alone':stand(r)==='never'?'never':'ask')});draw();return}
var s=e.target.closest('.dg-act [data-value]');if(s){var r=s.closest('.dg-act');if(r.hasAttribute('data-locked')&&s.getAttribute('data-value')==='alone'){e.preventDefault();e.stopImmediatePropagation();say.textContent=D.lock+', so it may only ask first or never.';say.hidden=false;return}setTimeout(draw)}
var rv=e.target.closest('[data-revoke]');if(rv){rv.disabled=true;vtSend('DELETE','/api/v1/delegations/'+D.number).then(function(){location.href='/agents/'+encodeURIComponent(D.agent)}).catch(function(x){say.textContent=x.message;say.hidden=false;rv.disabled=false})}},true);
f.addEventListener('change',function(e){if(e.target.name==='over')lock();draw()});
f.addEventListener('submit',function(e){e.preventDefault();var p=picks(),b={policy:Object.keys(p).filter(function(a){return p[a]==='alone'}),never:Object.keys(p).filter(function(a){return p[a]==='never'}),ends:f.querySelector('input[name=ends]').value,quiet:Number(f.querySelector('input[name=quiet]').value)||30};say.hidden=true;
if(!b.policy.length){say.textContent='Pick at least one act it may take alone. To take every act from it, revoke the delegation.';say.hidden=false;return}
var go=f.querySelector('[type=submit]');go.disabled=true;var req;if(D.number)req=vtSend('PATCH','/api/v1/delegations/'+D.number,b);else{var o=f.querySelector('input[name=over]:checked');if(!o){say.textContent='Pick where it acts.';say.hidden=false;go.disabled=false;return}var v=o.value;b.agent=D.agent;if(v.indexOf('kind:')===0)b.kind=v.slice(5);else b.scope=v.slice(6);req=vtSend('POST','/api/v1/delegations',b)}
req.then(function(){location.href='/agents/'+encodeURIComponent(D.agent)}).catch(function(x){say.textContent=x.message;say.hidden=false;go.disabled=false})});
lock();draw()})();`;
