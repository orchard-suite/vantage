/**
 * A decision record's text form: a short header of its fields, then its
 * sections as Markdown. `## Decision` is what its person decided and
 * alone binds; `## Design` is what the writing agent worked out (VAN-0015). It is what an agent reads, patches, and writes,
 * and what a working copy keeps as a file. Reading a record and writing
 * the same text back changes nothing: a write is compared with the text as
 * it stands, and only the fields that differ are sent on.
 */
import { stringify } from 'yaml';
import { parseHeader } from './header.ts';
import { dayOf } from '../day.ts';
import { badRequest } from '../http.ts';
import { marksOf as touchesOf, type Marks } from '../tracking/footing.ts';
import { SupportSchema, type SupportLine } from '@vantage/model';
import { InheritSchema, PositionSchema, RetireSchema, type Retire, type Alternative, type Decision, type DecisionCreate, type DecisionPatch, type DecisionStatus, type GovernsInput, type InheritInput, type Position } from '../decisions/types.ts';
import { AskError, askOf, type RecordAsk } from '../decisions/ask.ts';

const SECTIONS = ['Context', 'Decision', 'Design', 'Consequences', 'Alternatives considered'] as const;

/** What a record's text says, as the fields a write may set. */
export interface RecordFields {
  readonly title: string;
  readonly status: DecisionStatus;
  readonly category: number;
  readonly decidedOn: string | undefined;
  readonly updatedOn: string | undefined;
  readonly deciders: readonly string[];
  readonly authors: readonly string[];
  readonly owner: string | undefined;
  /** The batch it was drafted in with like records. */
  readonly batch: string | undefined;
  /** What it asks the person it waits on (VAN-0024). */
  readonly ask: RecordAsk | undefined;
  readonly position: Position | null;
  readonly related: readonly string[];
  readonly governs: readonly GovernsInput[];
  readonly context: string;
  readonly decision: string;
  readonly design: string;
  /** The words of its person the Decision rests on. */
  readonly said: readonly string[];
  readonly consequences: string;
  readonly alternatives: readonly Alternative[];
  readonly supersedes: string | undefined;
  readonly supersededBy: string | undefined;
  /** Write only, always refused: a record never amends another (VAN-3087). */
  readonly amends: readonly string[];
  readonly inherits: readonly InheritInput[];
  readonly retires: readonly Retire[];
  /** What it rests on: a line for each reason (VAN-3221). */
  readonly restsOn: readonly SupportLine[];
  /** Write only: the writer changes none of the records on its seams it does not name (VAN-3072). */
  readonly changes: 'none' | undefined;
  /** Write only: the words of the old record's Decision a successor abandons, its 180 (VAN-3087). */
  readonly reverses: string | undefined;
  /** Write only: the records whose Decision, in force, this change carries in (VAN-0015). */
  readonly carries: readonly string[];
  /** Write only: the writer's mark on each approved item the write would make stale (VAN-3111). */
  readonly touches: Marks | undefined;
  /** Write only: each record it leans on whose Design nobody has run, built on for its Decision alone (VAN-0015). */
  readonly builds: Readonly<Record<string, 'decision'>> | undefined;
  /** Kept by the records that name this one; a write never changes them. */
  readonly refinedBy: readonly string[];
  readonly departedBy: readonly string[];
}

/** The other ends of typed relations: header keys a record shows but only the naming record changes. */
const BACK = [
  ['refinedBy', 'refined_by', 'inherits (stance: refines)'],
  ['departedBy', 'departed_by', 'inherits (stance: departs)'],
] as const;

const governsText = (g: { workspace?: string; document: string; box?: string | undefined; view?: string | undefined }): string => `${g.workspace ? `${g.workspace}/` : ''}${g.document} ${g.box !== undefined ? `box ${g.box}` : `view ${g.view}`}`;

/** A position as the header writes it: the line, its binding word, and who it binds, then only what differs from the defaults. */
function positionHeader(x: Position): Record<string, unknown> {
  const r = x.reach;
  const reach = { ...(r.below ? {} : { below: false }), ...(r.facets.length ? { facets: [...r.facets] } : {}), ...(r.paths.length ? { paths: [...r.paths] } : {}) };
  return {
    line: x.line,
    binding: x.binding,
    binds: [...x.binds],
    ...(x.locked ? { locked: true } : {}),
    ...(Object.keys(reach).length ? { reach } : {}),
    ...(x.topic !== undefined ? { topic: x.topic } : {}),
    ...(x.enforced_by.length ? { enforced_by: [...x.enforced_by] } : {}),
    ...(x.checked_by.length ? { checked_by: [...x.checked_by] } : {}),
  };
}

