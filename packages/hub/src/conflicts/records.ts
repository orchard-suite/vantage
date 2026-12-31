/**
 * Conflicts between records (VAN-3072), the widened conflicts of VAN-3019.
 * An agent files one at `conflicts` when two or more records say things
 * that cannot both hold: the passages side by side, the evidence, its pick
 * of how to settle it with a reason and how sure it is, and the case
 * against. The hub checks what code can be sure of (each record exists,
 * each passage is in its record, the pick can be applied) and runs no
 * model. The pick is the settlement the records' rulers accept; settle.ts
 * applies it. A conflict that names one record is a challenge to it
 * (VAN-0015, challenge.ts): the passage of its Decision and a better way.
 */
import { parse, stringify } from 'yaml';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { accessibleWorkspaces } from '../authz.ts';
import { audit, type Surface } from '../audit.ts';
import { badRequest, forbidden } from '../http.ts';
import { dayOf } from '../day.ts';
import { placedByIds, placedByRef, refOf, type PlacedRow } from '../decisions/repo.ts';
import { recordFields } from '../decisions/citations.ts';
import { rulersOf } from '../decisions/authority.ts';
import { lockStandards, type ConflictPassage, type ConflictPick, type ConflictRow } from '../standards/repo.ts';
import { personOf } from '../standards/steward.ts';
import { saysQuote } from '@vantage/model';
import { checkChallenge, refuseRepeat } from './challenge.ts';
import { holdLines } from '../graph/lines.ts';
import { GONE, REPLACED } from './replaced.ts';
import { applySwaps, fieldHolding, swapsOf, SWAPS_MAX } from './swaps.ts';

export { fieldHolding };

export const WAYS = ['amend', 'blend', 'none'] as const;
export const CONFIDENCE = ['sure', 'leaning', 'split'] as const;
/** What a ruler of a records conflict says: accept its pick, rule it not a conflict, or decline the pick and keep it open. */
export const RECORD_RULINGS = ['accept', 'none', 'decline', 'undo'] as const;
export type RecordRuling = (typeof RECORD_RULINGS)[number];

/** The sections below a records conflict's header, in order. */
const SECTIONS = ['Why', 'Evidence', 'Pick', 'Against'] as const;
type Section = (typeof SECTIONS)[number];

/** Fields the hub keeps; a write that changes one is refused. */
export const KEPT = ['conflict', 'state', 'records', 'passages', 'rulers', 'filed', 'filed_by', 'settled', 'dismissed', 'ruled_by', 'declined'] as const;

/** The words of a record a passage may quote: its title and its prose, as one text. */
const proseOf = (r: PlacedRow): string => recordFields(r).map(([, t]) => t).join('\n');

/** The text a challenge to one record starts from. */
export const CHALLENGE_TEMPLATE = `---
records: [PAY-3001]
passages:
  - record: PAY-3001
    quote: Every refund goes through the ledger.
pick:
  way: amend
  old: Every refund goes through the ledger.
  new: Every refund over the till limit goes through the ledger.
  confidence: leaning
---

## Why

What its person wanted, and why the record as written no longer gets it.

## Evidence

What you saw: the code, the numbers, the work that showed it.

## Pick

Why this way is better.

## Against

The best case for the record as it stands.
`;

/** The text the hub refuses with when a records conflict's header is not one. */
export const RECORDS_TEMPLATE = `---
records: [PAY-3001, PAY-3007]
passages:
  - record: PAY-3001
    quote: Every refund goes through the ledger.
  - record: PAY-3007
    quote: Small refunds are paid straight from the till.
pick:
  way: amend
  keep: PAY-3007
  amend: PAY-3001
  old: Every refund goes through the ledger.
  new: Every refund over the till limit goes through the ledger (PAY-3007).
  confidence: leaning
---

## Why

Why the passages cannot both hold.

## Evidence

What the code does today, and what cites each record.

## Pick

Why this way settles it.

## Against

The best case for another way.
`;

