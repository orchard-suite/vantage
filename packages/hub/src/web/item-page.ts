/**
 * The page of one tracked item as a case file (VAN-5017): what it is part
 * of, a header with its ring, key, title, and a state button that moves
 * it; the reader's move, when it waits on them, above everything else;
 * what it waits on, its live run, what the work is, its parts and links;
 * then its activity, newest first, with every field change old to new. Its properties sit in a side column, folded into
 * groups: who answers for it and works it, its plan, and where it comes
 * from. On a phone the side column follows the header. The page offers
 * only the moves the gate opens to the reader, and every button calls the
 * same verbs the API and the agents call.
 */
import type { AccessibleWorkspace } from '../authz.ts';
import type { BaseKind, KeyLinks } from '@vantage/model';
import { trackerMark, trackerName } from './mirror-view.ts';
import { escapeHtml } from './html.ts';
import { ico } from './icons.ts';
import { bodyHtml, keyedHtml } from './decisions-page.ts';
import type { Card } from '../tracking/read.ts';
import { asksNote, type MoveOption } from '../tracking/gate.ts';
import type { Outlook, Waited } from '../forecast/read.ts';
import { spanText } from '../tracking/dates.ts';
import { rollupText } from '../tracking/milestone.ts';
import { dueText } from '../tracking/due.ts';
import { proposalSection } from './proposal-view.ts';
import { goalSection, type GoalPage } from './goal-view.ts';
import { standingSection, type Barred, type EvidenceRow } from './work-evidence.ts';
import { dayText, whenText } from '../day.ts';
import { named, ring } from './marks.ts';
import { chartButton, stampForm, stepsSection, frontierSection, linksSection, partsSection, planHref, setsDateHtml, unknownForm, type UnknownKind } from './item-tree.ts';
import type { Frontier } from '../tracking/frontier.ts';
import type { Steps } from '../forecast/steps.ts';
import { moneyLine } from '../money/outcome.ts';
import { criteriaSection } from './criteria-view.ts';
import type { Related } from '../tracking/related.ts';
import { AGENT_LABELS, insightActsHtml, type InsightActs } from './insight-view.ts';
import { agentFace, keyChip, menuButton, nobody, pageHeader, personFace, personLine } from './grammar.ts';
import type { TimelineEntry } from './item-timeline.ts';
import { timelineHtml } from './item-timeline-view.ts';
import type { ItemAgents } from './item-runs-data.ts';
import { delegationSection, handMenu, liveStrip, runsSection, yourMove, RUNS_SCRIPT } from './item-runs-view.ts';