/** Reads a header's position block; the schema fills its defaults, so two texts that say the same compare equal. */
function positionOf(value: unknown): Position | null {
  if (value === undefined || value === null) return null;
  const r = PositionSchema.safeParse(value);
  if (!r.success) throw badRequest(`position does not read: ${r.error.issues.map((i) => `${['position', ...i.path].join('.')}: ${i.message}`).join('; ')} (guide#standards)`);
  return r.data;
}

/** A record's text; with `url`, its page on the hub (VAN-0005), which a write ignores, as it ignores `accepted`. */
export function recordText(d: Decision, url?: string): string {
  const header: Record<string, unknown> = {
    record: d.ref,
    id: d.machineRef,
    ...(url ? { url } : {}),
    title: d.title,
    status: d.status,
    category: d.category,
    ...(d.decidedOn ? { decided: d.decidedOn } : {}),
    updated: d.updatedOn,
    ...(d.authors.length ? { authors: [...d.authors] } : {}),
    ...(d.owner ? { owner: d.owner } : {}),
    deciders: [...d.deciders],
    ...(d.batch ? { batch: d.batch } : {}),
    // What it asks the person it waits on (VAN-0024): the question, the choices with their cost, the pick, and the choice accepting decides.
    ...(d.ask ? { ask: d.ask } : {}),
    // Kept by the hub while the new owner rules on a move to another scope (VAN-3073); a write ignores it.
    ...(d.promotion ? { promotion: { to: d.promotion.to, owner: d.promotion.owner, ...(d.promotion.by ? { asked_by: d.promotion.by } : {}), at: d.promotion.at } } : {}),
    // A change its writer may not make alone, waiting on the record's rulers (VAN-3087); a write ignores it.
    ...(d.revision ? { revision: { proposed_by: d.revision.by ?? 'a person no longer on the hub', ...(d.revision.via ? { via: d.revision.via } : {}), at: d.revision.at, why: d.revision.why, changes: [...d.revision.fields], ...(d.revision.moved ? { moved: true } : {}), ...(d.revision.clash ? { clash: true, since: [...d.revision.clash] } : {}), ...(d.revision.touches ? { touches: { ...d.revision.touches } } : {}), diff: [...d.revision.diff] } } : {}),
    // Worked out by the hub from the record's ruling policy (VAN-2016); a write ignores it.
    ...(d.waitsOn ? { waits_on: { rulers: [...d.waitsOn.rulers], needs: d.waitsOn.needs, ...(d.waitsOn.approvals.length ? { approved_by: d.waitsOn.approvals.map((a) => (a.for ? `${a.by} for ${a.for}` : a.by)) } : {}), ...(d.waitsOn.escalated ? { escalated: true } : {}), ...(d.waitsOn.suggested ? { suggested: { ruling: d.waitsOn.suggested.ruling, by: d.waitsOn.suggested.by, at: d.waitsOn.suggested.at, note: d.waitsOn.suggested.note } } : {}) } } : {}),
    // Kept by the hub from the write or ruling that made it accepted; a write ignores it.
    ...(d.accepted ? { accepted: { by: d.accepted.by ?? 'a person no longer on the hub', ...(d.accepted.via ? { via: d.accepted.via } : {}), at: d.accepted.at } } : {}),
    ...(d.position ? { position: positionHeader(d.position) } : {}),
    // What its person said, which its Decision rests on (VAN-0015), word for word to its deciders alone (VAN-0030).
    ...(d.said.length ? { said: [...d.said] } : {}),
    // The same lines as the hub reworded them, for every reader (VAN-0030); kept by the hub, and a write ignores it.
    ...(d.words.some((w) => w) ? { words: d.words.filter((w) => w) } : {}),
    // Worked out by the hub from the work that follows the record; a write ignores it.
    ...(d.unproven ? { unproven: d.unproven } : {}),
    // The better ways agents found, waiting on its rulers (VAN-0015); kept by the hub, and a write ignores it.
    ...(d.challenges.length ? { challenges: d.challenges.map((c) => ({ at: `conflicts/${c.number}`, passage: c.passage, ...(c.by ? { replaced_by: c.by.ref } : { better: c.better ?? '' }), ...(c.changes ? { changes: c.changes } : {}) })) } : {}),
    ...(d.related.length ? { related: d.related.map((r) => r.ref) } : {}),
    ...(d.inherits.length ? { inherits: d.inherits.map((i) => ({ line: i.line.ref, stance: i.stance, edition: i.edition })) } : {}),
    ...(d.retires.length ? { retires: d.retires.map((r) => ({ name: r.name, use: r.use })) } : {}),
    // What the decision rests on, a line for each reason (VAN-3221).
    ...(d.restsOn.length ? { rests_on: d.restsOn.map(inOrder) } : {}),
    ...(d.governs.length ? { governs: d.governs.map(governsText) } : {}),
    ...(d.supersedes ? { supersedes: d.supersedes.ref } : {}),
    ...(d.supersededBy ? { superseded_by: d.supersededBy.ref } : {}),
    ...(d.refinedBy.length ? { refined_by: d.refinedBy.map((r) => r.ref) } : {}),
    ...(d.departedBy.length ? { departed_by: d.departedBy.map((r) => r.ref) } : {}),
  };
  const body = [
    '## Context',
    '',
    d.context.trim(),
    '',
    '## Decision',
    '',
    d.decision.trim(),
    ...(d.design.trim() ? ['', '## Design', '', d.design.trim()] : []),
    '',
    '## Consequences',
    '',
    d.consequences.trim(),
    ...(d.alternatives.length ? ['', '## Alternatives considered', '', ...d.alternatives.flatMap((a, i) => [...(i ? [''] : []), `### ${a.option}`, '', a.rejected.trim()])] : []),
  ];
  return `---\n${stringify(header, { lineWidth: 0 })}---\n\n${body.join('\n')}\n`;
}