export interface RecordConflictText {
  readonly header: Record<string, unknown>;
  readonly sections: Readonly<Record<Section, string>>;
}

/** Reads a records conflict's text: its header and its four sections. */
export function readRecordText(text: string): RecordConflictText {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text.replace(/^﻿/, ''));
  if (!m) throw badRequest(`a conflict between records is a header between two --- lines, then ## Why, ## Evidence, ## Pick, and ## Against (guide#conflicts-between-records):\n${RECORDS_TEMPLATE}`);
  let header: unknown;
  try {
    header = parse(m[1]!) ?? {};
  } catch (err) {
    throw badRequest(`the conflict's header does not parse: ${(err as Error).message}`);
  }
  if (typeof header !== 'object' || header === null || Array.isArray(header)) throw badRequest("the conflict's header is a map of fields");
  const found: Partial<Record<Section, string[]>> = {};
  let at: Section | undefined;
  for (const line of m[2]!.split(/\r?\n/)) {
    const h = /^##\s+(.+?)\s*$/.exec(line);
    const name = h ? SECTIONS.find((s) => s.toLowerCase() === h[1]!.toLowerCase()) : undefined;
    if (name) {
      at = name;
      found[name] = [];
    } else if (at) found[at]!.push(line);
    else if (line.trim()) throw badRequest(`text before the first section: "${line.trim().slice(0, 60)}". A conflict's sections are ## Why, ## Evidence, ## Pick, ## Against`);
  }
  const sections = Object.fromEntries(SECTIONS.map((s) => [s, (found[s] ?? []).join('\n').trim()])) as Record<Section, string>;
  return { header: header as Record<string, unknown>, sections };
}

/** The records a conflict names, in its order, each found and readable by the writer. */
async function recordsOf(db: Db, orgId: string, refs: unknown): Promise<PlacedRow[]> {
  if (!Array.isArray(refs) || !refs.length) throw badRequest('records: names two or more records that cannot all hold, records: [PAY-3001, PAY-3007], or the one record you challenge, records: [PAY-3001]');
  const rows: PlacedRow[] = [];
  for (const ref of refs.map(String)) {
    const row = await placedByRef(db, orgId, ref);
    if (!row) throw badRequest(`records: no record ${ref}`);
    if (rows.some((r) => r.id === row.id)) throw badRequest(`records: ${ref} is named twice`);
    rows.push(row);
  }
  return rows;
}

/** Checks the passages: each one a record of the conflict and words that record says, each record quoted at least once. */
function passagesOf(value: unknown, rows: readonly PlacedRow[]): ConflictPassage[] {
  if (!Array.isArray(value) || !value.length) throw badRequest('passages: lists the clashing words of each record: - { record: PAY-3001, quote: "..." }');
  const byRef = new Map(rows.map((r) => [refOf(r), r]));
  const out = value.map((v, i): ConflictPassage => {
    const x = (v ?? {}) as Record<string, unknown>;
    const row = typeof x['record'] === 'string' ? (byRef.get(x['record']) ?? rows.find((r) => r.id === x['record'])) : undefined;
    if (!row) throw badRequest(`passages.${i}.record is one of the conflict's records: ${[...byRef.keys()].join(', ')}`);
    const quote = typeof x['quote'] === 'string' ? x['quote'].trim() : '';
    if (quote.length < 8) throw badRequest(`passages.${i}.quote is the words ${refOf(row)} says, as its text has them`);
    // A Design binds nobody (VAN-0015), so it clashes with nothing and nobody rules on it: an agent betters it where it is.
    if (!saysQuote(proseOf(row), quote) && saysQuote(row.design, quote)) throw badRequest(`passages.${i}: "${quote.slice(0, 80)}" is in the Design of ${refOf(row)}, which binds nobody. Change it there, with a vantage_patch and a message that says why your way is better; no conflict and no ruling is needed (guide#a-records-two-parts)`);
    if (!saysQuote(proseOf(row), quote)) throw badRequest(`passages.${i}: ${refOf(row)} does not say "${quote.slice(0, 80)}"; quote its words as vantage_read ${refOf(row)} shows them`);
    return { record: row.id, quote };
  });
  const bare = rows.filter((r) => !out.some((p) => p.record === r.id));
  if (bare.length) throw badRequest(`passages: quote ${bare.map(refOf).join(', ')} too; each record shows the words that clash`);
  return out;
}

