/**
 * The Desk's jobs section (VAN-5022): the reader's job runs since they last
 * looked, each with how it ended and what it made, and each move a job made
 * for them with Undo and Dismiss. It sits at the top of the Floor column
 * and is not drawn at all when there is nothing to show.
 */
import type { Act, DeskRun } from '../desk/acts.ts';
import { ageOf } from '../desk/queue.ts';
import { escapeHtml } from './html.ts';
import { ico } from './icons.ts';

export interface DeskJobs {
  readonly runs: readonly DeskRun[];
  readonly acts: readonly Act[];
}

/** How a run's state reads to a person. */
function stateWord(state: string): { word: string; tone: string } {
  const s = state.toLowerCase();
  if (s === 'done' || s === 'succeeded' || s === 'completed') return { word: 'Done', tone: 'ok' };
  if (s === 'failed' || s === 'error') return { word: 'Failed', tone: 'bad' };
  if (s === 'refused') return { word: 'Not run', tone: 'bad' };
  if (s === 'held') return { word: 'Held back', tone: 'warn' };
  if (s === 'sent' || s === 'queued') return { word: 'Sent', tone: '' };
  return { word: 'Running', tone: 'info' };
}

function runRow(r: DeskRun, now: number): string {
  const s = stateWord(r.state);
  const made = r.made.map((m) => `<a class="link" href="${escapeHtml(m.href)}">${escapeHtml(m.title)}</a>`).join('');
  const moved = r.moved ? `<span class="dj-n">${r.moved} ${r.moved === 1 ? 'move' : 'moves'}</span>` : '';
  const report = r.report ? `<a class="link" href="${escapeHtml(r.report)}">Report</a>` : '';
  return `<li class="dj-run"><span class="dj-top"><b>${escapeHtml(r.template)}</b><span class="pill${s.tone ? ` ${s.tone}` : ''}">${s.word}</span><time datetime="${r.at.toISOString()}">${escapeHtml(ageOf(r.at.toISOString(), now))}</time></span>${made || moved || report ? `<span class="dj-made">${made}${moved}${report}</span>` : ''}</li>`;
}

function actRow(a: Act, now: number): string {
  const undo = a.undo ? `<button type="button" class="btn sm" data-job-act="/api/v1/desk/acts/${encodeURIComponent(a.id)}/undo">Undo</button>` : '';
  return `<li class="dj-act"><span class="dj-top"><a class="link" href="${escapeHtml(a.href)}">${escapeHtml(a.title)}</a><time datetime="${a.at.toISOString()}">${escapeHtml(ageOf(a.at.toISOString(), now))}</time></span><span class="dj-by">${escapeHtml(a.template)}</span><span class="dj-acts">${undo}<button type="button" class="btn sm ghost" data-job-act="/api/v1/desk/acts/${encodeURIComponent(a.id)}/dismiss">Dismiss</button></span></li>`;
}

export function jobsSection(j: DeskJobs, now: number): string {
  if (!j.runs.length && !j.acts.length) return '';
  const acts = j.acts.length ? `<h3 class="df-sub">Done for you</h3><ul class="dj-list">${j.acts.map((a) => actRow(a, now)).join('')}</ul>` : '';
  const runs = j.runs.length ? `<h3 class="df-sub">Runs since you last looked</h3><ul class="dj-list">${j.runs.map((r) => runRow(r, now)).join('')}</ul><button type="button" class="btn sm ghost dj-seen" data-job-act="/api/v1/desk/look">Mark seen</button>` : '';
  return `<section class="dj" aria-labelledby="dj-h"><header class="df-head">${ico('clock', 16)}<h2 id="dj-h">Your jobs</h2></header>${acts}${runs}</section>`;
}

/** An act's button sends its call once; its row leaves, and the section goes with its last row. */
export const DESK_JOBS_SCRIPT = `(function(){document.addEventListener('click',function(e){var b=e.target.closest&&e.target.closest('[data-job-act]');if(!b)return;b.disabled=true;vtSend('POST',b.getAttribute('data-job-act'),{}).then(function(){var row=b.closest('li');if(!row){location.reload();return}var list=row.parentNode;row.remove();if(!list.children.length)location.reload()}).catch(function(x){b.disabled=false;vtSay(x.message||'That did not work.')})})})();`;