/** The header's fields an edit by old text never means while the words stand elsewhere: those the hub keeps, then its person's own words. */
export const KEPT_RECORD = { hub: ['record', 'id', 'url', 'promotion', 'revision', 'waits_on', 'accepted', 'words', 'unproven', 'challenges', 'refined_by', 'departed_by'], quoted: ['said'] } as const;

/** A blank record an agent fills in, for a registry's outline. */
export const RECORD_TEMPLATE = `---
title: What was decided, as a short sentence
status: accepted
category: 3
decided: 2026-01-31
authors: [Who drafted it; you when left out]
owner: The one person who holds its authority; the scope's steward when left out
deciders: [The people who decide it; a proposal waits on them, else on its owner]
said: ["What its person said, in their own words, or the choice they picked as it was put to them"]
ask:  # on a proposal: what it asks the person it waits on, in plain words
  question: What it is about, with an everyday example, then the question itself
  choices:
    - { label: Yes, line: What it does and what it costs, decides: true, pick: true, because: Why you pick it }
    - { label: No, line: What it does and what it costs }
related: []
governs: []
---

## Context

## Decision

Only what its person decided. It alone binds.

## Design

What you worked out: the mechanism, the names, the numbers. Advice any agent betters, with a reason.

## Consequences

## Alternatives considered

### An option not taken

Why it was not chosen.
`;

function governsOf(value: unknown): GovernsInput[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw badRequest('governs is a list, one line per box or view: workspace/document box <id>');
  return value.map((g) => {
    if (typeof g === 'object' && g !== null) return g as GovernsInput;
    const m = /^(\S+)\s+(box|view)\s+(\S+)$/.exec(String(g).trim());
    if (!m) throw badRequest(`governs: "${String(g)}" is not "workspace/document box <id>" or "workspace/document view <id>"`);
    return m[2] === 'box' ? { document: m[1]!, box: m[3]! } : { document: m[1]!, view: m[3]! };
  });
}

const strings = (value: unknown, what: string): string[] => {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw badRequest(`${what} is a list`);
  return value.map((v) => String(v).trim()).filter(Boolean);
};

const link = (value: unknown, what: string): string | undefined => {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string') throw badRequest(`${what} names one record: ${what}: SHOP-2002`);
  return value.trim();
};

