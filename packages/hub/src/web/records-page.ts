/**
 * A space's records as one list (VAN-5017): the records that wait on the
 * reader first, with Accept and Decline in place, then every record under
 * its category, each with its seal, key, title, lead, day, and who decided
 * it. Status is a segmented control, category a menu, and the words a
 * filter that narrows as the reader types; every choice is in the address.
 */
import type { AccessibleWorkspace } from '../authz.ts';
import { recordUrl } from '../decisions/read.ts';
import { leadOf } from '../decisions/lead.ts';
import { STATUS_LABEL, type Decision, type DecisionStatus, type Registry } from '../decisions/types.ts';
import { calendarDay } from '../day.ts';
import { escapeHtml } from './html.ts';
import { ico } from './icons.ts';
import { seal } from './marks.ts';
import { nameOf } from './people.ts';
import { keyChip, menuButton, pageHeader, personFace, segmented } from './grammar.ts';
import { rowRuling } from './decisions-page.ts';
import { plural } from './library.ts';

export interface RecordsFilter {
  readonly status?: DecisionStatus;
  readonly category?: number;
  readonly q?: string;
}

export interface RecordsModel {
  readonly ws: AccessibleWorkspace;
  readonly registries: readonly Registry[];
  /** The registry shown; absent when the space holds none. */
  readonly current?: Registry;
  /** Every record of the current registry. */
  readonly all: readonly Decision[];
  /** The proposed records the reader may rule, by id. */
  readonly ruleable: ReadonlySet<string>;
  /** Each record in an open clash, with the records it clashes with, by citation. */
  readonly clashes: ReadonlyMap<string, readonly string[]>;
  readonly filter: RecordsFilter;
}

/** How many rows a category shows before the rest fold. */
const SHOWN = 6;

const href = (m: RecordsModel, f: { readonly [K in keyof RecordsFilter]?: RecordsFilter[K] | undefined } & { registry?: string }): string => {
  const p = new URLSearchParams();
  const reg = f.registry ?? m.current?.prefix;
  if (reg && m.registries.length > 1) p.set('registry', reg);
  if (f.status) p.set('status', f.status);
  if (f.category !== undefined) p.set('category', String(f.category));
  if (f.q) p.set('q', f.q);
  const s = p.toString();
  return `/w/${encodeURIComponent(m.ws.slug)}/records${s ? `?${s}` : ''}`;
};

/** Whether a record's words hold every word of the filter. */
export function matches(d: Decision, q: string | undefined): boolean {
  if (!q) return true;
  const text = `${d.ref} ${d.title} ${d.decision}`.toLowerCase();
  return q.toLowerCase().split(/\s+/).filter(Boolean).every((w) => text.includes(w));
}

/** Who decided it, as faces and first names; who it waits on while it is proposed. */
function deciders(d: Decision): string {
  const names = d.status === 'proposed' ? (d.waitsOn?.rulers.length ? d.waitsOn.rulers : d.owner ? [d.owner] : []) : d.deciders.length ? d.deciders : d.owner ? [d.owner] : [];
  if (!names.length) return '';
  const first = names.slice(0, 2).map((n) => nameOf(n).split(' ')[0]!).join(', ');
  return `<span class="rc-who">${names.slice(0, 3).map((n) => personFace(n, 'sm')).join('')}<span>${escapeHtml(first)}${names.length > 2 ? ` and ${names.length - 2} more` : ''}</span></span>`;
}

function row(m: RecordsModel, d: Decision, waits: boolean): string {
  const lead = d.status === 'superseded' || d.status === 'declined' ? '' : leadOf(d.decision);
  const clash = m.clashes.get(d.ref);
  const tags = [
    waits ? '<span class="pill warn">Proposed, waits on you</span>' : d.status === 'proposed' ? '<span class="pill">Proposed</span>' : '',
    d.status === 'superseded' && d.supersededBy ? `<span class="rc-tag">Superseded by ${keyChip(d.supersededBy.ref, recordUrl(d.workspace, d.supersededBy.ref))}</span>` : '',
    clash?.length ? `<span class="pill bad rc-clash">Clashes with ${clash.map((r) => keyChip(r, recordUrl(d.workspace, r))).join(' ')}</span>` : '',
    d.position ? `<span class="rc-tag">${escapeHtml(d.position.binding.toUpperCase())} line of the standard</span>` : '',
  ].filter(Boolean);
  const on = d.decidedOn ?? d.updatedOn;
  const gone = d.status === 'superseded' || d.status === 'deprecated' || d.status === 'declined';
  return `<div class="rc-row${gone ? ' gone' : ''}" data-words="${escapeHtml(`${d.ref} ${d.title} ${lead}`.toLowerCase())}">${seal(d.status)}${keyChip(d.ref, recordUrl(d.workspace, d.ref), { title: d.title, mark: { seal: d.status }, line: STATUS_LABEL[d.status] })}<div class="rc-t"><a href="${escapeHtml(recordUrl(d.workspace, d.ref))}">${escapeHtml(d.title)}</a>${lead ? `<p>${escapeHtml(lead)}</p>` : ''}${tags.length ? `<div class="rc-tags">${tags.join('')}</div>` : ''}</div><time datetime="${escapeHtml(on)}" title="${d.decidedOn ? 'Decided' : 'Last updated'}">${escapeHtml(calendarDay(on))}</time>${deciders(d)}</div>${waits ? rowRuling(d.ref) : ''}`;
}

