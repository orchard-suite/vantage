/**
 * The Desk's review stage as the page reads it (desk-stage-model.ts): a
 * stage's prose rendered and escaped here, a conflict's fix drawn the one
 * way the conflict page draws it, and each run step put in words.
 */
import { gateFace } from '../desk/gates.ts';
import type { ItemFacts, Stage } from '../desk/stage.ts';
import { excerptOf } from '../desk/stage.ts';
import type { RunHistory } from '../desk/history.ts';
import { eventWhat } from '../tracking/event-text.ts';
import { lineView } from './criteria-view.ts';
import { bodyHtml } from './decisions-page.ts';
import { embedsFrom } from './item-files.ts';
import { diffLines } from './record-view.ts';
import { fixAlso, fixCards, fixHeadline } from './conflict-fix.ts';
import { whyOf } from './approval-why.ts';
import type { HistoryView, ItemView, Prose, RecordCaseView, StageCore, StageView } from './desk-stage-model.ts';
import type { RecordCase } from '../desk/record-case.ts';

const prose = (html: string): Prose => ({ html });

function history(h: RunHistory | null): HistoryView | null {
  if (!h) return null;
  return { id: h.id, name: h.name, steps: h.steps, ms: h.ms, spend: h.spend, events: h.events.map((e) => ({ key: e.key, what: eventWhat(e.data, e.renewals), at: e.at })) };
}

function item(i: ItemFacts): ItemView {
  return { key: i.key, title: i.title, state: i.state, href: i.href, owner: i.owner, holders: i.holders, excerpt: i.excerpt, done: i.done.map((c) => lineView(i.key, c)), history: history(i.history), ...(i.asked ? { asked: i.asked } : {}), ...(i.jobs ? { jobs: i.jobs } : {}) };
}

/** A record's case with its prose rendered: an empty section is none, so the card leaves it out. */
function caseView(key: string, c: RecordCase): RecordCaseView {
  const md = (id: string, text: string): Prose | null => (text.trim() ? prose(bodyHtml(`desk-${key}-${id}`, text, c.links)) : null);
  return {
    context: md('context', c.context),
    consequences: md('consequences', c.consequences),
    alternatives: c.alternatives.map((a, i) => ({ option: a.option, body: prose(bodyHtml(`desk-${key}-alt-${i}`, a.rejected, c.links)) })),
    rests: c.rests,
    notes: c.notes,
    notesAll: c.notesAll,
  };
}

/** A stage as the page reads it, with the question it asks. */
export function stageView(s: Stage): StageView {
  return { ...bareView(s), ask: s.ask };
}

function bareView(s: Stage): StageCore {
  switch (s.form) {
    case 'record':
      return { form: 'record', row: s.row, lead: s.lead, rest: s.rest ? prose(bodyHtml(`desk-${s.row.key}`, s.rest, s.case.links)) : null, case: caseView(s.row.key, s.case), position: s.position ? { binding: s.position.binding, line: s.position.line, binds: s.position.binds } : null, changes: s.changes, acts: s.acts, ...(s.revision ? { revision: { why: s.revision.why, says: s.revision.says, diff: diffLines(s.revision.diff), since: s.revision.since ? diffLines(s.revision.since) : null, ...(s.revision.work ? { work: s.revision.work } : {}) } } : {}), ...(s.card ? { card: s.card } : {}) };
    case 'batch':
      return { form: 'batch', row: s.row, batch: s.batch, rows: s.rows, acts: s.acts };
    case 'conflict': {
      const v = s.view;
      const p = v.c.pick;
      return {
        form: 'conflict',
        row: s.row,
        headline: p ? fixHeadline(v) : [],
        sure: p?.confidence ?? null,
        cards: fixCards(v),
        ...(v.together?.length ? { also: fixAlso(v) } : {}),
        ...(v.c.lines.length === 1 ? { challenge: true as const } : {}),
        reason: p?.reason ? prose(bodyHtml(`desk-cf-${v.c.number}`, p.reason, v.links)) : null,
        against: v.c.against ? prose(bodyHtml(`desk-cf-${v.c.number}-ag`, v.c.against, v.links)) : null,
        waits: v.rules || v.c.state !== 'open' ? null : v.rulers.length ? `Waiting for the people who own both records: ${v.rulers.join(', ')}.` : 'Nobody can decide this yet.',
        acts: s.acts,
      };
    }
    case 'question':
      return { form: 'question', row: s.row, card: s.card, by: s.by, at: s.at, item: item(s.item), note: s.note ? { at: s.note.at, prose: prose(bodyHtml(`desk-note-${s.item.key}`, s.note.text, new Map(), embedsFrom(s.item.key, s.note.files ?? []))), lead: excerptOf(s.note.text) } : null, acts: s.acts, end: s.end, closed: s.closed, ...(s.step ? { step: s.step } : {}) };
    case 'proposal':
      return { form: 'proposal', row: s.row, reason: s.reason, evidence: s.evidence, cards: s.cards, gone: s.gone, stale: s.stale, ...(s.starts ? { starts: s.starts } : {}), item: item(s.item), acts: s.acts, end: s.end, closed: s.closed, ...(s.step ? { step: s.step } : {}) };
    case 'insight':
      return { form: 'insight', row: s.row, lead: s.lead, seen: s.seen, about: s.about ? item(s.about) : null, acts: s.acts };
    case 'move':
      return { form: 'move', row: s.row, item: item(s.item), moves: s.moves, acts: s.acts, repeat: s.repeat, opening: s.opening, end: s.end, closed: s.closed, ...(s.step ? { step: s.step } : {}) };
    case 'approval': {
      const a = s.approval;
      const own: [string, string][] = [...(a.kind ? [['Type', a.kind] as [string, string]] : []), ...(a.requester ? [['Asked by', a.requester] as [string, string]] : [])];
      const why = whyOf('desk-ap', a, own);
      const facts: [string, string][] = [...why.facts, ...(a.needed ? [['Approvals', `${a.approvedBy.length} of ${a.needed}`] as [string, string]] : []), ...(a.round ? [['Try', String(a.round)] as [string, string]] : [])];
      return { form: 'approval', row: s.row, facts, reason: why.html ? prose(why.html) : null, planned: why.planned === true, ...(why.where ? { where: why.where } : {}), elsewhere: s.elsewhere && a.url ? { url: a.url, source: a.source } : null, acts: s.acts };
    }
    case 'gate':
      return { form: 'gate', row: s.row, gate: gateFace(s.gate), acts: s.acts };
    case 'review':
      return { form: 'review', row: s.row, review: s.review, acts: s.acts };
    case 'mention':
      return { form: 'mention', row: s.row, mention: { text: s.mention.text, documentName: s.mention.documentName, link: s.mention.link }, acts: s.acts };
    case 'check':
      return { form: 'check', row: s.row, item: item(s.item), run: s.run ? { summary: s.run.summary, proof: s.run.proof } : null, proof: s.proof, acts: s.acts, end: s.end, closed: s.closed, ...(s.step ? { step: s.step } : {}) };
  }
}
