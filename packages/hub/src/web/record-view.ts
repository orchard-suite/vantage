/**
 * One record's page (VAN-5010): its decision first, then why, then what
 * follows, with a rail beside it for its properties and the three ways it
 * connects: what it builds on, the work it drives, and what cites it. On a
 * phone the properties follow the title and the connections follow the
 * body. The Inbox's pane draws the same page.
 */
import type { KeyLinks } from '@vantage/model';
import type { AccessibleWorkspace } from '../authz.ts';
import type { Backlinks } from '../decisions/backlinks.ts';
import { recordUrl } from '../decisions/read.ts';
import { positionText } from '../decisions/text.ts';
import { STATUS_LABEL, type Decision, type DecisionStub } from '../decisions/types.ts';
import { calendarDay, shortDay } from '../day.ts';
import { splitDecision } from '../decisions/lead.ts';
import { escapeHtml } from './html.ts';
import { ico } from './icons.ts';
import { person, ring, seal } from './marks.ts';
import { bodyHtml, keyedHtml, rulingControls, tabHref, waitingWords, type RulingAs } from './decisions-page.ts';
import { acceptedText, historyHtml, commentsHtml, type RecordAround } from './record-page.ts';
import { itemUrl } from './work-views.ts';

/** One linked thing in the rail: its mark, its title, and its key under it. */
interface RailRow {
  readonly href: string;
  readonly mark: string;
  readonly key: string;
  readonly title: string;
  readonly note?: string;
}

/** How many rows a rail list shows before the rest fold. */
const RAIL_SHOWN = 5;

const railRow = (r: RailRow): string =>
  `<a class="rl-row" href="${escapeHtml(r.href)}">${r.mark}<span class="rl-t"><b>${escapeHtml(r.title)}</b><span><span class="ib-key">${escapeHtml(r.key)}</span>${r.note ? `<span>${escapeHtml(r.note)}</span>` : ''}</span></span></a>`;

/** A titled list of linked things, the first few shown and the rest a fold away; nothing when it is empty. */
function railList(id: string, title: string, rows: readonly RailRow[], extra = ''): string {
  if (!rows.length && !extra) return '';
  const shown = rows.slice(0, RAIL_SHOWN).map(railRow).join('');
  const rest = rows.length > RAIL_SHOWN ? `<details class="rl-more"><summary>Show ${rows.length - RAIL_SHOWN} more</summary>${rows.slice(RAIL_SHOWN).map(railRow).join('')}</details>` : '';
  return `<section class="rl-sec" aria-labelledby="${id}"><h2 id="${id}">${escapeHtml(title)}<span>${rows.length || ''}</span></h2>${shown}${rest}${extra}</section>`;
}

const stubRow = (ws: string, s: DecisionStub, note?: string): RailRow => ({ href: recordUrl(ws, s.ref), mark: seal(s.status), key: s.ref, title: s.title, ...(note ? { note } : {}) });

/** What the record stands on: what it supersedes and amends, the lines it inherits, and the records it names as related. */
function buildsOn(d: Decision): RailRow[] {
  const rows = [
    ...(d.supersedes ? [stubRow(d.workspace, d.supersedes, 'supersedes')] : []),
    ...d.amends.map((s) => stubRow(d.workspace, s, 'amends')),
    ...d.inherits.map((x) => stubRow(d.workspace, x.line, `inherits, ${x.stance}`)),
    ...d.related.map((s) => stubRow(d.workspace, s)),
  ];
  const seen = new Set<string>([d.ref]);
  return rows.filter((r) => !seen.has(r.key) && seen.add(r.key));
}

/** Who cites it: records that amend, refine, depart from, or name it, then the documents whose boxes and pages cite it. */
function citedBy(d: Decision, b: Backlinks): RailRow[] {
  const typed = [...d.amendedBy.map((s) => stubRow(d.workspace, s, 'amends it')), ...d.refinedBy.map((s) => stubRow(d.workspace, s, 'refines it')), ...d.departedBy.map((s) => stubRow(d.workspace, s, 'departs from it'))];
  const records = b.records.map((r): RailRow => ({ href: r.url, mark: seal(r.status), key: r.ref, title: r.title }));
  const docs = b.documents.map((x): RailRow => ({ href: x.url, mark: `<span class="rl-ico">${ico('diagram', 14)}</span>`, key: x.workspace, title: x.documentName, note: `${x.places.length} ${x.places.length === 1 ? 'place' : 'places'}` }));
  const seen = new Set<string>();
  return [...typed, ...records, ...docs].filter((r) => !seen.has(r.href) && seen.add(r.href));
}

