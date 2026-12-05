/**
 * The Desk's review stage drawn (VAN-5017): the selected row on what it
 * changes, with its acts in one bar. A record shows the decision large and
 * the line it adds to the standard; a conflict its two passages side by
 * side and the pick; a question the question, the item it is on, and the
 * answer box; a proposal its changes as cards, old to new, each with a tick;
 * a move the item and the move that waits; a check the finished item and
 * what proves it. The acts are buttons the Desk's script sends (desk-script.ts).
 */
import type { Act, ChangeCard, ItemFacts, Stage } from '../desk/stage.ts';
import type { Asker, DeskRow } from '../desk/queue.ts';
import { ageOf, LANE_WORD } from '../desk/queue.ts';
import { refOf } from '../decisions/repo.ts';
import { recordUrl } from '../decisions/read.ts';
import type { ConflictPick } from '../standards/repo.ts';
import { escapeHtml } from './html.ts';
import { ico } from './icons.ts';
import { keyChip } from './grammar.ts';
import { askerLine, glyph, lookOf } from './desk-rows.ts';
import { whyHtml } from './desk-why.ts';
import { named } from './marks.ts';
import { bodyHtml } from './decisions-page.ts';
import { reasonHtml } from './approval-why.ts';
import type { RunHistory } from '../desk/history.ts';
import { eventWhat } from '../tracking/event-text.ts';
import { tookText } from '../tracking/runs-text.ts';
import { whenText } from '../day.ts';
import { money, runHref, shortWhen } from './floor-card.ts';
import { criterionLi, metWords } from './criteria-view.ts';

const VERB: Record<DeskRow['form'], string> = {
  record: 'proposes a record you rule on',
  conflict: 'found two records that clash',
  proposal: 'suggests a plan change',
  insight: 'noticed something',
  move: 'needs you to act',
  approval: 'asks for your approval',
  gate: 'changed it, and it waits for an admin',
  question: 'asks you',
  mention: 'mentioned you',
  unreported: 'shipped this, nobody marked it done',
  unproven: "says it's done, nothing shows it yet",
  freed: 'is free to start: what it waited on is done',
  stopped: 'stopped before it finished',
  stale: 'found an out of date link',
  due: 'has work coming due',
};

/** How a conflict's pick would settle it, in words (conflicts/records.ts WAYS). */
const WAY: Record<ConflictPick['way'], string> = { amend: 'Edit one record', blend: 'Merge both into one new record', none: 'They do not disagree' };
/** How sure the pick is (conflicts/records.ts CONFIDENCE). */
const SURE: Record<ConflictPick['confidence'], string> = { sure: 'Very sure', leaning: 'Fairly sure', split: 'Unsure' };

const KEYS: Record<NonNullable<Act['key']>, string> = { a: 'A', d: 'D', n: 'N' };

function actButton(a: Act): string {
  const data = escapeHtml(JSON.stringify({ api: a.api, body: a.body, ...(a.note ? { note: a.note } : {}), ...(a.needsNote ? { needsNote: true } : {}), ...(a.ticks ? { ticks: a.ticks } : {}) }));
  return `<button type="button" class="btn${a.primary ? ' primary' : ''}" data-desk-act="${data}"${a.key ? ` data-key="${a.key}"` : ''}>${ico(a.icon, 14)}<span class="lbl">${escapeHtml(a.label)}</span>${a.key ? `<kbd>${KEYS[a.key]}</kbd>` : ''}</button>`;
}

/** The act bar: the acts, Open, and the keys that step. */
function bar(s: Stage, open: string): string {
  return `<div class="sg-bar">${s.acts.map(actButton).join('')}<a class="btn" href="${escapeHtml(s.row.href)}" data-open>${ico('out', 14)}<span class="lbl">${escapeHtml(open)}</span><kbd>Enter</kbd></a><span class="sg-keys">J / K next</span></div><p class="sg-err" role="alert" hidden></p>`;
}

