/**
 * The page of one tracked item. It reads top down as sentences a person
 * understands at a glance: where the item stands and who works it, what
 * it waits on, the moves open to the reader, where its commits went, when
 * it should be done, what the work is, and only then its fields, notes,
 * links, files, and history. Every sentence is worked out from what the
 * hub keeps; dates and times read on the estate's clock. The page offers
 * only the moves the gate opens to the reader, and every button calls the
 * same verbs the API and the agents call.
 */
import type { AccessibleWorkspace } from '../authz.ts';
import type { BaseKind, KeyLinks } from '@vantage/model';
import { trackerMark, trackerName } from './mirror-view.ts';
import { escapeHtml } from './html.ts';
import { bodyHtml, keyedHtml } from './decisions-page.ts';
import type { Card } from '../tracking/read.ts';
import type { MoveOption } from '../tracking/gate.ts';
import type { Outlook, Waited } from '../forecast/read.ts';
import { spanText } from '../tracking/dates.ts';
import { rollupText } from '../tracking/milestone.ts';
import { dueText } from '../tracking/due.ts';
import { proposalSection } from './proposal-view.ts';
import { standingSection, type Barred, type EvidenceRow } from './work-evidence.ts';
import { dayText, whenText } from '../day.ts';
import { itemCrumbs, linksSection, partsSection, planHref, setsDateHtml } from './item-tree.ts';
import type { Related } from '../tracking/related.ts';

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
}

const STANDS: Record<Card['class'], string> = { 'not-started': 'has not started', 'in-progress': 'is under way', done: 'is done', parked: 'is parked' };

/** Whether an item the forecast waits on keeps this one from finishing: it has not started, or it is parked. */
const blocks = (w: Waited): boolean => w.class === 'not-started' || w.class === 'parked';

const list = (parts: readonly string[]): string => (parts.length < 3 ? parts.join(' and ') : `${parts.slice(0, -1).join(', ')}, and ${parts[parts.length - 1]}`);