/** The properties, one per line: what a reader asks about a record before reading it. */
function props(d: Decision): string {
  const row = (label: string, value: string): string => `<dt>${label}</dt><dd>${value}</dd>`;
  const people = (names: readonly string[]): string => names.map(person).join('');
  return `<dl class="rec-props">${[
    row('Status', `${seal(d.status)}${escapeHtml(STATUS_LABEL[d.status])}`),
    row('Category', escapeHtml(d.categoryName)),
    ...(d.decidedOn && d.status !== 'proposed' ? [row('Decided', `<time datetime="${escapeHtml(d.decidedOn)}">${escapeHtml(calendarDay(d.decidedOn))}</time>`)] : []),
    row('Updated', `<time datetime="${escapeHtml(d.updatedOn)}">${escapeHtml(calendarDay(d.updatedOn))}</time>`),
    ...(d.owner && d.status !== 'proposed' ? [row('Owner', people([d.owner]))] : []),
    ...(d.deciders.length && d.status !== 'proposed' ? [row('Decided by', people(d.deciders))] : []),
    ...(d.waitsOn ? [] : d.status === 'proposed' && d.owner ? [row('Decides it', people([d.owner]))] : d.status === 'proposed' && d.deciders.length ? [row('Decides it', people(d.deciders))] : []),
    ...(d.authors.length ? [row(d.status === 'proposed' ? 'Proposed by' : 'Written by', people(d.authors))] : []),
    ...(d.accepted ? [row('Accepted by', `<span title="${escapeHtml(acceptedText(d.accepted))}">${d.accepted.by ? person(d.accepted.by) : '<span class="none">A person no longer on the hub</span>'}</span>${d.accepted.via ? `<span class="since">through ${escapeHtml(d.accepted.via)}</span>` : ''}`)] : []),
    ...(d.waitsOn ? [row('Waits on', d.waitsOn.rulers.length ? people(d.waitsOn.rulers) : '<span class="none">Nobody: an admin must name a ruler</span>')] : []),
    ...(d.waitsOn && d.waitsOn.needs > 1 ? [row('Approvals', escapeHtml(`${d.waitsOn.approvals.length} of ${d.waitsOn.needs}${d.waitsOn.approvals.length ? `: ${d.waitsOn.approvals.map((a) => (a.for ? `${a.by} for ${a.for}` : a.by)).join(', ')}` : ''}`))] : []),
    ...(d.position ? [row('Position', escapeHtml(positionText(d.position)))] : []),
    row('Cite as', `<button class="cite" type="button" data-copy="${escapeHtml(d.ref)}" aria-label="Copy ${escapeHtml(d.ref)}" title="${escapeHtml(d.machineRef)}">${escapeHtml(d.ref)}${ico('copy', 13)}</button>${d.aliases.length ? `<span class="rl-was">was ${escapeHtml(d.aliases.join(', '))}</span>` : ''}`),
  ].join('')}</dl>`;
}