/** The note box; when the first act cannot go without words, it asks for the reason by that act's name. */
function noteBox(s: Stage, placeholder: string): string {
  if (!s.acts.some((a) => a.note)) return '';
  const first = s.acts[0];
  const why = (s.form === 'move' || s.form === 'check') && first?.needsNote ? first.label : undefined;
  const label = s.form === 'question' || s.form === 'mention' ? 'Your answer' : s.form === 'insight' ? 'Why it is fine' : why ? 'Why? (needed)' : 'A note';
  return `<label class="sg-note"><span class="sg-nl">${label}</span><textarea class="field" data-desk-note rows="3" maxlength="4000" placeholder="${escapeHtml(why ? 'Say why' : placeholder)}"></textarea></label>`;
}

function itemCard(i: ItemFacts): string {
  const who = [i.owner ? `owner ${escapeHtml(named(i.owner))}` : 'no owner', ...(i.holders.length ? [`held by ${escapeHtml(i.holders.map(named).join(', '))}`] : [])];
  return `<section class="sg-card"><header>${keyChip(i.key, i.href, { title: i.title, mark: { ring: 'in-progress' } })}<span class="sg-pill">${escapeHtml(i.state)}</span></header><p class="sg-t">${escapeHtml(i.title)}</p><p class="sg-meta">${who.map((x) => `<span>${x}</span>`).join('')}</p>${i.excerpt ? `<p class="sg-ex">${escapeHtml(i.excerpt)}</p>` : ''}</section>`;
}

/** The one question a check card asks its reader (VAN-0006). */
const ASK: Partial<Record<DeskRow['form'], string>> = {
  unreported: 'It shipped. Is it done?',
  unproven: 'Marked done, but nothing proves it yet. Is it really done?',
  freed: 'What this waited on is done. Start it?',
  stopped: 'The agent stopped before it finished. Pick it up, or give it back?',
  due: 'This is due soon. Still on track?',
};

/** A check's item: its key and state, then what done means, or its first lines when it does not say. */
function checkCard(i: ItemFacts): string {
  const what = i.done.length ? `<h3>Done when <span class="ct">${metWords(i.done)}</span></h3><ol class="crit-list">${i.done.map((c) => criterionLi(c)).join('')}</ol>` : i.excerpt ? `<p class="sg-ex">${escapeHtml(i.excerpt)}</p>` : '';
  return `<section class="sg-card"><header>${keyChip(i.key, i.href, { title: i.title, mark: { ring: 'in-progress' } })}<span class="sg-pill">${escapeHtml(i.state)}</span></header>${what}</section>`;
}

/** Proof folded to a count, each one a link when it is one. */
function proofFold(links: readonly string[]): string {
  if (!links.length) return '';
  const li = links.map((l) => `<li>${/^https?:\/\//.test(l) ? `<a class="link" href="${escapeHtml(l)}" target="_blank" rel="noopener">${escapeHtml(l)}</a>` : escapeHtml(l)}</li>`).join('');
  return `<details class="sg-how"><summary>${ico('right', 12)}<b>Proof</b><span>${links.length} link${links.length === 1 ? '' : 's'}</span></summary><ul class="sg-list">${li}</ul></details>`;
}

function changeCard(c: ChangeCard, tick: boolean): string {
  const what = c.kind === 'new' ? `<span class="sg-new">new</span>` : c.key ? `<span class="key">${escapeHtml(c.key)}</span>` : '';
  const diff = c.from !== undefined && c.to !== undefined ? `<span class="sg-diff"><span>${escapeHtml(c.field ?? '')}</span><del>${escapeHtml(c.from)}</del>${ico('right', 12)}<ins>${escapeHtml(c.to)}</ins></span>` : c.to || c.field ? `<span class="sg-diff"><span>${escapeHtml(c.field ?? '')}</span>${c.to ? `<ins>${escapeHtml(c.to)}</ins>` : ''}</span>` : '';
  const box = tick ? `<input type="checkbox" data-tick value="${escapeHtml(c.id)}" checked aria-label="Keep change ${escapeHtml(c.id)}">` : '';
  const why = c.note ? `<span class="sg-cn">${escapeHtml(c.note)}</span>` : '';
  const proof = c.proof?.length ? `<span class="sg-cp">${c.proof.map((l) => (/^https?:\/\//.test(l) ? `<a class="link" href="${escapeHtml(l)}" target="_blank" rel="noopener">${escapeHtml(l)}</a>` : `<span>${escapeHtml(l)}</span>`)).join('')}</span>` : '';
  return `<label class="sg-change ch-${c.kind}">${box}<span class="sg-ch"><span class="sg-cl">${what}<span class="sg-id">${escapeHtml(c.id)}</span></span><span class="sg-ct">${escapeHtml(c.title)}</span>${diff}${why}${proof}</span></label>`;
}

