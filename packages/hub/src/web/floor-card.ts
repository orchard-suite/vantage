/**
 * The Floor card (VAN-5017, CONSISTENCY rule 12): one design for an agent's
 * run wherever it shows, on the Floor, on the Desk's Floor column, and on an
 * agent's page. Its face, the item it works, what it did last, how long it
 * has run, what it cost, and the acts on it: Steer and Stop while it works,
 * Resume when a person stopped it and it still beats. The acts post to the
 * run's own routes (floor/control.ts); the card says what happened in place.
 * Its look is look-floor.ts; its behavior FLOOR_CARD_SCRIPT, on every page.
 */
import type { FloorRun } from '../floor/read.ts';
import { whenText } from '../day.ts';
import { tookText } from '../tracking/runs-text.ts';
import { escapeHtml } from './html.ts';
import { ico } from './icons.ts';
import { agentFace, keyChip } from './grammar.ts';

/** An agent as a card names it: its program word and its machine, "beacon · studio-mac". */
export const agentName = (a: Pick<FloorRun['agent'], 'name' | 'host'>): string => (a.host && !a.name.endsWith(` on ${a.host}`) ? `${a.name} · ${a.host}` : a.name);

/** An instant as a dense line says it: the time alone today, else its day and time; the zone is in the title. */
export function shortWhen(at: string): string {
  const w = whenText(at).replace(/ [A-Z]{2,5}$/, '');
  return /^today, /i.test(w) ? w.slice(7) : w;
}

/** A sum of money: dollars as $1.84, any other currency by its code. */
export const money = (amount: number, currency: string): string => (currency.toUpperCase() === 'USD' ? `$${amount.toFixed(2)}` : `${amount.toFixed(2)} ${currency.toUpperCase()}`);

const first = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const timeTag = (at: string): string => `<time datetime="${escapeHtml(at)}" title="${escapeHtml(whenText(at))}">${escapeHtml(shortWhen(at))}</time>`;

/** The one word at the card's right: how the run stands now. */
export function runStatus(r: FloorRun, reader: string): { readonly text: string; readonly tone: 'ok' | 'wait' | 'quiet' } {
  if (r.state === 'working') {
    if (r.asks) return { text: r.asks.owner === reader ? 'waits on you' : 'waits on an answer', tone: 'wait' };
    if (r.resumed) return { text: 'resumed', tone: 'ok' };
    return { text: r.claimed ? 'working' : 'between items', tone: 'ok' };
  }
  if (r.state === 'stopped') return { text: { stopped: 'stopped', exited: 'exited', lost: 'went quiet', lapsed: 'lapsed' }[r.stop?.how ?? 'stopped'], tone: 'quiet' };
  return { text: 'finished', tone: 'quiet' };
}

/** What the run is doing or did last, as one line of HTML. */
function nowLine(r: FloorRun, itemHref: string | undefined): string {
  const s = r.stop;
  if (s) {
    const held = s.heldUntil ? ` Its place is held for it until ${timeTag(s.heldUntil)}.` : '';
    if (s.how === 'stopped') return `Stopped by <b>${escapeHtml(s.by ?? 'a person')}</b> at ${timeTag(s.at)}.${s.resumable ? ' Resume lets it take the item back.' : ' Its session has ended.'}`;
    if (s.how === 'lost') return `Its session stopped answering at ${timeTag(s.at)}. It takes its claims back when it beats again.${held}`;
    if (s.how === 'exited') return `Its session closed at ${timeTag(s.at)} before it finished.${held}`;
    return `Its claim lapsed at ${timeTag(s.at)} before it finished.${held}`;
  }
  if (r.asks) return `Paused on ${itemHref ? `<a href="${escapeHtml(itemHref)}">a question</a>` : 'a question'}.`;
  if (r.resumed) return 'Resumed. It claims its item again on its next call.';
  if (r.state === 'finished' && r.summary) return escapeHtml(r.summary.split('\n')[0]!.slice(0, 200));
  if (!r.last) return 'Nothing yet.';
  // The last act may be on another item than the one the card names; then it says which.
  const elsewhere = r.last.key !== r.item?.key;
  const what = escapeHtml(elsewhere ? r.last.what.slice(0, 160) : first(r.last.what.slice(0, 160)));
  return `${elsewhere ? `Last, on ${keyChip(r.last.key, `/w/${encodeURIComponent(r.last.workspace)}/work/${encodeURIComponent(r.last.key)}`)}: ` : ''}<b>${what}</b> at ${timeTag(r.last.at)}`;
}

export interface FloorCardOptions {
  /** The reader's user id, to say a question waits on them. */
  readonly reader: string;
  /** Leave out the face and name, where a group already names the agent. */
  readonly bare?: boolean;
}

/** The address of a run's page. */
export const runHref = (id: string): string => `/runs/${encodeURIComponent(id)}`;

