/**
 * One exception to a standard (VAN-3020): the line it departs from, why,
 * what stands in for the line while it holds, and when it ends; beside it
 * its term, who asked and who granted it, and what it covers. Its steward
 * renews it to a later day or ends it now, through the same text write an
 * agent sends.
 */
import { recordUrl } from '../decisions/read.ts';
import { calendarDay, dayOf } from '../day.ts';
import { escapeHtml } from './html.ts';
import { ico } from './icons.ts';
import { keyChip, nobody, pageHeader, personLine } from './grammar.ts';
import { bodyHtml } from './decisions-page.ts';
import { bindingChip } from './standard-page.ts';
import type { ExceptionModel } from './standard-data.ts';
import { WITHHELD } from '../standards/access.ts';

const DAY = 86_400_000;
const daysBetween = (a: string, b: string): number => Math.round((Date.parse(b) - Date.parse(a)) / DAY);

/** Where it stands, in words: in force with its end, asked for, ended, revoked. */
export function exceptionState(m: Pick<ExceptionModel, 'e' | 'inForce'>): { text: string; tone: string } {
  const e = m.e;
  if (m.inForce) return { text: `In force, ends ${calendarDay(e.ends!)}`, tone: 'warn' };
  if (e.state === 'granted') return { text: `Past its end, ${calendarDay(e.ends!)}`, tone: '' };
  if (e.state === 'requested') return { text: 'Asked for, waits on its steward', tone: 'info' };
  if (e.state === 'incomplete') return { text: 'Incomplete, its terms are not all there', tone: '' };
  if (e.state === 'ended') return { text: `Ended ${e.ends ? calendarDay(e.ends) : ''}`.trim(), tone: '' };
  return { text: 'Revoked', tone: 'bad' };
}

/** The term as a bar from the day it was granted to its end, with today on it. */
function term(m: ExceptionModel, today: string): string {
  const e = m.e;
  if (!e.ends) return '<p class="ex-none">No end day yet.</p>';
  const from = e.granted_at ? dayOf(e.granted_at) : dayOf(e.asked_at);
  const total = Math.max(1, daysBetween(from, e.ends));
  const gone = Math.min(total, Math.max(0, daysBetween(from, today)));
  const left = daysBetween(today, e.ends);
  const pct = Math.round((gone / total) * 100);
  return `<div class="ex-term"><div class="ex-track" role="img" aria-label="${escapeHtml(`${gone} of ${total} days gone`)}"><i style="width:${pct}%"></i></div><div class="ex-ends"><span>${escapeHtml(`${e.granted_at ? 'Granted' : 'Asked'} ${calendarDay(from)}`)}</span><span>${escapeHtml(`Ends ${calendarDay(e.ends)}`)}</span></div><p>${escapeHtml(m.inForce ? `${left} ${left === 1 ? 'day' : 'days'} left.` : left < 0 ? `It ended ${-left} ${left === -1 ? 'day' : 'days'} ago.` : 'It is not in force.')}</p></div>`;
}