function body(s: Stage): string {
  switch (s.form) {
    case 'record': {
      const pos = s.position ? `<section class="sg-std"><h3>${ico('standard', 14)}If you accept, this becomes a rule</h3><p class="sg-line"><span class="sg-pill">${escapeHtml(s.position.binding)}</span>${escapeHtml(s.position.line)}</p><p class="sg-meta"><span>Applies to ${escapeHtml(s.position.binds.join(', '))}</span></p></section>` : '<section class="sg-std"><h3>If you accept</h3><p class="sg-meta"><span>It is saved as decided.</span></p></section>';
      const changes = s.changes.length ? `<ul class="sg-list">${s.changes.map((c) => `<li>${escapeHtml(c)}</li>`).join('')}</ul>` : '';
      return `${s.rest ? `<div class="sg-prose">${bodyHtml(`desk-${s.row.key}`, s.rest, s.links)}</div>` : ''}${pos}${changes}`;
    }
    case 'conflict': {
      const v = s.view;
      const sides = v.records.map((r) => {
        const quotes = (v.c.passages ?? []).filter((p) => p.record === r.row.id).map((p) => `<blockquote>${escapeHtml(p.quote)}</blockquote>`).join('');
        return `<section class="sg-side"><header>${keyChip(refOf(r.row), recordUrl(r.workspace, refOf(r.row)))}<span>${escapeHtml(r.row.decided_on ? `Accepted ${r.row.decided_on}` : r.row.status)}</span></header><p class="sg-t">${escapeHtml(r.row.title)}</p>${quotes || `<p class="sg-ex">${escapeHtml(r.row.decision.slice(0, 300))}</p>`}</section>`;
      }).join('');
      const p = v.c.pick;
      const pick = p ? `<section class="sg-pick"><h3>Suggested fix<span class="sg-pill">${escapeHtml(WAY[p.way])}</span><span class="sg-pill">${escapeHtml(SURE[p.confidence])}</span></h3>${p.old || p.new ? `<div class="sg-patch">${p.old ? `<del>${escapeHtml(p.old)}</del>` : ''}${p.new ? `<ins>${escapeHtml(p.new)}</ins>` : ''}</div>` : ''}${p.reason ? `<div class="sg-prose">${bodyHtml(`desk-cf-${v.c.number}`, p.reason, v.links)}</div>` : ''}</section>` : '';
      const against = v.c.against ? `<section class="sg-against"><h3>${ico('chat', 14)}The case against</h3><div class="sg-prose">${bodyHtml(`desk-cf-${v.c.number}-ag`, v.c.against, v.links)}</div></section>` : '';
      const waits = v.rules ? '' : `<p class="sg-meta"><span>${escapeHtml(v.rulers.length ? `Waiting for the people who own both records: ${v.rulers.join(', ')}.` : 'Nobody can decide this yet.')}</span></p>`;
      return `<div class="sg-sides">${sides}</div>${pick}${against}${waits}`;
    }
    case 'question': {
      // An agent that asked and let go is not at work: say so, with what it left (VAN-5024).
      const stopped = s.row.agent === 'stopped' ? `<section class="sg-stop">${glyph('stopped', 'red', 18)}<div><p class="sg-stop-t">The agent stopped and waits on you.</p><p class="sg-stop-d">It asked this, then let go of ${escapeHtml(s.item.key)}. Nothing works on it until you answer.</p></div></section>` : '';
      const note = s.note ? `<section class="sg-said"><h3 class="sg-h">Its last note<time datetime="${escapeHtml(s.note.at)}">${escapeHtml(shortWhen(s.note.at))}</time></h3><div class="sg-prose">${bodyHtml(`desk-note-${s.item.key}`, s.note.text, new Map())}</div></section>` : '';
      return `${stopped}${note}<section class="sg-ctx"><h3>What it is asking about</h3>${itemCard(s.item)}</section>`;
    }
    case 'proposal': {
      const tick = s.acts.some((a) => a.ticks);
      const stale = s.stale.length ? `<p class="sg-warn">${ico('warn', 14)}<span>${escapeHtml(`${s.stale.join(', ')} moved since this was proposed, so it cannot be accepted. Send it back to be proposed again.`)}</span></p>` : '';
      const why = s.reason ? `<section class="sg-why"><h3>Why it asks</h3><p>${escapeHtml(s.reason)}</p>${s.evidence.length ? `<p class="sg-meta"><span>Evidence: ${s.evidence.map(escapeHtml).join(', ')}</span></p>` : ''}</section>` : '';
      return `${stale}<section class="sg-board"><header><b>${escapeHtml(s.item.key.slice(0, s.item.key.lastIndexOf('-')))} plan</b><span>${escapeHtml(`${s.cards.length} change${s.cards.length === 1 ? '' : 's'}${tick ? ', tick the ones to keep' : ''}`)}</span></header><div class="sg-changes">${s.cards.map((c) => changeCard(c, tick)).join('')}</div></section>${why}`;
    }
    case 'insight': {
      const about = s.about ? `<section class="sg-ctx"><h3>What it is about</h3>${itemCard(s.about)}</section>` : '';
      const seen = s.seen.length ? `<section class="sg-why"><h3>What Vantage saw</h3><ul class="sg-list">${s.seen.map((l) => `<li>${escapeHtml(l)}</li>`).join('')}</ul></section>` : '';
      const pick = s.about ? `Fix it in ${s.about.key}, or say why it is fine.` : 'Say why it is fine, and Vantage stops asking.';
      return `${s.lead ? `<p class="sg-lead">${escapeHtml(s.lead)}</p>` : ''}${about}${seen}<p class="sg-meta"><span>${escapeHtml(pick)}</span></p>`;
    }
    case 'move':
      return `${itemCard(s.item)}${s.moves.length ? `<p class="sg-meta"><span>${escapeHtml(`Choose: ${s.moves.join(' or ')}.`)}</span></p>` : ''}`;
    case 'approval': {
      const a = s.approval;
      const facts = [...(a.kind ? [['Type', a.kind]] : []), ...(a.requester ? [['Asked by', a.requester]] : []), ...(a.needed ? [['Approvals', `${a.approvedBy.length} of ${a.needed}`]] : []), ...(a.round ? [['Try', String(a.round)]] : [])];
      return `<dl class="sg-facts">${facts.map(([k, v]) => `<dt>${escapeHtml(k!)}</dt><dd>${escapeHtml(v!)}</dd>`).join('')}</dl>${a.reason ? `<section class="sg-why"><h3>Why</h3><div class="sg-prose">${reasonHtml('desk-ap', a.reason)}</div></section>` : ''}${s.elsewhere && a.url ? `<p class="sg-meta"><span>To do more, <a class="link" href="${escapeHtml(a.url)}" target="_blank" rel="noopener">open it in ${escapeHtml(a.source)}</a>.</span></p>` : ''}`;
    }
    case 'gate': {
      const g = s.gate;
      const facts = [[g.kind === 'connector' ? 'Reads' : 'Sends to', g.what], ['Space', g.workspaceName], ...(g.by ? [['Changed by', g.by]] : [])];
      const holds = g.kind === 'connector' ? 'Until an admin approves it, it reads nothing and its pushes are refused.' : 'Until an admin approves it, it never runs.';
      return `<dl class="sg-facts">${facts.map(([k, v]) => `<dt>${escapeHtml(k!)}</dt><dd>${escapeHtml(v!)}</dd>`).join('')}</dl><p class="sg-meta"><span>${escapeHtml(holds)}</span><a class="link" href="${escapeHtml(s.row.href)}">See every connector and publication</a></p>`;
    }
    case 'mention':
      return `<blockquote class="sg-quote">${escapeHtml(s.mention.text)}</blockquote><p class="sg-meta"><span>${escapeHtml(`In ${s.mention.documentName}`)}</span><a class="link" href="${escapeHtml(s.mention.link)}">Open the thread</a></p>`;
    case 'check': {
      const ask = ASK[s.row.form];
      const run = s.run ? `<section class="sg-why"><h3>What the agent said</h3><p>${escapeHtml(s.run.summary)}</p></section>` : '';
      return `${ask ? `<p class="sg-lead">${escapeHtml(ask)}</p>` : ''}${checkCard(s.item)}${run}${proofFold([...new Set([...(s.run?.proof ?? []), ...s.proof])])}`;
    }
  }
}