function inheritsOf(value: unknown): InheritInput[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw badRequest('inherits is a list, one entry per inherited line: { line: PAY-3001, stance: builds, edition: payments@4 } (guide#standards)');
  return value.map((v, i) => {
    const r = InheritSchema.safeParse(v);
    if (!r.success) throw badRequest(`inherits.${i} does not read: ${r.error.issues.map((x) => `${x.path.join('.') || 'entry'}: ${x.message}`).join('; ')} (guide#standards)`);
    return r.data;
  });
}

function retiresOf(value: unknown): Retire[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw badRequest('retires is a list, one entry per name the record retires: { name: "`people: true`", use: "`who: [...]`" } (guide#decision-records-in-a-hub)');
  return value.map((v, i) => {
    const r = RetireSchema.safeParse(v);
    if (!r.success) throw badRequest(`retires.${i} does not read: ${r.error.issues.map((x) => `${x.path.join('.') || 'entry'}: ${x.message}`).join('; ')}`);
    return r.data;
  });
}

/** A line's fields in the order a reader wants them: what it is, where it is from, and what it says. */
const inOrder = (l: SupportLine): SupportLine => ({ kind: l.kind, leaf: l.leaf, from: l.from, quote: l.quote, says: l.says, by: l.by, field: l.field, read: l.read });

function restsOf(value: unknown): SupportLine[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw badRequest('rests_on is a list, one line for each reason: { kind: measurement, from: SHOP-2001#context, says: "..." } (guide#claims-and-what-they-rest-on)');
  return value.map((v, i) => {
    const r = SupportSchema.safeParse(v);
    if (!r.success) throw badRequest(`rests_on.${i} does not read: ${r.error.issues.map((x) => `${x.path.length ? `${x.path.join('.')}: ` : ''}${x.message}`).join('; ')} (guide#claims-and-what-they-rest-on)`);
    return r.data;
  });
}

function buildsOf(value: unknown): Record<string, 'decision'> | undefined {
  if (value === undefined || value === null) return undefined;
  const entries = typeof value === 'object' && !Array.isArray(value) ? Object.entries(value as Record<string, unknown>) : undefined;
  if (!entries || entries.some(([, v]) => v !== 'decision')) throw badRequest('builds names each record this one leans on whose Design nobody has run, and says it builds on that Decision alone: builds: { SHOP-2001: decision } (guide#a-records-two-parts)');
  return entries.length ? Object.fromEntries(entries.map(([k]) => [k, 'decision' as const])) : undefined;
}

function changesOf(value: unknown): 'none' | undefined {
  if (value === undefined || value === null) return undefined;
  if (value !== 'none') throw badRequest('changes takes one word: changes: none says the record changes none of the records on its seams it does not name; change those it changes in place and name them in related, or supersede one it reverses');
  return 'none';
}

const ownerOf = (value: unknown): string | undefined => {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string') throw badRequest('owner names one person, by email: owner: someone@example.com');
  return value.trim();
};

const batchOf = (value: unknown): string | undefined => {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string') throw badRequest('batch names the batch in words, the same for every record drafted in it: batch: Criticality per program, 2026-12');
  return value.trim();
};

/** The ask, checked, or a refusal that names the whole shape. */
function askIn(value: unknown): RecordAsk {
  try {
    return askOf(value);
  } catch (err) {
    if (err instanceof AskError) throw badRequest(err.message);
    throw err;
  }
}

const day = (value: unknown): string | undefined => (value === undefined || value === null || value === '' ? undefined : value instanceof Date ? value.toISOString().slice(0, 10) : String(value));

