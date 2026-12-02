/**
 * The page of one tracked item, in the record page's shape (VAN-5010): the
 * work on the left (what it waits on, where its commits went, what the work
 * is, its parts and links, notes, files, and history) and a rail beside it
 * for where it stands, who answers for it and works it, its fields, when it
 * should be done, and the moves open to the reader. On a phone the rail
 * follows the title. Dates and times read on the estate's clock. The page
 * offers only the moves the gate opens to the reader, and every button
 * calls the same verbs the API and the agents call.
 */
import type { AccessibleWorkspace } from '../authz.ts';
import type { BaseKind, KeyLinks } from '@vantage/model';
import { trackerMark, trackerName } from './mirror-view.ts';
import { escapeHtml } from './html.ts';
import { ico } from './icons.ts';
import { bodyHtml, keyedHtml } from './decisions-page.ts';
import type { Card } from '../tracking/read.ts';
import type { MoveOption } from '../tracking/gate.ts';
import type { Outlook, Waited } from '../forecast/read.ts';
import { spanText } from '../tracking/dates.ts';
import { rollupText } from '../tracking/milestone.ts';
import { dueText } from '../tracking/due.ts';
import { proposalSection } from './proposal-view.ts';
import { goalSection, type Reading } from './goal-view.ts';
import { standingSection, type Barred, type EvidenceRow } from './work-evidence.ts';
import { dayText, whenText } from '../day.ts';
import { historyLine, named, person, ring } from './marks.ts';
import { agentFace } from './grammar.ts';
import { writerFace } from './writer.ts';
import { itemCrumbs, linksSection, partsSection, planHref, setsDateHtml } from './item-tree.ts';
import type { Related } from '../tracking/related.ts';
import { AGENT_LABELS } from './insight-view.ts';

export interface ItemPageModel {
  readonly card: Card;
  readonly body: string;
  readonly moves: readonly MoveOption[];
  readonly notes: readonly string[];
  readonly history: readonly string[];
  readonly files: readonly { id: string; name: string; size: number }[];
  /** Whether the reader writes the workspace: notes and holds are theirs to make. */
  readonly author: boolean;
  readonly held: boolean;
  /** Whether the reader watches it, to hear about it without holding it. */
  readonly watching: boolean;
  /** Where the kind's lifecycle is drawn; absent for one that follows the hub's shipped lifecycle. */
  readonly lifecycleUrl?: string | undefined;
  /** The shipped kind whose lifecycle it follows, when it draws none of its own. */
  readonly shipped?: BaseKind | undefined;
  /** For a proposal: whether a move to its accepted state is open to the reader. */
  readonly accepts?: boolean;
  /** What each key the page names opens, for the reader (VAN-0005). */
  readonly keys: KeyLinks;
  /** The releases, branches, and deployments that carried its commits (VAN-3059). */
  readonly evidence?: readonly EvidenceRow[];
  /** Approvals the reader's role would open that VAN-2013 bars, with why. */
  readonly barred?: readonly Barred[];
  /** How its kind flows. */
  readonly flowUrl?: string | undefined;
  /** The kinds its kind takes as parts; a person who writes it adds one of these. */
  readonly partKinds: readonly string[];
  /** Who an agent's live claim is for, when the reader may stop its run: `me`, or that person's address for an author (VAN-3080). */
  readonly stops?: string | undefined;
  /** Its scope as a person says it, from the scope tree: "Payments, a team". */
  readonly scopeText?: string | undefined;
  /** For an insight: the line that says what to do, the evidence, and its acts; what is for agents stays out (insight-view.ts). */
  readonly insight?: { readonly lead: string; readonly rest: string; readonly acts: string } | undefined;
  /** For a goal: its measures, for its chart (VAN-3085). */
  readonly readings?: readonly Reading[] | undefined;
}

const STANDS: Record<Card['class'], string> = { 'not-started': 'has not started', 'in-progress': 'is under way', done: 'is done', parked: 'is parked' };