/** How it got here: the run that acted on the item, folded, with its steps, time, and spend, and each step in order. */
export function historyHtml(h: RunHistory | null): string {
  if (!h) return '';
  const facts = [`${h.steps} step${h.steps === 1 ? '' : 's'}`, tookText(h.ms), ...(h.spend ? [`${money(h.spend.amount, h.spend.currency)} spent`] : [])];
  const steps = h.events.map((e, i) => `<li><span class="sg-n">${i + 1}</span><span class="sg-step">${keyChip(e.key)} ${escapeHtml(eventWhat(e.data, e.renewals))}</span><time datetime="${escapeHtml(e.at)}" title="${escapeHtml(whenText(e.at))}">${escapeHtml(shortWhen(e.at))}</time></li>`).join('');
  const more = h.steps > h.events.length ? `<p class="sg-meta"><span>${escapeHtml(`${h.steps - h.events.length} more steps on the run's page`)}</span></p>` : '';
  return `<details class="sg-how"><summary>${ico('right', 12)}<b>How it got here</b>${facts.map((f) => `<span>${escapeHtml(f)}</span>`).join('')}</summary><ol class="sg-steps">${steps}</ol>${more}<p class="sg-meta"><a class="link" href="${escapeHtml(runHref(h.id))}">${escapeHtml(`Open ${h.name}`)}</a></p></details>`;
}

