/**
 * An item's criteria on its page (VAN-0007): each bullet of its Done when,
 * met with the evidence that met it, or open. A person who writes the
 * workspace ticks an open one with one piece of evidence, or opens a met
 * one again. The Desk's check shows the same list, read only.
 */
import { dayOf } from '../day.ts';
import { evidenceText, EVIDENCE_MAX, type Criterion } from '../tracking/criteria.ts';
import { escapeHtml } from './html.ts';
import { ico } from './icons.ts';

/** How many of a list are met, as a heading says it. */
export const metWords = (list: readonly Criterion[]): string => {
  const n = list.filter((c) => c.tick).length;
  return n === list.length ? `all ${n} met` : `${n} of ${list.length} met`;
};

/** One criterion: its mark, its words, and its evidence and day when met. */
export function criterionLi(c: Criterion, act = ''): string {
  const ev = c.tick ? `<span class="crit-ev">${escapeHtml(evidenceText(c.tick.evidence))}, ${escapeHtml(dayOf(c.tick.at))}</span>` : '<span class="crit-ev">open</span>';
  return `<li class="crit${c.tick ? ' met' : ''}"><span class="crit-mark" aria-hidden="true">${c.tick ? ico('check', 14) : ''}</span><span class="crit-t">${escapeHtml(c.text)}</span>${ev}${act}</li>`;
}

function tickForm(api: string, c: Criterion): string {
  const kinds = [['commit', 'Commit'], ['check', 'Check'], ['note', 'Note']].map(([v, t]) => `<option value="${v}">${t}</option>`).join('');
  return `<details class="crit-tick"><summary>Mark met</summary><form class="work-tick" data-api="${escapeHtml(api)}/ticks" data-n="${c.n}"><select class="field" name="kind" aria-label="What met it">${kinds}</select><input class="field" name="value" required maxlength="${EVIDENCE_MAX}" placeholder="The SHA, the check, or how" aria-label="The evidence"><button class="btn sm" type="submit">Met</button></form></details>`;
}

const reopen = (api: string, c: Criterion): string => `<button class="btn sm ghost" type="button" data-work="${escapeHtml(api)}/ticks" data-body="${escapeHtml(JSON.stringify({ criterion: c.n, open: true }))}" title="It is not met after all">Open again</button>`;

/** The Done when section of an item's page; `author` may tick and open again. */
export function criteriaSection(api: string, list: readonly Criterion[] | undefined, author: boolean): string {
  if (!list?.length) return '';
  const rows = list.map((c) => criterionLi(c, author ? (c.tick ? reopen(api, c) : tickForm(api, c)) : '')).join('');
  return `<section class="item-sec" id="criteria" aria-labelledby="w-criteria"><h2 id="w-criteria">Done when <span class="ct">${metWords(list)}</span></h2><ol class="crit-list">${rows}</ol><p class="work-error" role="alert" hidden></p></section>`;
}

export const CRITERIA_CSS = `
.crit-list{list-style:none;margin:0 0 10px;padding:0;border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel)}
.crit{display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;padding:8px 12px;border-top:1px solid var(--line)}
.crit:first-child{border-top:0}
.crit-mark{flex:none;display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;border:1px solid var(--line2);border-radius:var(--r-2xs);color:var(--ok-ink)}
.crit.met .crit-mark{border-color:var(--ok-line);background:var(--ok-bg)}
.crit-t{flex:1 1 260px;min-width:0}
.crit-ev{color:var(--muted);font-size:var(--fs-s);overflow-wrap:anywhere}
.crit-tick{flex-basis:100%}
.crit-tick summary{cursor:pointer;color:var(--muted);font-size:var(--fs-s)}
.work-tick{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-top:6px}
.work-tick .field{height:30px}
.work-tick [name=value]{flex:1;min-width:min(220px,100%)}
`;