/** The swaps a pick's text names: `changes`, a list of old and new, or the one `old` and `new`. */
function swapsIn(x: Record<string, unknown>, ref: string): { old: string; new: string }[] {
  const list = x['changes'];
  if (list !== undefined && (x['old'] !== undefined || x['new'] !== undefined)) throw badRequest('pick names its passages one way: old and new for one passage, or changes: a list of old and new for several');
  if (list !== undefined && (!Array.isArray(list) || !list.length)) throw badRequest('pick.changes lists each passage the better way changes: - { old: "its exact words", new: "what it says instead" }');
  const given: unknown[] = Array.isArray(list) ? list : [{ old: x['old'], new: x['new'] }];
  if (given.length > SWAPS_MAX) throw badRequest(`pick.changes holds at most ${SWAPS_MAX} passages; a better way that changes more is a new record: pick blend, with by: the proposed record that replaces ${ref}`);
  return given.map((v, i) => {
    const s = (v ?? {}) as Record<string, unknown>;
    const old = typeof s['old'] === 'string' ? s['old'] : '';
    const next = typeof s['new'] === 'string' ? s['new'].trim() : '';
    const at = Array.isArray(list) ? `pick.changes.${i}.` : 'pick.';
    if (!old.trim() || !next) throw badRequest(`${at}old is the exact words of ${ref} the amendment replaces, and ${at}new what it says instead`);
    return { old, new: next };
  });
}

/** Checks a pick against the conflict's records: its way, the sides it names, and that it can be applied as it stands. */
export async function pickOf(db: Db, orgId: string, value: unknown, reason: string, rows: readonly PlacedRow[]): Promise<ConflictPick> {
  const x = (value ?? {}) as Record<string, unknown>;
  if (typeof value !== 'object' || value === null) throw badRequest('pick: says how to settle it: way (amend, blend, or none), the sides, and confidence (sure, leaning, or split)');
  const way = x['way'];
  if (!WAYS.includes(way as ConflictPick['way'])) throw badRequest(`pick.way is one of ${WAYS.join(', ')}: amend keeps one record and changes another's passage; blend is a proposed record that supersedes every side; none says they do not clash`);
  const confidence = x['confidence'];
  if (!CONFIDENCE.includes(confidence as ConflictPick['confidence'])) throw badRequest(`pick.confidence is one of ${CONFIDENCE.join(', ')}`);
  if (!reason) throw badRequest('## Pick says why this way settles it');
  const side = (key: string): PlacedRow => {
    const ref = x[key];
    const row = typeof ref === 'string' ? rows.find((r) => refOf(r) === ref || r.id === ref) : undefined;
    if (!row) throw badRequest(`pick.${key} is one of the conflict's records: ${rows.map(refOf).join(', ')}`);
    return row;
  };
  const base = { way: way as ConflictPick['way'], confidence: confidence as ConflictPick['confidence'], reason };
  if (way === 'none') return base;
  if (way === 'amend') {
    // A challenge names one record: it is the one that changes, and none stands against it.
    const keep = rows.length === 1 ? undefined : side('keep');
    const amend = !keep ? rows[0]! : x['amend'] === undefined && rows.length === 2 ? rows.find((r) => r.id !== keep.id)! : side('amend');
    if (amend.id === keep?.id) throw badRequest('pick.amend is another record than pick.keep');
    const [first, ...more] = swapsIn(x, refOf(amend));
    // Every passage is found once as the record stands by then, so the whole way applies in one act.
    const applied = applySwaps(amend, [first!, ...more]);
    if ('missing' in applied) throw badRequest(`${more.length ? `pick.changes.${applied.at}.old` : 'pick.old'} is not once, word for word, in the Context, Decision, or Consequences of ${refOf(amend)}${applied.at ? ' once the changes before it are made' : ''}: "${applied.missing.old.slice(0, 80)}". Copy it as vantage_read ${refOf(amend)} shows it`);
    return { ...base, ...(keep ? { keep: keep.id } : {}), amend: amend.id, old: first!.old, new: first!.new, ...(more.length ? { more } : {}) };
  }
  const by = typeof x['by'] === 'string' ? await placedByRef(db, orgId, x['by']) : undefined;
  if (!by) throw badRequest('pick.by names the proposed record that blends the sides and supersedes each: write it first (vantage_tool vantage_decision_supersede on one side), then name it');
  if (by.status !== 'proposed' && by.status !== 'accepted') throw badRequest(`pick.by: ${refOf(by)} is ${by.status}; a blend is a proposed record`);
  if (!rows.some((r) => r.id === by.supersedes_id)) throw badRequest(`pick.by: ${refOf(by)} supersedes none of the conflict's records; write it with vantage_decision_supersede on one of them`);
  const away = rows.filter((r) => r.registry_id !== by.registry_id);
  if (away.length) throw badRequest(`pick.by: ${refOf(by)} can supersede records of its own registry only, and ${away.map(refOf).join(', ')} sit in another; pick amend instead`);
  return { ...base, by: by.id };
}

