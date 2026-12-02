/**
 * One record's page as a case file (VAN-5017): the decision sentence large,
 * then why and what follows, with a side column for what it changes in
 * the standard, its relations as key chips, and who rules it. When it
 * waits on the reader, Accept and Decline with a note sit in a bar at the
 * foot of the page. On a phone the side column follows the body. The
 * Desk's peek draws the same page.
 */
import type { KeyLinks } from '@vantage/model';
import type { AccessibleWorkspace } from '../authz.ts';
import type { Backlinks } from '../decisions/backlinks.ts';
import { recordUrl } from '../decisions/read.ts';
import { STATUS_LABEL, type Decision, type DecisionStub } from '../decisions/types.ts';
import { calendarDay, shortDay } from '../day.ts';
import { splitDecision } from '../decisions/lead.ts';
import { escapeHtml } from './html.ts';
import { ico } from './icons.ts';
import { named, person, ring, seal } from './marks.ts';
import { bodyHtml, keyedHtml, rulingControls, statusPill, waitingWords, type RulingAs } from './decisions-page.ts';
import { keyChip, pageHeader } from './grammar.ts';
import { bindingChip } from './standard-page.ts';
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
  `<div class="cs-rel">${r.mark}${r.key.includes(' ') ? `<span class="key">${escapeHtml(r.key)}</span>` : keyChip(r.key, r.href, { title: r.title })}<span class="cs-relt"><a href="${escapeHtml(r.href)}">${escapeHtml(r.title)}</a>${r.note ? `<span>${escapeHtml(r.note)}</span>` : ''}</span></div>`;