export function recordsHtml(m: RecordsModel): string {
  const cur = m.current;
  const create = m.ws.role === 'author' && cur ? `<button type="button" class="btn primary sm" data-create data-create-as="record" data-create-space="${escapeHtml(m.ws.slug)}">${ico('plus', 14)}New record</button>` : '';
  if (!cur) return `<div class="records">${pageHeader({ tile: { form: 'records' }, title: 'Decision records' })}<p class="none-here"><b>No decision registry here yet.</b> An author makes one with <code>vantage_registries</code> or <code>POST /api/v1/workspaces/${escapeHtml(m.ws.slug)}/registries</code>.</p></div>`;
  const f = m.filter;
  const cats = cur.categories.filter((c) => m.all.some((d) => d.category === c.digit));
  const sub = [keyChip(cur.prefix, href(m, {})), escapeHtml(`${plural(m.all.length, 'record')} in ${plural(cats.length, 'category', 'categories')}`)];
  const switcher = m.registries.length > 1 ? menuButton({ label: cur.name, ariaLabel: 'Registry', align: 'left', items: m.registries.map((r) => ({ label: `${r.prefix} ${r.name}`, href: href(m, { registry: r.prefix }), checked: r.prefix === cur.prefix })) }) : '';
  const head = pageHeader({ tile: { form: 'records' }, title: m.registries.length > 1 ? cur.name : 'Decision records', sub, actions: create });
  const statuses = (['proposed', 'accepted', 'superseded', 'declined', 'deprecated'] as const).filter((s) => s === f.status || m.all.some((d) => d.status === s));
  const seg = segmented('Status', [{ label: `All ${m.all.length}`, href: href(m, { ...f, status: undefined }), pressed: !f.status }, ...statuses.map((s) => ({ label: `${STATUS_LABEL[s]} ${m.all.filter((d) => d.status === s).length}`, href: href(m, { ...f, status: s }), pressed: f.status === s }))]);
  const catMenu = cats.length > 1 ? menuButton({ label: 'Category: All', ariaLabel: 'Category', items: [{ label: 'Category: All', href: href(m, { ...f, category: undefined }), checked: f.category === undefined }, ...cats.map((c) => ({ label: `Category: ${c.name}`, href: href(m, { ...f, category: c.digit }), checked: f.category === c.digit }))] }) : '';
  const words = `<form class="rc-find" method="get" action="/w/${encodeURIComponent(m.ws.slug)}/records">${m.registries.length > 1 ? `<input type="hidden" name="registry" value="${escapeHtml(cur.prefix)}">` : ''}${f.status ? `<input type="hidden" name="status" value="${f.status}">` : ''}${f.category !== undefined ? `<input type="hidden" name="category" value="${f.category}">` : ''}<label class="sr-only" for="rc-q">Filter records by text</label>${ico('search', 14)}<input id="rc-q" name="q" type="search" placeholder="Filter by text" value="${escapeHtml(f.q ?? '')}" data-records-filter></form>`;
  const bar = `<div class="rc-bar">${switcher}${seg}<span class="sp"></span>${catMenu}${words}</div>`;
  const shown = m.all.filter((d) => (!f.status || d.status === f.status) && (f.category === undefined || d.category === f.category) && matches(d, f.q));
  const waiting = shown.filter((d) => m.ruleable.has(d.id));
  const rest = shown.filter((d) => !m.ruleable.has(d.id));
  const waits = waiting.length ? `<section class="rc-waits" aria-labelledby="rc-w"><h2 id="rc-w"><span class="rc-dot" aria-hidden="true"></span>Waits on you<span class="ct">${waiting.length === 1 ? 'You rule it' : `You rule these ${waiting.length}`}</span></h2>${waiting.map((d) => row(m, d, true)).join('')}</section>` : '';
  const groups = cur.categories
    .map((c) => ({ c, list: rest.filter((d) => d.category === c.digit) }))
    .filter((g) => g.list.length)
    .map((g) => {
      const more = g.list.length > SHOWN ? `<details class="rc-more"><summary class="btn sm">Show ${g.list.length - SHOWN} more in ${escapeHtml(g.c.name)}</summary>${g.list.slice(SHOWN).map((d) => row(m, d, false)).join('')}</details>` : '';
      return `<details class="rc-group" open><summary><span class="tw" aria-hidden="true">${ico('chevron', 12)}</span><span class="rc-digit">${g.c.digit}</span><b>${escapeHtml(g.c.name)}</b><span class="ct">${g.list.length}</span></summary>${g.list.slice(0, SHOWN).map((d) => row(m, d, false)).join('')}${more}</details>`;
    })
    .join('');
  const empty = !shown.length ? `<p class="none-here">${m.all.length ? 'No record matches this filter.' : `<b>${escapeHtml(cur.prefix)} has no records yet.</b> Agents write one with <code>vantage_write</code> to <code>${escapeHtml(cur.prefix)}</code>, or bring a repository's records in with <code>vantage_decision_import</code>.`}</p>` : '';
  return `<div class="records">${head}${bar}<div class="rc-list" data-records>${waits}${groups}</div>${empty}<p class="none-here" data-records-none hidden>No record on this page matches. Press Enter to search every field.</p></div>`;
}

/** Narrows the rows as the reader types, by the words each row carries; Enter asks the hub, which reads the whole record. */
export const RECORDS_SCRIPT = `(function(){var q=document.querySelector('[data-records-filter]'),list=document.querySelector('[data-records]'),none=document.querySelector('[data-records-none]');if(!q||!list)return;
q.addEventListener('input',function(){var w=q.value.trim().toLowerCase().split(/\\s+/).filter(Boolean),seen=0;list.querySelectorAll('.rc-row').forEach(function(r){var hide=w.some(function(x){return r.getAttribute('data-words').indexOf(x)<0});r.hidden=hide;if(!hide)seen++;var n=r.nextElementSibling;if(n&&n.classList.contains('dec-row-rule'))n.hidden=hide});list.querySelectorAll('.rc-more').forEach(function(d){if(w.length)d.open=true});if(none)none.hidden=seen>0||!w.length})})();`;
