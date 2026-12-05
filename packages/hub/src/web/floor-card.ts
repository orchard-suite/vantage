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
import { tookText } from '../tracking/took.ts';
import { agentName, money, runHref, runStatus, shortWhen } from '../floor/words.ts';

export { agentName, money, runHref, runStatus, shortWhen } from '../floor/words.ts';
import { escapeHtml } from './html.ts';
import { ico } from './icons.ts';
import { agentFace, keyChip } from './grammar.ts';




const first = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const timeTag = (at: string): string => `<time datetime="${escapeHtml(at)}" title="${escapeHtml(whenText(at))}">${escapeHtml(shortWhen(at))}</time>`;


/** What the run is doing or did last, as one line of HTML. */
function nowLine(r: FloorRun, itemHref: string | undefined): string {
  const s = r.stop;
  if (s) {
    const held = s.heldUntil ? ` It can pick it up again until ${timeTag(s.heldUntil)}.` : '';
    if (s.how === 'stopped') return `Stopped by <b>${escapeHtml(s.by ?? 'a person')}</b> at ${timeTag(s.at)}.${s.resumable ? ' Resume lets it pick the item up again.' : ' Its session has ended.'}`;
    if (s.how === 'lost') return `Stopped responding at ${timeTag(s.at)}. It picks up again when it comes back.${held}`;
    if (s.how === 'exited') return `Closed at ${timeTag(s.at)} before it finished.${held}`;
    return `Timed out at ${timeTag(s.at)} before it finished.${held}`;
  }
  if (r.asks) return `Paused on ${itemHref ? `<a href="${escapeHtml(itemHref)}">a question</a>` : 'a question'}.`;
  if (r.resumed) return 'Resumed.';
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
  const steer = steerable ? `<form class="steer" data-steer-form hidden><label class="sr-only" for="steer-${escapeHtml(r.id)}">Steer ${escapeHtml(label)}</label><input class="field" id="steer-${escapeHtml(r.id)}" name="text" maxlength="1000" autocomplete="off" placeholder="Message to the agent" required><button class="btn primary">Send</button></form>` : '';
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
vtSend('POST',url(c,act)).then(function(){say(c,act==='stop'?'Stopped.':'Resumed.');setTimeout(function(){location.reload()},900)}).catch(function(x){say(c,x.message,true);b.disabled=false})});
document.addEventListener('submit',function(e){var f=e.target.closest('[data-steer-form]');if(!f)return;e.preventDefault();var c=f.closest('.fcard[data-run]'),i=f.querySelector('input'),go=f.querySelector('button');go.disabled=true;
vtSend('POST',url(c,'steer'),{text:i.value}).then(function(){i.value='';f.hidden=true;say(c,'Sent. The agent sees it soon.')}).catch(function(x){say(c,x.message,true)}).finally(function(){go.disabled=false})})})();`;