/** Reads a record's text form. Throws 400 with what is wrong when it is not one. */
export function parseRecordText(text: string): RecordFields {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text.replace(/^﻿/, ''));
  if (!m) throw badRequest('a record starts with a header between two --- lines: title, status, category, decided, deciders (guide#decision-records-in-a-hub)');
  let header: Record<string, unknown>;
  try {
    header = (parseHeader(m[1]!) ?? {}) as Record<string, unknown>;
  } catch (err) {
    throw badRequest(`the record's header does not parse: ${(err as Error).message}`);
  }
  if (typeof header !== 'object' || Array.isArray(header)) throw badRequest("the record's header is a map of fields");
  const sections: Record<string, string[]> = {};
  let current: string | undefined;
  for (const line of m[2]!.split(/\r?\n/)) {
    const h = /^##\s+(.+?)\s*$/.exec(line);
    const name = h ? SECTIONS.find((s) => s.toLowerCase() === h[1]!.toLowerCase()) : undefined;
    if (name) {
      current = name;
      sections[name] = [];
    } else if (current) sections[current]!.push(line);
    else if (line.trim()) throw badRequest(`text before the first section: "${line.trim().slice(0, 60)}". A record's sections are ## Context, ## Decision, ## Design, ## Consequences, ## Alternatives considered`);
  }
  const section = (name: (typeof SECTIONS)[number]): string => (sections[name] ?? []).join('\n').trim();
  const alternatives: Alternative[] = [];
  for (const line of sections['Alternatives considered'] ?? []) {
    const h = /^###\s+(.+?)\s*$/.exec(line);
    if (h) alternatives.push({ option: h[1]!, rejected: '' });
    else if (alternatives.length) alternatives[alternatives.length - 1] = { option: alternatives[alternatives.length - 1]!.option, rejected: `${alternatives[alternatives.length - 1]!.rejected}\n${line}` };
    else if (line.trim() && line.trim() !== '_None recorded._') throw badRequest('under ## Alternatives considered, each option is a ### heading with why it was rejected below it');
  }
  if (header['alignment'] !== undefined) throw badRequest('alignment is retired: say how the record stands against another standard in its Context, and give the line it sets for its own scope as position: (guide#standards)');
  const status = String(header['status'] ?? 'accepted').toLowerCase() as DecisionStatus;
  return {
    title: String(header['title'] ?? '').trim(),
    status,
    category: Number(header['category']),
    decidedOn: day(header['decided']),
    updatedOn: day(header['updated']),
    deciders: strings(header['deciders'], 'deciders'),
    authors: strings(header['authors'], 'authors'),
    owner: ownerOf(header['owner']),
    batch: batchOf(header['batch']),
    ask: header['ask'] === undefined || header['ask'] === null ? undefined : askIn(header['ask']),
    position: positionOf(header['position']),
    related: strings(header['related'], 'related'),
    governs: governsOf(header['governs']),
    context: section('Context'),
    decision: section('Decision'),
    design: section('Design'),
    said: strings(header['said'], 'said'),
    consequences: section('Consequences'),
    alternatives: alternatives.map((x) => ({ option: x.option, rejected: x.rejected.trim() })),
    supersedes: link(header['supersedes'], 'supersedes'),
    supersededBy: link(header['superseded_by'], 'superseded_by'),
    amends: strings(header['amends'], 'amends'),
    inherits: inheritsOf(header['inherits']),
    retires: retiresOf(header['retires']),
    restsOn: restsOf(header['rests_on']),
    changes: changesOf(header['changes']),
    reverses: typeof header['reverses'] === 'string' && header['reverses'].trim() ? header['reverses'].trim() : undefined,
    carries: strings(header['carries'], 'carries'),
    touches: touchesOf(header['touches']),
    builds: buildsOf(header['builds']),
    refinedBy: strings(header['refined_by'], 'refined_by'),
    departedBy: strings(header['departed_by'], 'departed_by'),
  };
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** The fields in which `next` differs from `current`, as a patch; empty when none do. */
export function changedFields(current: RecordFields, next: RecordFields): DecisionPatch {
  if (next.category !== current.category) throw badRequest('a record changes its category by moving: vantage_tool vantage_decision_move');
  const patch: Record<string, unknown> = {};
  // A supersede link is set once, on a record that has none, and then stays.
  for (const [k, key] of [['supersededBy', 'superseded_by'], ['supersedes', 'supersedes']] as const) {
    if (next[k] === current[k]) continue;
    if (current[k] !== undefined) throw badRequest(`${key}: ${current[k]} stays; a supersede link is never changed or taken off`);
    patch[k] = next[k];
  }
  if (next.status !== current.status && next.status === 'superseded' && patch['supersededBy'] === undefined) throw badRequest('a record is superseded by writing the record that replaces it (vantage_tool vantage_decision_supersede), or, when that record exists, by naming it: status: superseded with superseded_by: SHOP-2002');
  if (next.title !== current.title) patch['title'] = next.title;
  if (next.status !== current.status) patch['status'] = next.status;
  if (next.decidedOn !== current.decidedOn && next.decidedOn !== undefined) patch['decidedOn'] = next.decidedOn;
  if (next.updatedOn !== current.updatedOn && next.updatedOn !== undefined) patch['updatedOn'] = next.updatedOn;
  if (!same(next.deciders, current.deciders)) patch['deciders'] = next.deciders;
  if (!same(next.authors, current.authors)) patch['authors'] = next.authors;
  if (next.owner !== current.owner) patch['owner'] = next.owner ?? null;
  if (next.batch !== current.batch) patch['batch'] = next.batch ?? null;
  if (!same(next.ask, current.ask)) patch['ask'] = next.ask ?? null;
  if (!same(next.position, current.position)) patch['position'] = next.position;
  if (!same(next.related, current.related)) patch['related'] = next.related;
  if (!same(next.governs, current.governs)) patch['governs'] = next.governs;
  if (!same(next.amends, current.amends)) patch['amends'] = next.amends;
  if (!same(next.inherits, current.inherits)) patch['inherits'] = next.inherits;
  if (!same(next.retires, current.retires)) patch['retires'] = next.retires;
  if (!same(next.restsOn.map(inOrder), current.restsOn.map(inOrder))) patch['restsOn'] = next.restsOn;
  for (const [k, key, kept] of BACK) if (!same(next[k], current[k])) throw badRequest(`${key} is kept by the records that name this one, in their ${kept}; change it there`);
  for (const k of ['context', 'decision', 'design', 'consequences'] as const) if (next[k] !== current[k]) patch[k] = next[k];
  if (!same(next.said, current.said)) patch['said'] = next.said;
  if (!same(next.alternatives, current.alternatives)) patch['alternatives'] = next.alternatives;
  // changes: none answers the seam check of this write only; it is never kept, so it alone changes nothing.
  if (next.changes && Object.keys(patch).length) patch['changes'] = next.changes;
  // reverses answers the reversal check of a supersede link set by this write only (VAN-3087).
  if (next.reverses && (patch['supersededBy'] !== undefined || patch['supersedes'] !== undefined)) patch['reverses'] = next.reverses;
  // carries backs a changed Decision with Decisions already in force, for this write only (VAN-0015).
  if (next.carries.length && patch['decision'] !== undefined) patch['carries'] = next.carries;
  // touches answers the footing check of this write only, the same way (VAN-3111).
  if (next.touches && Object.keys(patch).length) patch['touches'] = next.touches;
  // builds answers the unproven check of this write only, the same way (VAN-0015).
  if (next.builds && Object.keys(patch).length) patch['builds'] = next.builds;
  return patch as DecisionPatch;
}