export function exceptionHtml(m: ExceptionModel, today = dayOf()): string {
  const e = m.e;
  const state = exceptionState(m);
  const lineHref = m.lineWorkspace ? recordUrl(m.lineWorkspace, m.lineRef) : undefined;
  const title = m.position ? `An exception to: ${m.position.line.replace(/[.\s]+$/, '')}` : `An exception to ${m.lineRef}`;
  const head = pageHeader({ tile: { form: 'exception' }, title, sub: [`<span class="pill ${state.tone}">${escapeHtml(state.text)}</span>`, `Exception ${e.number}, covers ${escapeHtml(m.scopeTitle)}`, m.number ? `Bends line ${m.number} of the standard` : ''] });
  const line = m.position
    ? `<section aria-labelledby="ex-l"><h2 id="ex-l">It departs from</h2><div class="ex-line">${m.number ? `<span class="sd-n">${m.number}</span>` : ''}${bindingChip(m.position.binding)}<div class="sd-t"><p>${escapeHtml(m.position.line)}</p><div class="sd-meta">${keyChip(m.lineRef, lineHref)}<span>Binds ${escapeHtml(m.position.binds.join(', '))}</span></div></div></div></section>`
    : `<section aria-labelledby="ex-l"><h2 id="ex-l">It departs from</h2><p>${keyChip(m.lineRef, lineHref)}</p></section>`;
  const why = m.withheld ? `<section aria-labelledby="ex-w"><h2 id="ex-w">Why</h2><p>${escapeHtml(WITHHELD)}</p></section>` : `<section aria-labelledby="ex-w"><h2 id="ex-w">Why</h2>${bodyHtml(`exc-${e.number}`, e.reason, new Map())}</section>`;
  const guard = m.withheld ? '' : `<section aria-labelledby="ex-g"><h2 id="ex-g">Safeguard</h2><p>${escapeHtml(e.safeguard || 'None given.')}</p></section>`;
  const ends = e.ends ? `<section aria-labelledby="ex-e"><h2 id="ex-e">When it ends</h2><p>On <b>${escapeHtml(calendarDay(e.ends))}</b> it ends${m.number ? `, and line ${m.number} binds again` : ', and the line binds again'}. Its steward renews it before then to keep it.</p></section>` : '';
  const row = (label: string, value: string): string => `<dt>${label}</dt><dd>${value}</dd>`;
  const props = `<dl class="ex-props">${[
    row('Asked by', e.asked_by ? personLine(e.asked_by) : nobody()),
    row('Granted by', e.granted_by ? personLine(e.granted_by) : nobody()),
    row('Line', `${keyChip(m.lineRef, lineHref)}${m.number ? `<span>line ${m.number}</span>` : ''}`),
    row('Covers', escapeHtml(m.scopeTitle)),
    ...(m.records.length ? [row('Records', m.records.map((r) => keyChip(r)).join(' '))] : []),
    ...(e.things.length ? [row('Things', e.things.map((t) => `<code>${escapeHtml(t)}</code>`).join(' '))] : []),
  ].join('')}</dl>`;
  const activity = `<ol class="ex-feed">${[
    `<li>${e.asked_by ? personLine(e.asked_by) : nobody()}<span>asked for it, ${escapeHtml(calendarDay(dayOf(e.asked_at)))}</span></li>`,
    ...(e.granted_at && e.granted_by ? [`<li>${personLine(e.granted_by)}<span>granted it until ${escapeHtml(e.ends ? calendarDay(e.ends) : 'no end')}, ${escapeHtml(calendarDay(dayOf(e.granted_at)))}</span></li>`] : []),
    ...(e.closed_at ? [`<li><span>${escapeHtml(e.state === 'revoked' ? 'Revoked' : 'Ended')}, ${escapeHtml(calendarDay(dayOf(e.closed_at)))}</span></li>`] : []),
  ].join('')}</ol>`;
  const side = `<aside class="ex-side" aria-label="About this exception"><section><h2>Term</h2>${term(m, today)}</section>${props}<section><h2>Activity</h2>${activity}</section></aside>`;
  const acts = m.acts
    ? `<div class="ex-acts" data-exception="${e.number}" data-version="${escapeHtml(m.acts.version)}"><details class="ex-renew"><summary class="btn primary sm">${ico('clock', 14)}Renew</summary><form data-exception-renew><label for="ex-until">New last day</label><input class="field" id="ex-until" name="ends" type="date" min="${escapeHtml(e.ends && e.ends > today ? e.ends : today)}" required><button class="btn sm primary">Renew it</button></form></details>${m.inForce ? `<details class="ex-end"><summary class="btn sm">${ico('close', 14)}End now</summary><form data-exception-end><p>The line binds again at once. This cannot be undone; a new exception would be asked for again.</p><button class="btn sm">End it now</button></form></details>` : ''}<p class="work-error" role="alert" hidden></p><textarea hidden data-exception-text>${escapeHtml(m.acts.text)}</textarea></div>`
    : '';
  return `<div class="exception">${head}<div class="ex-body"><div class="ex-main">${line}${why}${guard}${ends}${acts}</div>${side}</div></div>`;
}

/** Renew sets a later last day and End now revokes it: each a write of the exception's text, as an agent's would be. */
export const EXCEPTION_SCRIPT = `(function(){var box=document.querySelector('[data-exception]');if(!box)return;var n=box.getAttribute('data-exception'),err=box.querySelector('.work-error'),text=box.querySelector('[data-exception-text]').value;
function send(next){vtSend('POST','/api/v1/text/write',{writes:[{address:'exceptions/'+n,text:next,base:box.getAttribute('data-version')}]}).then(function(j){var r=j.results&&j.results[0];if(r&&r.status!=='saved'&&r.status!=='unchanged')throw new Error(r.message);location.reload()}).catch(function(e){err.textContent=(e&&e.message)||'That did not land; try again.';err.hidden=false})}
box.addEventListener('submit',function(e){e.preventDefault();var f=e.target;if(f.hasAttribute('data-exception-renew')){var d=f.querySelector('[name=ends]').value;send(/^ends:/m.test(text)?text.replace(/^ends:.*$/m,'ends: '+d):text.replace(/^---\\n/,'---\\nends: '+d+'\\n'))}else if(f.hasAttribute('data-exception-end')){send(text.replace(/^state:.*$/m,'state: revoked'))}})})();`;