/** The line under the title that says where the record stands when it no longer simply holds, or asks the reader to rule. */
function banner(d: Decision, ruling: RulingAs): string {
  if (d.status === 'superseded' && d.supersededBy) return `<div class="banner warn">${ico('error')}<span>Superseded by <a href="${escapeHtml(recordUrl(d.workspace, d.supersededBy.ref))}">${escapeHtml(`${d.supersededBy.ref} ${d.supersededBy.title}`)}</a>. This record keeps the reasons it had.</span></div>`;
  if (d.status === 'deprecated') return `<div class="banner"><span>Deprecated: this decision no longer applies.</span></div>`;
  if (d.status === 'declined') return `<div class="banner"><span>Declined: its decision makers turned this proposal down. It keeps its reasons, and its history says why.</span></div>`;
  if (d.status === 'accepted' && d.revision) return revisionBanner(d, ruling);
  if (d.status !== 'proposed' && !d.promotion) return '';
  if (ruling === 'admin') return `<div class="work-actions dec-rule rec-rule" aria-label="Rule for the owner"><p>${escapeHtml(`It waits on ${d.promotion?.owner ?? (d.waitsOn?.rulers.length ? d.waitsOn.rulers.join(', ') : (d.owner ?? 'its decision makers'))}. As an admin you may ${d.promotion ? `accept or decline its move to ${d.promotion.to}` : 'accept or decline it'} for them; its history will say an admin did.`)}</p>${rulingControls(d.ref, true)}</div>`;
  if (ruling && d.status === 'accepted' && d.promotion) return `<div class="work-actions dec-rule rec-rule" aria-label="Rule on this move"><p>This record asks to move to ${escapeHtml(d.promotion.to)} under your authority. Accept moves it, and it binds from your scope; decline leaves it where it stands.</p>${rulingControls(d.ref)}</div>`;
  if (ruling) {
    const changes = [...d.amends.map((a) => `amends ${a.ref}`), ...(d.supersedes ? [`supersedes ${d.supersedes.ref}`] : [])].join(', ');
    const many = d.waitsOn && d.waitsOn.needs > 1 ? ` It needs ${d.waitsOn.needs} rulers to accept this revision; ${d.waitsOn.approvals.length} ${d.waitsOn.approvals.length === 1 ? 'has' : 'have'}.` : '';
    return `<div class="work-actions dec-rule rec-rule" aria-label="Rule on this record"><p><b>You decide this record.</b>${escapeHtml(`${changes ? ` It ${changes}.` : ''}${many}`)}</p>${rulingControls(d.ref)}</div>`;
  }
  if (d.promotion) return `<div class="banner"><span>${escapeHtml(`Moving to ${d.promotion.to}: it waits for its new owner, ${d.promotion.owner}, to accept the move. It stands where it is until then.`)}</span></div>`;
  return `<div class="banner"><span>${escapeHtml(waitingWords(d))}</span></div>`;
}

/** A pending revision of the accepted record (VAN-3087): who proposed it and why, its diff, and the ruling for a ruler; the record below is still the one in force. */
function revisionBanner(d: Decision, ruling: RulingAs): string {
  const r = d.revision!;
  const who = `${r.by ?? 'Someone no longer on the hub'}${r.via ? ` through ${r.via}` : ''}`;
  const diff = `<pre class="rec-rev" aria-label="What the revision changes">${r.diff.map((l) => (l.startsWith('+ ') ? `<span class="add">${escapeHtml(l)}</span>` : l.startsWith('- ') ? `<span class="del">${escapeHtml(l)}</span>` : `${escapeHtml(l)}\n`)).join('')}</pre>`;
  const said = `${who} proposes a revision of ${r.fields.join(', ')}: ${r.why}.${r.stale ? ' The record changed since, so it cannot be accepted as it stands.' : ''}`;
  if (ruling) return `<div class="work-actions dec-rule rec-rule" aria-label="Rule on this revision"><p><b>You decide this revision.</b> ${escapeHtml(`${said} Accept applies it to this record in place; decline leaves the record as it stands.${ruling === 'admin' ? ' As an admin you rule for its rulers; its history will say an admin did.' : ''}`)}</p>${diff}${rulingControls(d.ref, ruling === 'admin')}</div>`;
  return `<div class="banner"><span>${escapeHtml(`${said} It waits on ${d.waitsOn?.rulers.join(', ') || 'its rulers'}. The record below stands as accepted until then.`)}</span>${diff}</div>`;
}