/** A new record's fields, from its text. */
export function createInput(f: RecordFields): DecisionCreate {
  if (!Number.isInteger(f.category)) throw badRequest("a new record's header names its category, a digit: category: 3");
  if (f.status !== 'proposed' && f.status !== 'accepted') throw badRequest('a new record is proposed or accepted');
  for (const [k, key, kept] of BACK) if (f[k].length) throw badRequest(`${key} is kept by the records that name this one, in their ${kept}; a new record has none`);
  if (f.supersedes !== undefined || f.supersededBy !== undefined) throw badRequest('a new record that replaces another is written with vantage_tool vantage_decision_supersede; an existing one names its successor with superseded_by');
  return {
    category: f.category,
    title: f.title,
    status: f.status,
    // A record written with no day was decided the day it is written.
    decidedOn: f.decidedOn ?? dayOf(),
    ...(f.updatedOn ? { updatedOn: f.updatedOn } : {}),
    deciders: [...f.deciders],
    ...(f.authors.length ? { authors: [...f.authors] } : {}),
    ...(f.owner ? { owner: f.owner } : {}),
    ...(f.batch ? { batch: f.batch } : {}),
    ...(f.ask ? { ask: f.ask } : {}),
    context: f.context,
    decision: f.decision,
    design: f.design,
    said: [...f.said],
    consequences: f.consequences,
    alternatives: [...f.alternatives],
    related: [...f.related],
    ...(f.position ? { position: f.position } : {}),
    governs: [...f.governs],
    ...(f.amends.length ? { amends: [...f.amends] } : {}),
    inherits: [...f.inherits],
    retires: [...f.retires],
    restsOn: [...f.restsOn],
    ...(f.changes ? { changes: f.changes } : {}),
    ...(f.builds ? { builds: f.builds } : {}),
    ...(f.touches ? { touches: f.touches } : {}),
  };
}