/** A titled list of linked things, the first few shown and the rest a fold away; nothing when it is empty. */
function railList(id: string, title: string, rows: readonly RailRow[], extra = ''): string {
  if (!rows.length && !extra) return '';
  const shown = rows.slice(0, RAIL_SHOWN).map(railRow).join('');
  const rest = rows.length > RAIL_SHOWN ? `<details class="rl-more"><summary>Show ${rows.length - RAIL_SHOWN} more</summary>${rows.slice(RAIL_SHOWN).map(railRow).join('')}</details>` : '';
  return `<section class="cs-card" aria-labelledby="${id}"><h2 id="${id}">${escapeHtml(title)}<span>${rows.length || ''}</span></h2>${shown}${rest}${extra}</section>`;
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
    row('Cite as', `<button class="cite" type="button" data-copy="${escapeHtml(d.ref)}" aria-label="Copy ${escapeHtml(d.ref)}" title="${escapeHtml(d.machineRef)}">${escapeHtml(d.ref)}${ico('copy', 13)}</button>${d.aliases.length ? `<span class="rl-was">was ${escapeHtml(d.aliases.join(', '))}</span>` : ''}`),
  ].join('')}</dl>`;
}

/** The line under the title that says where the record stands when it no longer simply holds, or what it waits for when the reader does not rule it. */
function banner(d: Decision, ruling: RulingAs): string {
  if (d.status === 'superseded' && d.supersededBy) return `<div class="banner warn">${ico('error')}<span>Superseded by ${keyChip(d.supersededBy.ref, recordUrl(d.workspace, d.supersededBy.ref))} <a href="${escapeHtml(recordUrl(d.workspace, d.supersededBy.ref))}">${escapeHtml(d.supersededBy.title)}</a>. This record keeps the reasons it had.</span></div>`;
  if (d.status === 'deprecated') return `<div class="banner"><span>Deprecated: this decision no longer applies.</span></div>`;
  if (d.status === 'declined') return `<div class="banner"><span>Declined: its decision makers turned this proposal down. It keeps its reasons, and its history says why.</span></div>`;
  if (ruling) return '';
  if (d.status === 'accepted' && d.revision) return revisionBanner(d, false);
  if (d.status !== 'proposed' && !d.promotion) return '';
  if (d.promotion) return `<div class="banner"><span>${escapeHtml(`Moving to ${d.promotion.to}: it waits for its new owner, ${d.promotion.owner}, to accept the move. It stands where it is until then.`)}</span></div>`;
  return `<div class="banner"><span>${escapeHtml(waitingWords(d))}</span></div>`;
}

const COMMENT = `<a class="btn sm" href="#comments">${ico('chat', 14)}Comment</a>`;

/** The bar at the foot of the page when the record waits on the reader: what they rule, then Accept, Decline with a note, and Comment. */
function actBar(d: Decision, ruling: RulingAs): string {
  if (!ruling) return '';
  const bar = (what: string, forOwner = false): string => `<div class="work-actions dec-rule cs-acts" aria-label="Rule on ${escapeHtml(d.ref)}"><p>${what}</p><div class="cs-btns">${rulingControls(d.ref, forOwner)}${COMMENT}</div></div>`;
  if (d.status === 'accepted' && d.revision) return revisionBanner(d, ruling);
  if (ruling === 'admin') return bar(escapeHtml(`It waits on ${d.promotion?.owner ?? (d.waitsOn?.rulers.length ? d.waitsOn.rulers.join(', ') : (d.owner ?? 'its decision makers'))}. As an admin you may ${d.promotion ? `accept or decline its move to ${d.promotion.to}` : 'accept or decline it'} for them; its history will say an admin did.`), true);
  if (d.status === 'accepted' && d.promotion) return bar(`This record asks to move to ${escapeHtml(d.promotion.to)} under your authority. Accept moves it, and it binds from your scope; decline leaves it where it stands.`);
  const changes = [...d.amends.map((a) => `amends ${a.ref}`), ...(d.supersedes ? [`supersedes ${d.supersedes.ref}`] : [])].join(', ');
  const many = d.waitsOn && d.waitsOn.needs > 1 ? ` It needs ${d.waitsOn.needs} rulers to accept; ${d.waitsOn.approvals.length} ${d.waitsOn.approvals.length === 1 ? 'has' : 'have'}.` : '';
  return bar(`<b>You decide this record.</b>${escapeHtml(`${changes ? ` It ${changes}.` : ''}${many}`)}`);
}

/** A pending revision of the accepted record (VAN-3087): who proposed it and why, its diff, and the ruling for a ruler; the record below is still the one in force. */
function revisionBanner(d: Decision, ruling: RulingAs): string {
  const r = d.revision!;
  const who = `${r.by ?? 'Someone no longer on the hub'}${r.via ? ` through ${r.via}` : ''}`;
  const diff = `<pre class="rec-rev" aria-label="What the revision changes">${r.diff.map((l) => (l.startsWith('+ ') ? `<span class="add">${escapeHtml(l)}</span>` : l.startsWith('- ') ? `<span class="del">${escapeHtml(l)}</span>` : `${escapeHtml(l)}\n`)).join('')}</pre>`;
  const said = `${who} proposes a revision of ${r.fields.join(', ')}: ${r.why}.${r.stale ? ' The record changed since, so it cannot be accepted as it stands.' : ''}`;
  if (ruling) return `<div class="work-actions dec-rule cs-acts" aria-label="Rule on this revision"><p><b>You decide this revision.</b> ${escapeHtml(`${said} Accept applies it to this record in place; decline leaves the record as it stands.${ruling === 'admin' ? ' As an admin you rule for its rulers; its history will say an admin did.' : ''}`)}</p>${diff}<div class="cs-btns">${rulingControls(d.ref, ruling === 'admin')}${COMMENT}</div></div>`;
  return `<div class="banner"><span>${escapeHtml(`${said} It waits on ${d.waitsOn?.rulers.join(', ') || 'its rulers'}. The record below stands as accepted until then.`)}</span>${diff}</div>`;
}

/** Where it stands, as the pill under its title: a proposal that waits on the reader says so. */
function statusLine(d: Decision, ruling: RulingAs): string {
  if (d.status === 'proposed' && ruling) return '<span class="pill warn">Proposed, waits on you</span>';
  return statusPill(d.status);
}

/** What the record changes in the standard: the line it adds when accepted, or the line it holds now, who it binds, and the work it drives. */
function changesCard(d: Decision, standard: string, work: readonly RailRow[]): string {
  const x = d.position;
  if (!x && !work.length) return '';
  const title = d.status === 'proposed' ? 'What changes if you accept' : 'What it changes';
  const said = x ? (d.status === 'proposed' ? `A line joins <a href="${escapeHtml(standard)}">the standard</a>.` : d.status === 'accepted' ? `It holds a line in <a href="${escapeHtml(standard)}">the standard</a>.` : 'It held a line in the standard.') : '';
  const line = x ? `<div class="cs-line${d.status === 'proposed' ? ' add' : ''}">${bindingChip(x.binding)}<span>${escapeHtml(x.line)}</span></div><p class="cs-binds">Binds ${escapeHtml(x.binds.join(', '))}${x.locked ? ', locked against departures' : ''}</p>${d.reach ? `<p class="cs-binds">${escapeHtml(`It ${d.reach}.`)}</p>` : ''}` : '';
  const drives = work.length ? `<h3>Drives</h3>${work.map(railRow).join('')}` : '';
  return `<section class="cs-card" aria-labelledby="rl-ch"><h2 id="rl-ch">${title}</h2>${said ? `<p>${said}</p>` : ''}${line}${drives}</section>`;
}

/** The page body of one record; `ruling` says the reader is a person it waits on, and `around` is what the hub keeps beside it. The route wraps it in the app frame. */
export function decisionBody(d: Decision, ws: AccessibleWorkspace, links: KeyLinks, cited: Backlinks, ruling: RulingAs = false, around?: RecordAround): string {
  const { lead, rest } = splitDecision(d.decision);
  const alts = d.alternatives.length ? `<details class="cs-alts"><summary>${ico('chevron', 12)}<b>Alternatives considered</b><span>${d.alternatives.length} rejected</span></summary>${d.alternatives.map((a) => `<div class="dec-alt"><h3>${escapeHtml(a.option)}</h3>${bodyHtml(`${d.id}-alt`, a.rejected, links)}</div>`).join('')}</details>` : '';
  // The lead heads the body, so the decision's text starts after it: the page says it once.
  const quote = lead ? `<p class="rec-lead cs-lead">${keyedHtml(lead, links)}</p>` : '';
  const decision = rest.trim() || !lead ? `<h2>Decision</h2>${bodyHtml(`${d.id}-d`, lead ? rest : d.decision, links)}` : '';
  const body = `<article class="dec-body rec-body cs-paper">${quote}<h2>Context</h2>${bodyHtml(`${d.id}-c`, d.context, links)}${decision}<h2>Consequences</h2>${bodyHtml(`${d.id}-q`, d.consequences, links)}${alts}</article>`;
  const work = (around?.items ?? []).map((i): RailRow => ({ href: itemUrl(i.workspace, i.key), mark: ring(i.class), key: i.key, title: i.title, note: i.stateText }));
  const governs = d.governs.map((g): RailRow => ({ href: `/w/${encodeURIComponent(g.workspace)}/${encodeURIComponent(g.document)}${g.view ? `#${encodeURIComponent(g.view)}` : ''}`, mark: `<span class="rl-ico">${ico('diagram', 14)}</span>`, key: g.box ? `box ${g.box}` : `view ${g.view ?? ''}`, title: g.documentName }));
  const hidden = cited.hidden ? `<p class="rl-hidden">${cited.hidden} more in places you cannot open.</p>` : '';
  const standard = `/w/${encodeURIComponent(ws.slug)}/standard`;
  const relations = `${railList('rl-on', 'Relations', buildsOn(d))}${railList('rl-gov', 'Governs', governs)}${railList('rl-by', 'Cited by', citedBy(d, cited), hidden) || '<section class="cs-card"><h2>Cited by</h2><p class="rl-none">Nothing cites it yet.</p></section>'}`;
  const day = d.status === 'proposed' ? `Updated ${shortDay(d.updatedOn)}` : d.decidedOn ? `Decided ${calendarDay(d.decidedOn)}` : '';
  const rulers = d.status === 'proposed' && d.waitsOn ? escapeHtml(`Ruling: ${d.waitsOn.rulers.length ? d.waitsOn.rulers.map(named).join(', ') : 'nobody yet'}, ${d.waitsOn.approvals.length} of ${d.waitsOn.needs}`) : '';
  const head = pageHeader({ tile: { form: 'record', seal: d.status }, title: d.title, sub: [keyChip(d.ref, recordUrl(d.workspace, d.ref)), statusLine(d, ruling), escapeHtml(d.categoryName), escapeHtml(day), rulers] });
  const after = around ? `<section class="rec-around">${historyHtml(around.revisions)}${commentsHtml(around)}</section>` : '';
  const who = `<section class="cs-card" aria-label="Who rules it"><h2>Who rules it</h2>${props(d)}</section>`;
  return `<div class="case rec-case${ruling ? ' has-acts' : ''}">${head}${banner(d, ruling)}<div class="cs-body"><div class="cs-main">${body}${after}</div><aside class="cs-side" aria-label="About this record">${changesCard(d, standard, work)}${relations}${who}</aside></div>${actBar(d, ruling)}</div>`;
}