/** The page body of one record; `ruling` says the reader is a person it waits on, and `around` is what the hub keeps beside it. The route wraps it in the app frame. */
export function decisionBody(d: Decision, ws: AccessibleWorkspace, wsName: string, links: KeyLinks, cited: Backlinks, ruling: RulingAs = false, around?: RecordAround): string {
  const { lead, rest } = splitDecision(d.decision);
  const crumbs = `<nav class="crumbs" aria-label="Breadcrumb"><a href="/w/${encodeURIComponent(ws.slug)}">${escapeHtml(wsName)}</a>${ico('right', 12)}<a href="${escapeHtml(tabHref(ws, { registry: d.registry }))}">${escapeHtml(d.registry)} records</a>${ico('right', 12)}<span aria-current="page">${escapeHtml(d.ref)}</span></nav>`;
  const alts = d.alternatives.length ? `<h2>Alternatives considered</h2>${d.alternatives.map((a) => `<div class="dec-alt"><h3>${escapeHtml(a.option)}</h3>${bodyHtml(`${d.id}-alt`, a.rejected, links)}</div>`).join('')}` : '';
  // The lead heads the page, so the decision's body starts after it: the page says it once.
  const decision = rest.trim() || !lead ? `<section class="dec-body rec-body rec-decision" aria-labelledby="rec-d"><h2 id="rec-d">Decision</h2>${bodyHtml(`${d.id}-d`, lead ? rest : d.decision, links)}</section>` : '';
  const body = `<article class="dec-body rec-body"><h2>Context</h2>${bodyHtml(`${d.id}-c`, d.context, links)}<h2>Consequences</h2>${bodyHtml(`${d.id}-q`, d.consequences, links)}${alts}</article>`;
  const on = buildsOn(d);
  const by = citedBy(d, cited);
  const work = (around?.items ?? []).map((i): RailRow => ({ href: itemUrl(i.workspace, i.key), mark: ring(i.class), key: i.key, title: i.title, note: i.stateText }));
  const governs = d.governs.map((g): RailRow => ({ href: `/w/${encodeURIComponent(g.workspace)}/${encodeURIComponent(g.document)}${g.view ? `#${encodeURIComponent(g.view)}` : ''}`, mark: `<span class="rl-ico">${ico('diagram', 14)}</span>`, key: g.box ? `box ${g.box}` : `view ${g.view ?? ''}`, title: g.documentName }));
  const hidden = cited.hidden ? `<p class="rl-hidden">${cited.hidden} more in places you cannot open.</p>` : '';
  const connections = `<div class="rec-links">${railList('rl-on', 'Builds on', on)}${railList('rl-work', 'Work it drives', work)}${railList('rl-gov', 'Governs', governs)}${railList('rl-by', 'Cited by', by, hidden) || `<section class="rl-sec"><h2>Cited by</h2><p class="rl-none">Nothing cites it yet.</p></section>`}</div>`;
  const jumps = [['rl-on', 'Builds on', on.length], ['rl-work', 'Work it drives', work.length], ['rl-by', 'Cited by', by.length]] as const;
  const shown = jumps.filter(([, , n]) => n);
  const jumpNav = shown.length ? `<nav class="rec-jumps" aria-label="What it connects to">${shown.map(([id, label, n]) => `<a href="#${id}">${escapeHtml(label)}<span>${n}</span></a>`).join('')}</nav>` : '';
  const head = `<header class="rec-head">${crumbs}<p class="rec-kick">${seal(d.status)}<span class="ib-key">${escapeHtml(d.ref)}</span><span>${escapeHtml(d.status === 'proposed' ? `Proposed, updated ${shortDay(d.updatedOn)}` : d.decidedOn ? `${STATUS_LABEL[d.status]}, decided ${calendarDay(d.decidedOn)}` : STATUS_LABEL[d.status])}</span><span>${escapeHtml(d.categoryName)}</span></p><h1>${escapeHtml(d.title)}</h1>${lead ? `<p class="rec-lead">${keyedHtml(lead, links)}</p>` : ''}${jumpNav}</header>`;
  const after = around ? `<section class="rec-around">${historyHtml(around.revisions)}${commentsHtml(around)}</section>` : '';
  return `<div class="rec">${head}${banner(d, ruling)}<aside class="rec-rail" aria-label="About this record">${props(d)}${connections}</aside>${decision}${body}${after}</div>`;
}