/** Why a record that no longer stands is not challenged, and where the challenge belongs. */
async function goneText(db: Db, orgId: string, row: PlacedRow): Promise<string> {
  const next = row.superseded_by_id ? (await placedByIds(db, orgId, [row.superseded_by_id]))[0] : undefined;
  return `${refOf(row)} is ${row.status}${next ? `: ${refOf(next)} replaced it` : ''}, so it binds nobody and nobody rules on its words. ${next ? `Read ${refOf(next)}, and challenge it if it says the same thing` : 'Challenge a record that stands'}`;
}

/** The conflict's records' ids, sorted and joined: the same records are the same pair, whatever their order. */
export const pairOf = (rows: readonly { id: string }[]): string => rows.map((r) => r.id).sort().join(' ');

/** Files a new records conflict from its text; refused for a pair that is open already or was ruled not a conflict. */
export async function fileRecordConflict(ctx: AppContext, p: Principal, text: string, surface: Surface): Promise<{ number: number; message: string }> {
  if (!(await accessibleWorkspaces(ctx.db, p)).some((w) => w.role === 'author')) throw forbidden('filing a conflict needs the author role in a space');
  const { header, sections } = readRecordText(text);
  for (const k of KEPT) if (k !== 'records' && k !== 'passages' && header[k] !== undefined) throw badRequest(`${k} is kept by the hub; a new conflict names records, passages, and pick`);
  if (header['ruling'] !== undefined) throw badRequest("a new conflict carries no ruling; the records' rulers rule on it");
  const rows = await recordsOf(ctx.db, p.orgId, header['records']);
  // A record that no longer stands binds nobody, so it clashes with nothing and nobody rules on its words.
  const gone = rows.find((r) => GONE.includes(r.status));
  if (gone) throw badRequest(await goneText(ctx.db, p.orgId, gone));
  const passages = passagesOf(header['passages'], rows);
  for (const s of ['Why', 'Evidence', 'Against'] as const) if (!sections[s]) throw badRequest(`## ${s} is empty: ${s === 'Why' ? 'say why the passages cannot all hold' : s === 'Evidence' ? 'say what the code does today and what cites each record' : 'give the best case against the pick'}`);
  const pick = await pickOf(ctx.db, p.orgId, header['pick'], sections.Pick, rows);
  const challenged = rows.length === 1 ? rows[0]! : undefined;
  if (challenged) checkChallenge(challenged, passages, pick);
  const pair = pairOf(rows);
  const who = await personOf(ctx.db, p);
  const number = await ctx.db.transaction(async (tx) => {
    await lockStandards(tx, p.orgId);
    // Several challenges may wait on one record, each to its own words; the same words are challenged once.
    if (challenged) await refuseRepeat(tx, p.orgId, challenged, passages);
    const prior = challenged ? [] : await tx.query<{ number: number; state: string; note: string | null; ruled_at: Date | null }>("select number, state, note, ruled_at from standard_conflicts where org_id = $1 and kind = 'records' and pair = $2 and state in ('open', 'dismissed') order by number desc limit 1", [p.orgId, pair]);
    const was = prior[0];
    if (was?.state === 'open') throw badRequest(`conflicts/${was.number} already holds ${rows.map(refOf).join(' and ')}; read it, and patch its pick if yours is better`);
    if (was?.state === 'dismissed') throw badRequest(`conflicts/${was.number} was ruled not a conflict${was.ruled_at ? ` on ${dayOf(was.ruled_at)}` : ''}: ${was.note ?? ''}. It is not raised again`);
    const n = Number((await tx.query<{ n: number }>('select coalesce(max(number), 0) + 1 as n from standard_conflicts where org_id = $1', [p.orgId]))[0]!.n);
    await tx.query(
      "insert into standard_conflicts (org_id, number, kind, scope, lines, stewards, why, filed_by, filed_agent, passages, evidence, pick, against, pair) values ($1, $2, 'records', '', $3, '[]', $4, $5, $6, $7, $8, $9, $10, $11)",
      [p.orgId, n, JSON.stringify(rows.map((r) => r.id)), sections.Why, who, p.agent?.label ?? null, JSON.stringify(passages), sections.Evidence, JSON.stringify(pick), sections.Against, pair],
    );
    await holdLines(tx, { kind: 'conflict', id: `conflict:${p.orgId}:${n}`, orgId: p.orgId, workspaceId: null }, ['passage'], passages.map((x) => ({ claim: `conflict:${n}`, place: '', slot: 'passage', about: sections.Why, kind: 'quote', source_kind: 'record', source: x.record, quote: x.quote })));
    return n;
  });
  await audit(ctx.db, ctx.log, { orgId: p.orgId, who, what: 'record.conflict', surface, target: `conflicts/${number}`, details: { records: rows.map(refOf), way: pick.way, confidence: pick.confidence } });
  ctx.log.info('conflict.filed', { orgId: p.orgId, number, records: rows.map(refOf), way: pick.way, confidence: pick.confidence });
  // The whole better way is one challenge: its rulers rule once, and the record never stands half changed.
  const whole = pick.way === 'amend' && !pick.more?.length ? `. It changes one passage. When your better way changes more of ${refOf(challenged ?? rows[0]!)}, patch this pick now: changes: lists each old and new, so its rulers rule once (guide#challenging-a-record)` : '';
  if (challenged) return { number, message: `filed conflicts/${number}: a challenge to ${refOf(challenged)}, picked ${pick.way} (${pick.confidence}). It waits on the record's rulers; work to the record as it stands until they rule, and tell your person it waits${whole}` };
  return { number, message: `filed conflicts/${number}: ${rows.map(refOf).join(' and ')}, picked ${pick.way} (${pick.confidence}); it waits on the records' rulers` };
}