/** One run as the Floor card draws it. */
export function floorCard(r: FloorRun, o: FloorCardOptions): string {
  const st = runStatus(r, o.reader);
  const href = r.item ? `/w/${encodeURIComponent(r.item.workspace)}/work/${encodeURIComponent(r.item.key)}` : undefined;
  const on = r.item ? `<div class="on">${keyChip(r.item.key, href)}${escapeHtml(r.item.title)}</div>` : `<div class="on">${escapeHtml(r.name)}</div>`;
  const ran = Date.parse(r.state === 'working' ? new Date().toISOString() : r.heard) - Date.parse(r.started);
  const meta = r.state === 'finished'
    ? `<span>${timeTag(r.started)} to ${timeTag(r.heard)}</span><span>${r.items} item${r.items === 1 ? '' : 's'}</span>`
    : `<span class="fc-took">${ico('clock', 12)}${escapeHtml(tookText(Math.max(0, ran)))}</span><span>since ${timeTag(r.started)}</span><span>last heard ${timeTag(r.heard)}</span>`;
  const spend = r.spend ? `<div class="meter"><span class="num">${escapeHtml(money(r.spend.amount, r.spend.currency))} spent</span></div>` : '';
  const label = r.item?.key ?? r.name;
  const open = `<a class="btn fc-open" href="${escapeHtml(runHref(r.id))}" aria-label="Open the run">${ico('open', 14)}</a>`;
  // A steer is heard on an item the run claims, so it is offered while the run works one.
  const steerable = r.claimed;
  const acts = steerable
    ? `<button class="btn" type="button" data-steer aria-expanded="false">${ico('steer', 14)}Steer</button><button class="btn stop" type="button" data-run-act="stop">${ico('stop', 14)}Stop</button>${open}`
    : r.stop?.resumable
      ? `<button class="btn" type="button" data-run-act="resume">${ico('play', 14)}Resume</button>${open}`
      : `<a class="btn" href="${escapeHtml(runHref(r.id))}">${ico('open', 14)}Open the run</a>`;
  const steer = steerable ? `<form class="steer" data-steer-form hidden><label class="sr-only" for="steer-${escapeHtml(r.id)}">Steer ${escapeHtml(label)}</label><input class="field" id="steer-${escapeHtml(r.id)}" name="text" maxlength="1000" autocomplete="off" placeholder="One line; it hears it on its next beat" required><button class="btn primary">Send</button></form>` : '';
  const who = o.bare ? '' : `${agentFace(agentName(r.agent), r.live, 'md')}<b>${escapeHtml(agentName(r.agent))}</b>`;
  const tone = r.state === 'stopped' ? ' stopped' : st.tone === 'wait' ? ' asked' : r.state === 'finished' ? ' done' : '';
  return `<article class="fcard${tone}" data-run="${escapeHtml(r.id)}" aria-label="${escapeHtml(`${agentName(r.agent)} on ${label}`)}"><div class="who">${who}<span class="st ${st.tone}">${escapeHtml(st.text)}</span></div>${on}<div class="now">${nowLine(r, href)}</div><div class="meta">${meta}</div>${spend}<div class="fact">${acts}</div>${steer}<p class="fc-say" role="status" hidden></p></article>`;
}

/** What a card's acts do: Steer opens its line, Stop and Resume post to the run, and the card says what happened. */
export const FLOOR_CARD_SCRIPT = `(function(){function say(c,t,bad){var s=c.querySelector('.fc-say');if(!s)return;s.textContent=t;s.hidden=false;s.classList.toggle('bad',!!bad)}
function url(c,act){return '/api/v1/runs/'+encodeURIComponent(c.getAttribute('data-run'))+'/'+act}
document.addEventListener('click',function(e){var c=e.target.closest('.fcard[data-run]');if(!c)return;
var sb=e.target.closest('[data-steer]');if(sb){var f=c.querySelector('[data-steer-form]');if(!f)return;var on=f.hidden;f.hidden=!on;sb.setAttribute('aria-expanded',String(on));if(on)f.querySelector('input').focus();return}
var b=e.target.closest('[data-run-act]');if(!b||b.disabled)return;var act=b.getAttribute('data-run-act');b.disabled=true;
vtSend('POST',url(c,act)).then(function(j){say(c,act==='stop'?'Stopped. It writes to '+(j.stopped||[]).join(', ')+' no more.':'Resumed. It may take '+(j.items||[]).join(', ')+' back.');setTimeout(function(){location.reload()},900)}).catch(function(x){say(c,x.message,true);b.disabled=false})});
document.addEventListener('submit',function(e){var f=e.target.closest('[data-steer-form]');if(!f)return;e.preventDefault();var c=f.closest('.fcard[data-run]'),i=f.querySelector('input'),go=f.querySelector('button');go.disabled=true;
vtSend('POST',url(c,'steer'),{text:i.value}).then(function(j){i.value='';f.hidden=true;say(c,'Sent as a note on '+j.key+'. It hears it on its next beat.')}).catch(function(x){say(c,x.message,true)}).finally(function(){go.disabled=false})})})();`;