export interface ItemPageModel {
  readonly card: Card;
  readonly body: string;
  readonly moves: readonly MoveOption[];
  /** Its timeline, oldest first, and how many of its oldest events it leaves out. */
  readonly timeline: readonly TimelineEntry[];
  readonly older: number;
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
  /** For an item with parts: what under it can be worked now, what waits, and what is not shaped yet (VAN-0007). */
  readonly frontier?: Frontier | undefined;
  /** For a plan copies were stamped from: how long each step took across them (VAN-0007). */
  readonly steps?: Steps | undefined;
  /** The space's unknown kind, for a person who writes it: they name an unknown the item waits on, and answer one on the frontier (VAN-0007). */
  readonly unknownKind?: UnknownKind | undefined;
  /** For its owner, an open item that takes parts: Plan this hands it to their agents to chart, stamped with its event count (VAN-0007). */
  readonly chart?: number | undefined;
  /** For a person who writes an item with parts: Start one like this, and whether its space marks it a starter (VAN-0007). */
  readonly stamp?: { readonly starter: boolean } | undefined;
  /** Who an agent's live claim is for, when the reader may stop its run: `me`, or that person's address for an author (VAN-3080). */
  readonly stops?: string | undefined;
  /** Its scope as a person says it, from the scope tree: "Payments, a team". */
  readonly scopeText?: string | undefined;
  /** For an insight: the line that says what to do, the evidence, and its acts; what is for agents stays out (insight-view.ts). */
  readonly insight?: { readonly lead: string; readonly rest: string; readonly acts?: InsightActs | undefined } | undefined;
  /** For a goal: both parts over time and its owner's attestations, and whether the reader may attest it (VAN-3085, VAN-3105). */
  readonly goalPage?: Omit<GoalPage, 'author'> | undefined;
  /** The agents that work it: its live run, its rounds, the templates it may be handed to, and its delegation (VAN-3065, ORC-0060). */
  readonly agents?: ItemAgents | undefined;
  /** The reader's user id, to say a run's question waits on them. */
  readonly reader?: string | undefined;
  /** A move open to the reader, needing no note, that takes it to a done state: Mark done on the reader's move. */
  readonly doneTo?: string | undefined;
  /** The reader's address, so the page names them as you. */
  readonly me?: string | undefined;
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

/** A warning when what the item's approval rests on moved (VAN-3111): each thing as a link with what changed, and what its owner does. */
function staleWarning(c: Card): string {
  const s = c.stale;
  if (!s) return '';
  const each = s.moved.map((x) => `<li>${x.url ? `<a href="${escapeHtml(x.url)}">${escapeHtml(x.name)}</a>` : escapeHtml(x.name)} ${escapeHtml(x.change)}</li>`);
  if (s.more) each.push(`<li>${escapeHtml(`${s.more} more moved`)}</li>`);
  if (s.hidden) each.push(`<li>${escapeHtml(`${s.hidden} more moved where you cannot open`)}</li>`);
  return `<div class="item-wait" role="note"><b>Stale: what it was approved against moved</b><ul>${each.join('')}</ul>No agent picks it up until its owner says it still holds, or sends it back to be shaped.</div>`;
}

/** When it should be done: the forecast's two dates, where they come from, and what they count from. A forecast from its parts links to them and names the one that sets the date. */
function whenSection(o: Outlook, keys: KeyLinks, r: Related): string {
  const open = o.waits.filter((w) => w.class !== 'done');
  const after = open.length ? ` Counted from when ${list(open.map((w) => keyedHtml(w.key, keys)))} ${open.length > 1 ? 'finish' : 'finishes'}.` : '';
  const basis = o.fromParts ? escapeHtml(named(o.basis)).replace(/(\d+ open parts?)/, '<a href="#parts">$1</a>') + setsDateHtml(r) : escapeHtml(named(o.basis));
  return `<section class="cs-card item-when" aria-labelledby="w-when"><h2 id="w-when">When it should be done</h2><div class="tiles">${o.p50 === o.p85 ? `<div><small>Almost surely by</small><strong>${escapeHtml(dayText(o.p50))}</strong></div>` : `<div><small>Likely by</small><strong>${escapeHtml(dayText(o.p50))}</strong></div><div><small>Almost surely by</small><strong>${escapeHtml(dayText(o.p85))}</strong></div>`}</div><p>${basis}${after}</p></section>`;
}

/** A scope the tree does not name, as a person says it: "program:shop" is "shop, a program". */
const scopeWords = (scope: string): string => scope.replace(/^([a-z-]+):(.+)$/, (_, kind: string, name: string) => `${name}, a ${kind}`);

/** What else the owner is to the item, as tags beside their name, so the column names them once. */
function ownerAlso(c: Card): string {
  const also = [...(c.holders.length === 1 && c.holders[0] === c.owner ? ['Holder'] : []), ...(c.asker && c.asker === c.owner ? ['Asker'] : [])];
  return also.map((a) => `<span class="role">${a}</span>`).join('');
}

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * The state button: the state it stands in, opening the moves open to the
 * reader. A move that needs a note opens its note form under the header;
 * the rest move at once. Each form posts to the item's move verb.
 */
function stateButton(api: string, c: Card, moves: readonly MoveOption[]): { button: string; forms: string } {
  const label = `${c.stateText}`;
  if (!moves.length) return { button: `<span class="cs-state">${ring(c.class)}${escapeHtml(cap(label))}</span>`, forms: '' };
  const button = `<div class="cs-statebtn" data-moves>${ring(c.class)}${menuButton({ label: cap(label), ariaLabel: `${cap(label)}: move it`, align: 'left', name: 'move', items: moves.map((o) => ({ label: `${cap(o.label)}, to ${o.toText}`, value: o.to })) })}</div>`;
  // A move that takes a note or something else (note|link:decision) opens its note too, and asks for it only when nothing else would do.
  const forms = moves.map((o) => (asksNote(o.needs)
    ? `<form class="work-move cs-note" data-api="${escapeHtml(api)}/move" data-to="${escapeHtml(o.to)}" hidden><label class="sr-only" for="mv-${escapeHtml(o.to)}">Why: ${escapeHtml(o.label)}</label><input class="field" id="mv-${escapeHtml(o.to)}" name="note" maxlength="4000" placeholder="Why: ${escapeHtml(o.label)}"${o.needs.includes('note') ? ' required' : ''}><button class="btn sm${o.to === 'done' ? ' primary' : ''}">${escapeHtml(cap(o.label))}, with this note</button><button type="button" class="btn sm ghost" data-note-cancel>Cancel</button></form>`
    : `<form class="work-move" data-api="${escapeHtml(api)}/move" data-to="${escapeHtml(o.to)}" hidden><button>${escapeHtml(o.label)}</button></form>`)).join('');
  return { button, forms };
}

/** The state button's picks: a move with a note opens its form, any other moves now. */
export const STATE_SCRIPT = `document.addEventListener('vt-pick',function(e){var s=e.target.closest('[data-moves] .select');if(!s)return;var box=s.closest('.case'),f=box&&box.querySelector('form.work-move[data-to="'+e.detail.value+'"]');if(!f)return;box.querySelectorAll('form.cs-note').forEach(function(x){x.hidden=x!==f});if(f.querySelector('[name=note]')){f.hidden=false;f.querySelector('[name=note]').focus()}else if(f.requestSubmit)f.requestSubmit();else f.querySelector('button').click()});
document.addEventListener('click',function(e){var b=e.target.closest('[data-note-cancel]');if(b)b.closest('form').hidden=true});${RUNS_SCRIPT}`;

/** The page body of one item; the route wraps it in the app frame. */
export function itemBody(ws: AccessibleWorkspace | undefined, m: ItemPageModel): string {
  const c = m.card;
  const api = `/api/v1/items/${encodeURIComponent(c.key)}`;
  const parent = c.related.chain[c.related.chain.length - 1];
  // The parent names an item, with the chain above it as keys, top first.
  const above = c.related.chain.slice(0, -1).map((x) => `${keyChip(x.key, x.url, { title: x.title })}${ico('right', 12)}`).join('');
  const partOf = parent ? `<p class="cs-part">${ico('layers', 14)}<span>Part of</span>${above}${keyChip(parent.key, parent.url, { title: parent.title })}<a href="${escapeHtml(parent.url)}">${escapeHtml(parent.title)}</a></p>` : '';
  const flow = m.flowUrl ? `<a href="${escapeHtml(m.flowUrl)}">How ${escapeHtml(c.kindName)} flows</a>` : m.lifecycleUrl ? `<a href="${escapeHtml(m.lifecycleUrl)}">How ${escapeHtml(c.kindName)} moves</a>` : '';
  const plan = ws && c.related.partsTotal ? `<a href="${escapeHtml(planHref(ws.slug, c.key))}">Open in plan</a>` : '';
  const source = c.source ? `<span>${trackerMark(c.source.tracker, `${c.source.live ? 'Mirrored from' : 'Came from'} ${trackerName(c.source.tracker)} ${c.source.ticket}`)} <a class="link" href="${escapeHtml(c.source.url)}">${escapeHtml(c.source.ticket)}</a></span>` : '';
  const head = pageHeader({ tile: { form: 'item', ring: c.class }, title: c.title, large: true, sub: [keyChip(c.key, ws ? `/w/${encodeURIComponent(ws.slug)}/work/${encodeURIComponent(c.key)}` : undefined), escapeHtml(c.kindName), flow, plan, source] });
  const state = stateButton(api, c, m.moves.filter((o) => !(m.insight?.acts && o.to === 'dismissed')));
  const insightActs = insightActsHtml(m.insight?.acts);
  // A person stops an agent's run by letting go of its claim for it (VAN-3080): the claim ends, and the run changes the item no more.
  const stopBtn = m.stops ? `<button class="btn sm" type="button" data-work="${escapeHtml(api)}/release" data-body="${escapeHtml(JSON.stringify({ person: m.stops }))}" title="Stop the agent from changing this item">${ico('close', 14)}Stop this run</button>` : '';
  const holdBtn = m.author ? `<button role="menuitem" type="button" data-work="${escapeHtml(api)}/${m.held ? 'release' : 'hold'}">${m.held ? 'Stop working on it' : "I'm working on it"}</button>` : '';
  const watchBtn = `<button role="menuitem" type="button" data-work="${escapeHtml(api)}/${m.watching ? 'release' : 'hold'}" data-body='{"watch":true}' title="${m.watching ? 'Stop hearing about it' : 'Get updates without working on it'}">${m.watching ? 'Stop watching' : 'Watch'}</button>`;
  const more = `<details class="item-more"><summary class="btn sm" aria-label="More acts">${ico('more', 15)}</summary><div class="menu" role="menu">${holdBtn}${watchBtn}</div></details>`;
  const owner = c.owner ? personLine(c.owner) : nobody();
  const chips = `<div class="cs-chips work-actions item-acts" aria-label="Where it stands">${state.button}<span class="cs-chip">${owner}</span>${typeof c.labels['horizon'] === 'string' ? `<span class="cs-chip">${escapeHtml(c.labels['horizon'])}</span>` : ''}${typeof c.labels['size'] === 'string' ? `<span class="cs-chip">Size ${escapeHtml(c.labels['size'])}</span>` : ''}${stopBtn}${handMenu(api, m.agents?.offer)}${more}${state.forms}<p class="work-error" role="alert" hidden></p></div>`;
  const row = (label: string, value: string): string => `<dt>${label}</dt><dd>${value}</dd>`;
  const people = (names: readonly string[]): string => names.map((n) => personLine(n)).join('');
  const shownLabels = Object.entries(c.labels).filter(([k]) => !(c.due && k === 'due') && !(m.insight && AGENT_LABELS.has(k)));
  const who = [
    row('Owner', c.owner ? `${personLine(c.owner)}${ownerAlso(c)}` : nobody()),
    row('Working on it', c.holders.length ? people(c.holders) : nobody()),
    // A run whose bridge beats works it now; one with no bridge holds it until its claim runs out (VAN-3080).
    ...(c.working ? [row('Working', `<span class="who-line">${agentFace(c.working.by, !!c.working.seen, 'sm')}<span>${escapeHtml(named(c.working.seen ? `${c.working.by}, working now` : `${c.working.by}, until ${whenText(c.working.until)}`))}</span></span>`)] : []),
    ...(c.resume ? [row('Working', `<span class="who-line">${agentFace(c.resume.agent, false, 'sm')}<span>${escapeHtml(`Paused. ${c.resume.agent} can pick it up again until ${whenText(c.resume.until)}.`)}</span></span>`)] : []),
    // The Delegation section says it whole where the page has one; the row is for an item with none.
    ...(c.delegated && !m.agents?.delegation ? [row('Delegated', escapeHtml(named(c.delegated)))] : []),
    ...(c.asker && c.asker !== c.owner ? [row('Asked by', people([c.asker]))] : []),
    ...(c.watchers.length ? [row('Watching', `<span class="cs-faces">${c.watchers.map((w) => personFace(w, 'sm')).join('')}</span>`)] : []),
  ];
  const planRows = [
    row('State', `${ring(c.class)}<b>${escapeHtml(c.stateText)}</b><span class="since">since ${escapeHtml(dayText(c.since))}</span>`),
    ...(parent ? [row('Parent', `${keyChip(parent.key, parent.url)}<a href="${escapeHtml(parent.url)}">${escapeHtml(parent.title)}</a>`)] : []),
    ...(c.due ? [row('Due', `${escapeHtml(dueText(c.due))}${c.due.overdue ? ' <span class="pill bad">Overdue</span>' : ''}`)] : []),
    ...shownLabels.map(([k, v]) => row(escapeHtml(cap(k)), keyedHtml(String(v), m.keys))),
    ...(c.span ? [row('Dates', escapeHtml(spanText(c.span)))] : []),
    ...(c.milestone ? [row('Milestone', escapeHtml(rollupText(c.milestone)))] : []),
    ...(c.exposure ? [row('Risk', escapeHtml(c.exposure))] : []),
    // A milestone's forecast has no outlook yet: its line stays here.
    ...(c.forecast && !c.outlook ? [row('Forecast', keyedHtml(c.forecast, m.keys))] : []),
    ...(c.money ? [row('Budget', `${escapeHtml(moneyLine(c.money))}${c.money.over ? ' <span class="pill bad">Over budget</span>' : ''}`)] : []),
    ...(c.proof ? [row('Shipped in', keyedHtml(c.proof, m.keys))] : []),
  ];
  const whence = [
    ...(c.scope ? [row('Area', escapeHtml(m.scopeText ?? scopeWords(c.scope)))] : []),
    ...(c.unreadable ? [row('Cannot read', escapeHtml(c.unreadable.join('; ')))] : []),
    // A mirrored item says where it is kept and where to change it, while its workspace mirrors (VAN-3076).
    ...(c.mirrored && c.source
      ? [row('Source', `${escapeHtml(trackerName(c.source.tracker))} <code>${escapeHtml(c.source.ticket)}</code>`), row('Read only in Vantage', 'Yes'), row('Edit at', `<a class="link" href="${escapeHtml(c.mirrored.editAt)}">Change it in ${escapeHtml(trackerName(c.source.tracker))}</a>`)]
      : c.ref ? [row('Their ID', `<code>${escapeHtml(c.ref)}</code>`)] : []),
    ...(c.revision ? [row('Version', `<code>${escapeHtml(c.revision)}</code>`)] : []),
    ...(m.lifecycleUrl || m.flowUrl ? [] : [row('Steps', 'Standard')]),
  ];
  const group = (id: string, title: string, rows: readonly string[], open: boolean): string => (rows.length ? `<details class="cs-group" ${open ? 'open' : ''}><summary>${ico('chevron', 12)}<b id="${id}">${title}</b><span>${rows.length}</span></summary><dl class="rec-props">${rows.join('')}</dl></details>` : '');
  const when = c.outlook ? whenSection(c.outlook, m.keys, c.related) : '';
  const side = `<aside class="cs-side" aria-label="About this item" data-live="rail"><section class="cs-card cs-props"><h2>Properties</h2>${group('g-who', 'People', who, true)}${group('g-plan', 'Plan', planRows, true)}${group('g-src', 'Details', whence, false)}</section>${delegationSection(m.agents?.delegation, m.me)}${when}</aside>`;
  const noteForm = m.author ? `<form class="work-note item-say" data-api="${escapeHtml(api)}/notes"><label class="sr-only" for="work-note">Add a note</label><textarea class="field" id="work-note" name="text" rows="2" maxlength="4000" placeholder="Add a note" required></textarea><button class="btn sm">Add note</button></form>` : '';
  const files = m.files.length ? `<section class="cs-files"><h2>Files</h2><ul class="dec-links">${m.files.map((f) => `<li><a href="${escapeHtml(api)}/files/${encodeURIComponent(f.id)}">${escapeHtml(f.name)}</a> <span class="caps">${f.size.toLocaleString('en-US')} bytes</span></li>`).join('')}</ul></section>` : '';
  const body = m.insight
    ? `<section class="work-body rec-body ins-card" aria-label="What it found">${m.insight.lead ? `<p class="ins-lead">${keyedHtml(m.insight.lead, m.keys)}</p>` : ''}${insightActs}${m.insight.rest ? bodyHtml(`${c.key}-b`, m.insight.rest, m.keys) : ''}</section>`
    : c.hasBody ? `<section class="work-body rec-body" aria-label="The work"><h2>What the work is</h2>${m.body.trim() ? bodyHtml(`${c.key}-b`, m.body, m.keys) : '<p class="none">No description yet.</p>'}</section>` : '';
  const proposal = c.proposal ? `<article class="dec-body">${proposalSection(api, c.proposal, !!m.accepts)}</article>` : '';
  const standing = m.evidence?.length || m.barred?.length ? standingSection(m.evidence ?? [], m.barred ?? []) : '';
  const runs = m.agents ? runsSection(m.agents.runs) : '';
  const strip = m.agents ? liveStrip(m.agents.floor, m.agents.runs.live, m.reader ?? '', !!m.agents.runs.question) : '';
  const move = yourMove({ runs: m.agents?.runs, open: (c.criteria ?? []).filter((x) => !x.tick), done: m.doneTo ? { to: m.doneTo, label: 'Mark done' } : undefined });
  const goal = c.goal ? goalSection(c.key, c.goal, { history: [], attestations: [], attests: false, ...m.goalPage, author: m.author }, c.related.workspace) : '';
  // A goal lists its children in its own section, with their weights; its Parts keep only the way to add one.
  const parts = c.goal ? { ...c.related, parts: [], partsTotal: 0, partsHidden: 0 } : c.related;
  const tree = `${goal}${criteriaSection(api, c.criteria, !!m.author)}${partsSection(c.key, parts, m.author, m.partKinds)}${m.chart !== undefined ? `<p class="item-quiet">${chartButton(c.key, m.chart)}</p>` : ''}${m.stamp ? stampForm(c.key, c.related.workspace, m.stamp.starter) : ''}${stepsSection(m.steps, (k) => `/w/${encodeURIComponent(c.related.workspace)}/work/${encodeURIComponent(k)}`)}${frontierSection(m.frontier, m.author ? m.unknownKind : undefined)}${m.author ? unknownForm(c.key, m.unknownKind) : ''}${linksSection(c.related)}`;
  // An insight's agent labels stay out of its timeline as they stay out of its properties.
  const entries = m.insight ? m.timeline.map((e) => ({ ...e, changes: e.changes.filter((x) => !AGENT_LABELS.has(x.field.toLowerCase())) })) : m.timeline;
  const timeline = timelineHtml(entries, m.older, m.keys, noteForm, api, m.me);
  return `<div class="case item-case">${partOf}${head}${chips}${move}<div class="cs-body"><div class="cs-main">${strip}${staleWarning(c)}${waitWarning(c, m.keys)}${runs}${standing}${proposal}${body}${tree}${files}${timeline}</div>${side}</div></div>`;
}