/** Whether an item the forecast waits on keeps this one from finishing: it has not started, or it is parked. */
const blocks = (w: Waited): boolean => w.class === 'not-started' || w.class === 'parked';

const list = (parts: readonly string[]): string => (parts.length < 3 ? parts.join(' and ') : `${parts.slice(0, -1).join(', ')}, and ${parts[parts.length - 1]}`);

const waitedHtml = (w: Waited, keys: KeyLinks): string => (w.title ? `${keyedHtml(w.key, keys)}, ${escapeHtml(w.title.replace(/`/g, '').replace(/[.\s]+$/, ''))},` : escapeHtml(w.key));

/** A warning when the forecast waits on work that has not started: this item cannot finish before it. */
function waitWarning(c: Card, keys: KeyLinks): string {
  const blockers = (c.outlook?.waits ?? []).filter(blocks);
  if (!blockers.length) return '';
  const each = blockers.map((w) => `${waitedHtml(w, keys)} ${STANDS[w.class!]}`);
  const first = c.class === 'in-progress' ? 'This work is under way, but it cannot finish before ' : 'It cannot finish before ';
  return `<div class="item-wait" role="note"><b>Waits on ${list(blockers.map((w) => keyedHtml(w.key, keys)))}</b>${list(each)}. ${first}${blockers.length > 1 ? 'they do' : 'that does'}.</div>`;
}

/** When it should be done: the forecast's two dates, where they come from, and what they count from. A forecast from its parts links to them and names the one that sets the date. */
function whenSection(o: Outlook, keys: KeyLinks, r: Related): string {
  const open = o.waits.filter((w) => w.class !== 'done');
  const after = open.length ? ` Counted from when ${list(open.map((w) => keyedHtml(w.key, keys)))} ${open.length > 1 ? 'finish' : 'finishes'}.` : '';
  const basis = o.fromParts ? escapeHtml(named(o.basis)).replace(/(\d+ open parts?)/, '<a href="#parts">$1</a>') + setsDateHtml(r) : escapeHtml(named(o.basis));
  return `<section class="rl-sec item-when" aria-labelledby="w-when"><h2 id="w-when">When it should be done</h2><div class="tiles">${o.p50 === o.p85 ? `<div><small>Almost surely by</small><strong>${escapeHtml(dayText(o.p50))}</strong></div>` : `<div><small>Likely by</small><strong>${escapeHtml(dayText(o.p50))}</strong></div><div><small>Almost surely by</small><strong>${escapeHtml(dayText(o.p85))}</strong></div>`}</div><p>${basis}${after}</p></section>`;
}

/** A scope the tree does not name, as a person says it: "program:shop" is "shop, a program". */
const scopeWords = (scope: string): string => scope.replace(/^([a-z-]+):(.+)$/, (_, kind: string, name: string) => `${name}, a ${kind}`);

/** What else the owner is to the item, as tags beside their name, so the rail names them once. */
function ownerAlso(c: Card): string {
  const also = [...(c.holders.length === 1 && c.holders[0] === c.owner ? ['Holder'] : []), ...(c.asker && c.asker === c.owner ? ['Asker'] : [])];
  return also.map((a) => `<span class="role">${a}</span>`).join('');
}

/** A move as one button; a move that needs a note opens its note first. */
function moveHtml(api: string, o: MoveOption): string {
  const label = `<span title="Moves it to ${escapeHtml(o.toText)}">${escapeHtml(o.label.charAt(0).toUpperCase() + o.label.slice(1))}</span>`;
  const primary = o.to === 'done' ? ' primary' : '';
  if (!o.needs.includes('note')) return `<form class="work-move" data-api="${escapeHtml(api)}/move" data-to="${escapeHtml(o.to)}"><button class="btn sm${primary}">${label}</button></form>`;
  return `<details class="dec-decline item-mv"><summary class="btn sm${primary}">${label}</summary><form class="work-move" data-api="${escapeHtml(api)}/move" data-to="${escapeHtml(o.to)}"><input class="field" name="note" maxlength="4000" placeholder="Why: ${escapeHtml(o.label)}" aria-label="Note for ${escapeHtml(o.label)}" required><button class="btn sm${primary}">${escapeHtml(`${o.label.charAt(0).toUpperCase()}${o.label.slice(1)}`)}, with this note</button></form></details>`;
}

/** A label's name as a heading: its first letter up. */
const labelName = (name: string): string => name.charAt(0).toUpperCase() + name.slice(1);

/** The page body of one item; the route wraps it in the app frame. */
export function itemBody(ws: AccessibleWorkspace | undefined, wsName: string, m: ItemPageModel): string {
  const c = m.card;
  const api = `/api/v1/items/${encodeURIComponent(c.key)}`;
  const crumbs = ws ? itemCrumbs(ws, wsName, c.kind, c.key, c.related) : '';
  // Its own plan when it has parts, and its parent's, where it sits among its siblings.
  const parent = c.related.chain[c.related.chain.length - 1];
  const plan = `${ws && c.related.partsTotal ? `<a href="${escapeHtml(planHref(ws.slug, c.key))}">Open in plan</a>` : ''}${parent ? `<a href="${escapeHtml(planHref(parent.workspace, parent.key))}">Open ${escapeHtml(parent.key)}'s plan</a>` : ''}`;
  const flow = m.flowUrl ? `<a href="${escapeHtml(m.flowUrl)}">How ${escapeHtml(c.kindName)} flows</a>` : m.lifecycleUrl ? `<a href="${escapeHtml(m.lifecycleUrl)}">How ${escapeHtml(c.kindName)} moves</a>` : `<span>follows the hub's ${escapeHtml((m.shipped ?? 'work-item').replace('-', ' '))} lifecycle</span>`;
  const source = c.source ? `<span>${trackerMark(c.source.tracker, `${c.source.live ? 'Mirrored from' : 'Came from'} ${trackerName(c.source.tracker)} ${c.source.ticket}`)} <a class="link" href="${escapeHtml(c.source.url)}">${escapeHtml(c.source.ticket)}</a></span>` : '';
  const head = `<header class="rec-head item-head">${crumbs}<p class="rec-kick">${ring(c.class)}<span class="ib-key">${escapeHtml(c.key)}</span><span>${escapeHtml(c.kindName)}</span>${source}</p><h1>${escapeHtml(c.title)}</h1><div class="ws-meta">${flow}${plan}</div></header>`;
  const row = (label: string, value: string): string => `<dt>${label}</dt><dd>${value}</dd>`;
  const people = (names: readonly string[]): string => names.map(person).join('');
  const props = [
    row('Status', `${ring(c.class)}<b>${escapeHtml(c.stateText)}</b><span class="since">since ${escapeHtml(dayText(c.since))}</span>`),
    row('Owner', c.owner ? `${people([c.owner])}${ownerAlso(c)}` : '<span class="none">Nobody</span>'),
    ...(c.holders.some((h) => h !== c.owner) ? [row('Held by', people(c.holders))] : []),
    // A run whose bridge beats works it now; one with no bridge holds it until its claim runs out (VAN-3080).
    ...(c.working ? [row('Working', `${agentFace(c.working.by, !!c.working.seen)}<span>${escapeHtml(c.working.seen ? `${c.working.by}, working now` : `${c.working.by}, until ${whenText(c.working.until)}`)}</span>`)] : []),
    ...(c.resume ? [row('Working', `${agentFace(c.resume.agent, false)}<span>${escapeHtml(`Stopped before it finished; held for ${c.resume.agent} to resume until ${whenText(c.resume.until)}`)}</span>`)] : []),
    ...(c.delegated ? [row('Delegated', escapeHtml(c.delegated))] : []),
    ...(c.due ? [row('Due', `${escapeHtml(dueText(c.due))}${c.due.overdue ? ' <span class="pill bad">Overdue</span>' : ''}`)] : []),
    ...Object.entries(c.labels).filter(([k]) => !(c.due && k === 'due') && !(m.insight && AGENT_LABELS.has(k))).map(([k, v]) => row(escapeHtml(labelName(k)), keyedHtml(String(v), m.keys))),
    ...(c.span ? [row('Span', escapeHtml(spanText(c.span)))] : []),
    ...(c.milestone ? [row('Milestone', escapeHtml(rollupText(c.milestone)))] : []),
    ...(c.exposure ? [row('Exposure', escapeHtml(c.exposure))] : []),
    // A milestone's forecast has no outlook yet: its line stays here.
    ...(c.forecast && !c.outlook ? [row('Forecast', keyedHtml(c.forecast, m.keys))] : []),
    ...(c.asker && c.asker !== c.owner ? [row('Asked by', people([c.asker]))] : []),
    ...(c.watchers.length ? [row('Watched by', people(c.watchers))] : []),
    ...(c.scope ? [row('Scope', escapeHtml(m.scopeText ?? scopeWords(c.scope)))] : []),
    ...(c.unreadable ? [row('Cannot read', escapeHtml(c.unreadable.join('; ')))] : []),
    // A mirrored item says where it is kept and where to change it, while its workspace mirrors (VAN-3076).
    ...(c.mirrored && c.source
      ? [row('Source', `${escapeHtml(trackerName(c.source.tracker))} <code>${escapeHtml(c.source.ticket)}</code>`), row('Read only in Vantage', 'Yes'), row('Edit at', `<a class="link" href="${escapeHtml(c.mirrored.editAt)}">Change it in ${escapeHtml(trackerName(c.source.tracker))}</a>`)]
      : c.ref ? [row("Owner's key", `<code>${escapeHtml(c.ref)}</code>`)] : []),
    ...(c.revision ? [row('Revision', `<code>${escapeHtml(c.revision)}</code>`)] : []),
  ];
  const holdBtn = m.author ? `<button role="menuitem" type="button" data-work="${escapeHtml(api)}/${m.held ? 'release' : 'hold'}">${m.held ? 'Let go of it' : 'Hold it'}</button>` : '';
  const watchBtn = `<button role="menuitem" type="button" data-work="${escapeHtml(api)}/${m.watching ? 'release' : 'hold'}" data-body='{"watch":true}' title="${m.watching ? 'Stop hearing about it' : 'Hear about its questions, answers, due dates, and lapsed runs without holding it'}">${m.watching ? 'Stop watching' : 'Watch'}</button>`;
  // An insight with acts of its own offers them in place of the plain dismiss.
  const moves = m.moves.filter((o) => !(m.insight?.acts && o.to === 'dismissed')).map((o) => moveHtml(api, o)).join('');
  // A person stops an agent's run by letting go of its claim for it (VAN-3080): the claim ends, and the run changes the item no more.
  const stopBtn = m.stops ? `<button class="btn sm" type="button" data-work="${escapeHtml(api)}/release" data-body="${escapeHtml(JSON.stringify({ person: m.stops }))}" title="End the claim; the run's next change to this item is refused">Stop this run</button>` : '';
  const more = `<details class="item-more"><summary class="btn sm" aria-label="More acts">${ico('more', 15)}</summary><div class="menu" role="menu">${holdBtn}${watchBtn}</div></details>`;
  const actions = `<section class="rl-sec work-actions item-acts" aria-label="Moves open to you">${moves || (m.insight?.acts ? '' : '<p class="rl-none">No move is open to you from here.</p>')}${stopBtn}${more}<p class="work-error" role="alert" hidden></p></section>`;
  const when = c.outlook ? whenSection(c.outlook, m.keys, c.related) : '';
  const rail = `<aside class="rec-rail" aria-label="About this item" data-live="rail"><dl class="rec-props">${props.join('')}</dl>${actions}${when}</aside>`;
  const noteForm = m.author ? `<form class="work-note item-say" data-api="${escapeHtml(api)}/notes"><label class="sr-only" for="work-note">Add a note</label><textarea class="field" id="work-note" name="text" rows="2" maxlength="4000" placeholder="Add a note" required></textarea><button class="btn sm">Add note</button></form>` : '';
  const notes = m.notes.map((n) => `<li class="note"><div class="dec-body">${bodyHtml(`${c.key}-n`, n, m.keys)}</div></li>`).join('');
  const files = m.files.length ? `<h2>Files</h2><ul class="dec-links">${m.files.map((f) => `<li><a href="${escapeHtml(api)}/files/${encodeURIComponent(f.id)}">${escapeHtml(f.name)}</a> <span class="caps">${f.size.toLocaleString('en-US')} bytes</span></li>`).join('')}</ul>` : '';
  // A link's line names its relation alone; a part-of link names the parent the page knows.
  const linkWords = (t: string): string => t.replace(/\blinked part of$/, parent ? `made it a part of ${parent.key}` : 'linked it as a part').replace(/\b(un)?linked (waits on|came from|relates|duplicates|decision|proof|box|view|toward|threatens|became|adds|changes|retires)$/, (_, un: string | undefined, rel: string) => `${un ? 'removed' : 'added'} a "${rel}" link`);
  const events = m.history.map((x) => { const h = historyLine(x); const face = writerFace(x.replace(/^\d{4}-\d\d-\d\d \d\d:\d\d(?: [A-Z]{2,5})? /, '')); return `<li>${h.at ? `<time>${escapeHtml(h.at)}</time>` : ''}<span class="item-said">${face}<span>${keyedHtml(linkWords(h.text), m.keys)}</span></span></li>`; }).join('');
  // One stream, as a person follows the work: what happened, the notes on it, and the note they add next.
  const activity = events || notes || noteForm ? `<h2>Activity</h2><ol class="item-history" data-live="history">${events}${notes}</ol>${noteForm}` : '';
  const body = m.insight
    ? `<section class="work-body rec-body ins-card" aria-label="What it found">${m.insight.lead ? `<p class="ins-lead">${keyedHtml(m.insight.lead, m.keys)}</p>` : ''}${m.insight.acts}${m.insight.rest ? bodyHtml(`${c.key}-b`, m.insight.rest, m.keys) : ''}</section>`
    : c.hasBody ? `<section class="work-body rec-body" aria-label="The work"><h2>About this work</h2>${m.body.trim() ? bodyHtml(`${c.key}-b`, m.body, m.keys) : '<p class="none">No description yet.</p>'}</section>` : '';
  const proposal = c.proposal ? `<article class="dec-body">${proposalSection(api, c.proposal, !!m.accepts)}</article>` : '';
  const standing = m.evidence?.length || m.barred?.length ? standingSection(m.evidence ?? [], m.barred ?? []) : '<div class="work-live" data-runs></div>';
  const goal = c.goal ? goalSection(c.key, c.goal, m.readings ?? [], m.author, c.related.workspace) : '';
  // A goal lists its children in its own section, with their weights; its Parts keep only the way to add one.
  const parts = c.goal ? { ...c.related, parts: [], partsTotal: 0, partsHidden: 0 } : c.related;
  const tree = `${goal}${partsSection(c.key, parts, m.author, m.partKinds)}${linksSection(c.related)}`;
  const talk = activity || files ? `<section class="rec-around item-talk">${files}${activity}</section>` : '';
  return `<div class="rec item">${head}${waitWarning(c, m.keys)}${rail}${standing}${proposal}${body}${tree}${talk}</div>`;
}