const PLACEHOLDER: Record<Stage['form'], string> = {
  record: 'Why you decline it, or a note for the history',
  conflict: 'Why they do not clash, or what is wrong with the pick',
  question: 'Your answer; Enter in the bar sends it',
  proposal: 'What to change before it comes back',
  insight: 'Why it is fine (for example: reopened by mistake)',
  move: 'A note for the history, or why you send it back',
  approval: 'Why, when the act asks',
  gate: '',
  mention: 'Your reply',
  check: 'A note for the history',
};

/** The stage for a row: who asks what and when, the thing drawn on what it changes, and the act bar. */
export function stageHtml(s: Stage, place: { readonly at: number; readonly of: number }, now = Date.now()): string {
  const r = s.row;
  const key = r.also ? `${keyChip(r.key, r.keyHref)}<span>and</span>${keyChip(r.also.key, r.also.href)}` : keyChip(r.key, r.keyHref);
  const by = s.form === 'question' ? s.by : r.who;
  const head = `<header class="sg-head"><span class="sg-by">${askerLine(by)}<span>${escapeHtml(VERB[r.form])}</span><time datetime="${escapeHtml(s.form === 'question' ? s.at : r.at)}">${escapeHtml(ageOf(s.form === 'question' ? s.at : r.at, now))}</time></span><span class="sg-key">${key}</span><span class="sg-of">${place.at} of ${place.of}</span></header>`;
  const title = s.form === 'record' ? s.lead : s.form === 'question' ? s.question : r.title;
  const look = lookOf(r);
  const state = `<p class="sg-state t-${look.tone}">${glyph(look.glyph, look.tone, 14)}<span>${escapeHtml(look.word)}</span></p>`;
  const open = r.form === 'record' || r.form === 'conflict' || r.form === 'approval' || r.form === 'gate' || r.form === 'mention' || r.form === 'insight' ? 'Open' : `Open ${r.key}`;
  return `<article class="stage" data-row="${escapeHtml(r.id)}" data-href="${escapeHtml(r.href)}" aria-label="${escapeHtml(`${LANE_WORD[r.lane]}: ${r.title}`)}">${head}${state}<h2 class="sg-title">${escapeHtml(title)}</h2>${body(s)}${whyHtml(r, now)}${'item' in s ? historyHtml(s.item.history) : ''}${noteBox(s, PLACEHOLDER[s.form])}${bar(s, open)}</article>`;
}

/** What the stage shows when nothing is selected: all clear, or a row that stopped waiting. */
export function stageEmpty(gone: boolean): string {
  return `<article class="stage sg-empty"><h2 class="sg-title">${gone ? 'This no longer waits on you.' : 'All clear.'}</h2><p class="sg-meta"><span>${gone ? 'Someone answered it, or it moved. Pick another row.' : 'Nothing waits on you. Your agents keep working on the Floor.'}</span></p></article>`;
}