/** The people who rule every record of a conflict, as the hub names them. */
export async function conflictRulers(db: Db, orgId: string, rows: readonly PlacedRow[]): Promise<{ ids: string[]; names: string[] }> {
  const by = await rulersOf(db, orgId, rows);
  const ids = rows.length ? rows.map((r) => by.get(r.id) ?? []).reduce((a, b) => a.filter((x) => b.includes(x))) : [];
  const names = ids.length ? (await db.query<{ name: string }>('select coalesce(email, display_name, subject) as name from users where id = any($1::text[]) order by 1', [ids])).map((u) => u.name) : [];
  return { ids, names };
}

const day = (d: Date | null): string | undefined => (d ? dayOf(d) : undefined);

/** A records conflict's text: what an agent reads and patches. */
export async function recordConflictText(db: Db, orgId: string, c: ConflictRow): Promise<string> {
  const rows = await placedByIds(db, orgId, [...c.lines, ...(c.pick?.by ? [c.pick.by] : [])]);
  const byId = new Map(rows.map((r) => [r.id, r]));
  const ref = (id: string | undefined): string | undefined => (id ? (byId.has(id) ? refOf(byId.get(id)!) : id) : undefined);
  const ordered = c.lines.flatMap((id) => (byId.get(id) ? [byId.get(id)!] : []));
  const pick = c.pick;
  const header = {
    conflict: c.number,
    state: c.state,
    records: c.lines.map((id) => ref(id)),
    passages: (c.passages ?? []).map((x) => ({ record: ref(x.record), quote: x.quote })),
    ...(pick
      ? {
          pick: {
            way: pick.way,
            ...(pick.keep ? { keep: ref(pick.keep) } : {}),
            ...(pick.amend ? { amend: ref(pick.amend) } : {}),
            ...(pick.more?.length ? { changes: swapsOf(pick) } : { ...(pick.old !== undefined ? { old: pick.old } : {}), ...(pick.new !== undefined ? { new: pick.new } : {}) }),
            ...(pick.by ? { by: ref(pick.by) } : {}),
            confidence: pick.confidence,
          },
        }
      : {}),
    rulers: (await conflictRulers(db, orgId, ordered)).names,
    filed: day(c.filed_at),
    ...(c.filed_by ? { filed_by: c.filed_by } : {}),
    ...(c.ruling === 'declined' && c.state === 'open' ? { declined: c.note ?? '' } : {}),
    ...(c.state === 'settled' ? { settled: day(c.ruled_at), ruling: c.ruling, ...(c.note ? { note: c.note } : {}) } : {}),
    ...(c.state === 'dismissed' ? { dismissed: day(c.ruled_at), ruling: 'none', note: c.note ?? '' } : {}),
    ...(c.ruled_by && c.state !== 'open' ? { ruled_by: c.ruled_by } : {}),
  };
  const body = [`## Why\n\n${c.why.trim()}`, `## Evidence\n\n${(c.evidence ?? '').trim()}`, `## Pick\n\n${(pick?.reason ?? '').trim()}`, `## Against\n\n${(c.against ?? '').trim()}`].join('\n\n');
  return `---\n${stringify(header, { lineWidth: 0 })}---\n\n${body}\n`;
}

/** One line of the conflicts list for a records conflict. */
export function recordConflictLine(c: ConflictRow, refs: ReadonlyMap<string, string>): string {
  const one = c.lines.length === 1;
  const names = `${one ? 'a challenge to ' : ''}${c.lines.map((id) => refs.get(id) ?? id).join(' and ')}`;
  const where = c.state === 'open' ? `picked ${c.pick?.way ?? '?'} (${c.pick?.confidence ?? '?'})${c.ruling === 'declined' ? ', pick declined' : ''}, filed ${dayOf(c.filed_at)}` : c.state === 'dismissed' ? `${one ? 'ruled to stand' : 'not a conflict'} ${day(c.ruled_at)}` : c.ruling === REPLACED ? `closed by itself ${day(c.ruled_at)}, its record no longer stands` : `settled by ${c.ruling} ${day(c.ruled_at)}`;
  return `conflicts/${c.number}  ${c.state}  ${names}; ${where}`;
}