/** Where it stands, since when, and who answers for it and works it, in a sentence or two. */
function statusCard(c: Card): string {
  const owner = c.owner ? `${c.owner} owns it.` : 'Nobody owns it.';
  const holds = c.holders.length ? ` ${list(c.holders)} ${c.holders.length > 1 ? 'hold' : 'holds'} it.` : '';
  const working = c.working ? ` ${c.working.by} is working on it until ${whenText(c.working.until)}.` : '';
  return `<div class="item-status ${c.class}"><span class="dot" aria-hidden="true"></span><div><b>${escapeHtml(c.stateText)}</b> <span class="since">since ${escapeHtml(dayText(c.since))}</span><p>${escapeHtml(`${owner}${holds}${working}`)}</p></div></div>`;
}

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
  const basis = o.fromParts ? escapeHtml(o.basis).replace(/(\d+ open parts?)/, '<a href="#parts">$1</a>') + setsDateHtml(r) : escapeHtml(o.basis);
  return `<section class="item-sec item-when" aria-labelledby="w-when"><h2 id="w-when">When it should be done</h2><div class="tiles"><div><small>Likely by</small><strong>${escapeHtml(dayText(o.p50))}</strong></div><div><small>Almost surely by</small><strong>${escapeHtml(dayText(o.p85))}</strong></div></div><p>${basis}${after}</p></section>`;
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
  const head = `<header class="dec-head">${crumbs}<span class="ref">${escapeHtml(c.key)}${c.source ? ` ${trackerMark(c.source.tracker, `${c.source.live ? 'Mirrored from' : 'Came from'} ${trackerName(c.source.tracker)} ${c.source.ticket}`)} <a class="link" href="${escapeHtml(c.source.url)}">${escapeHtml(c.source.ticket)}</a>` : ''} · ${escapeHtml(c.kindName)}</span><h1>${escapeHtml(c.title)}</h1><div class="ws-meta">${flow}${plan}</div></header>`;
  const cell = (label: string, value: string): string => `<div><span class="caps">${label}</span><b>${value}</b></div>`;
  const meta = [
    cell('Asked by', escapeHtml(c.asker ?? 'Nobody')),
    cell('Owner', escapeHtml(c.owner ?? 'Nobody')),
    ...(c.delegated ? [cell('Delegated', escapeHtml(c.delegated))] : []),
    cell('Held by', escapeHtml(c.holders.join(', ') || 'Nobody')),
    ...(c.watchers.length ? [cell('Watched by', escapeHtml(c.watchers.join(', ')))] : []),
    ...(c.scope ? [cell('Scope', escapeHtml(c.scope))] : []),
    ...(c.due ? [cell('Due', `${escapeHtml(dueText(c.due))}${c.due.overdue ? ' <span class="pill bad">Overdue</span>' : ''}`)] : []),
    ...Object.entries(c.labels).filter(([k]) => !(c.due && k === 'due')).map(([k, v]) => cell(escapeHtml(labelName(k)), keyedHtml(String(v), m.keys))),
    ...(c.span ? [cell('Span', escapeHtml(spanText(c.span)))] : []),
    ...(c.milestone ? [cell('Milestone', escapeHtml(rollupText(c.milestone)))] : []),
    ...(c.exposure ? [cell('Exposure', escapeHtml(c.exposure))] : []),
    // A milestone's forecast has no outlook yet: its line stays here.
    ...(c.forecast && !c.outlook ? [cell('Forecast', keyedHtml(c.forecast, m.keys))] : []),
    ...(c.unreadable ? [cell('Cannot read', escapeHtml(c.unreadable.join('; ')))] : []),
    ...(c.ref ? [cell("Owner's key", `<code>${escapeHtml(c.ref)}</code>`)] : []),
    ...(c.revision ? [cell('Revision', `<code>${escapeHtml(c.revision)}</code>`)] : []),
  ];
  const moveButtons = m.moves.map((o) => {
    const needsNote = o.needs.includes('note');
    return `<form class="work-move" data-api="${escapeHtml(api)}/move" data-to="${escapeHtml(o.to)}">${needsNote ? `<input class="field" name="note" maxlength="4000" placeholder="Why: ${escapeHtml(o.label)}" aria-label="Note for ${escapeHtml(o.label)}" required>` : ''}<button class="btn sm${o.to === 'done' ? ' primary' : ''}">${escapeHtml(o.label)} → ${escapeHtml(o.toText)}</button></form>`;
  });
  const holdBtn = m.author ? `<button class="btn ghost sm" type="button" data-work="${escapeHtml(api)}/${m.held ? 'release' : 'hold'}">${m.held ? 'Let go of it' : 'Hold it'}</button>` : '';
  const watchBtn = `<button class="btn ghost sm" type="button" data-work="${escapeHtml(api)}/${m.watching ? 'release' : 'hold'}" data-body='{"watch":true}' title="${m.watching ? 'Stop hearing about it' : 'Hear about its questions, answers, due dates, and lapsed runs without holding it'}">${m.watching ? 'Stop watching' : 'Watch'}</button>`;
  const actions = `<div class="work-actions" aria-label="Moves open to you">${moveButtons.join('') || '<span class="none">No move is open to you from here.</span>'}${holdBtn}${watchBtn}<p class="work-error" role="alert" hidden></p></div>`;
  const noteForm = m.author ? `<form class="work-note" data-api="${escapeHtml(api)}/notes"><label class="sr-only" for="work-note">Add a note</label><textarea class="field" id="work-note" name="text" rows="3" maxlength="4000" placeholder="Add a note" required></textarea><button class="btn sm">Add note</button></form>` : '';
  const lines = (items: readonly string[], none: string): string => (items.length ? `<ul class="dec-links">${items.map((x) => `<li>${keyedHtml(x, m.keys)}</li>`).join('')}</ul>` : `<p class="none">${none}</p>`);
  const notes = m.notes.length ? m.notes.map((n) => `<div class="dec-alt">${bodyHtml(`${c.key}-n`, n, m.keys)}</div>`).join('') : '<p class="none">No notes yet.</p>';
  const files = m.files.length ? `<ul class="dec-links">${m.files.map((f) => `<li><a href="${escapeHtml(api)}/files/${encodeURIComponent(f.id)}">${escapeHtml(f.name)}</a> <span class="caps">${f.size.toLocaleString('en-US')} bytes</span></li>`).join('')}</ul>` : '<p class="none">No files.</p>';
  const body = c.hasBody ? `<h2>About this work</h2><section class="work-body" aria-label="The work">${m.body.trim() ? bodyHtml(`${c.key}-b`, m.body, m.keys) : '<p class="none">No description yet.</p>'}</section>` : '';
  const proposal = c.proposal ? proposalSection(api, c.proposal, !!m.accepts) : '';
  const standing = m.evidence?.length || m.barred?.length ? standingSection(m.evidence ?? [], m.barred ?? []) : '<div class="work-live" data-runs></div>';
  const when = c.outlook ? whenSection(c.outlook, m.keys, c.related) : '';
  const tree = `${partsSection(c.key, c.related, m.author, m.partKinds)}${linksSection(c.related)}`;
  const details = `<section class="item-sec" aria-labelledby="w-details"><h2 id="w-details">Details</h2><div class="dec-meta">${meta.join('')}</div></section>`;
  return `<div class="dec-page">${head}${statusCard(c)}${waitWarning(c, m.keys)}${actions}${standing}${when}<article class="dec-body">${proposal}${body}</article>${tree}${details}<article class="dec-body"><h2>Notes</h2>${noteForm}${notes}<h2>Files</h2>${files}<h2>History</h2>${lines(m.history, 'Nothing yet.')}</article></div>`;
}
