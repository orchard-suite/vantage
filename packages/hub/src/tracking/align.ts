/**
 * Alignment (VAN-3151): an item weighed against what its program wrote
 * down, its spine, its accepted records, the standard that reaches it, and
 * its roadmap. It is asked twice: of the problem when an ask arrives, and of
 * the fix when its plan is shaped. The hub reads no meaning: an agent or a
 * person of the item's space weighs it and writes the verdict here, as an
 * `aligned` event, so the history says who weighed what. An alignment
 * stands while the item reads as it did when it was weighed; a new title or
 * body ends it. The gate reads it for the moves the hub weighs (gate.ts),
 * and a verdict against a quoted line is what lets a triage agent decline
 * alone (VAN-3149).
 */
import { tooLong } from '@vantage/model/too-long';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { badRequest } from '../http.ts';
import { personLabels } from '../auth/people.ts';
import { agentLabels } from '../auth/agents.ts';
import { requireDecision } from '../decisions/read.ts';
import { refOf } from '../decisions/repo.ts';
import { seamTexts } from '../conflicts/seams.ts';
import { findItem, requireAuthor } from './access.ts';
import { membersOf, namedBy } from './gate.ts';
import type { ItemState } from './state.ts';
import { commit, repeat, type WriteAnswer } from './write.ts';
import { alignedText } from './event-text.ts';
import { VERDICTS, type Aligned, type CitedLine, type Verdict } from './align-shape.ts';
import { NEWEST } from './align-read.ts';

/** A brief a person reads in two minutes. */
export const BRIEF_MAX = 1600;
/** A quoted line: long enough to be the line's own words, short enough to be one line. */
export const QUOTE_MIN = 12;
export const QUOTE_MAX = 300;

export interface AlignInput {
  readonly verdict: string;
  readonly brief: string;
  /** For a verdict against: the record that decided the line, and the line's words. */
  readonly line?: { readonly record: string; readonly quote: string } | undefined;
}

/** An alignment as the card, the text, and the gate read it. */
export interface Alignment extends Aligned {
  readonly by: string;
  readonly at: string;
  /** The item still reads as it did when it was weighed. */
  readonly current: boolean;
}

/** Text as a quote is compared: no markup, one case, one space between words. */
const plain = (s: string): string =>
  s
    .replace(/\[\[[^\]|]*\|?([^\]]*)\]\]/g, '$1')
    .replace(/[*`_>#]/g, '')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

/** The line a verdict goes against: a record the caller reads, accepted, whose own words or whose seam on its spine hold the quote. */
async function citedLine(ctx: AppContext, p: Principal, input: NonNullable<AlignInput['line']>): Promise<CitedLine> {
  const quote = input.quote?.trim() ?? '';
  if (quote.length < QUOTE_MIN) throw badRequest(`line.quote is the line's own words, at least ${QUOTE_MIN} characters of them`);
  if (quote.length > QUOTE_MAX) throw badRequest(tooLong('quote', quote.length, `line.quote is one line, at most ${QUOTE_MAX} characters`));
  const { row } = await requireDecision(ctx, p, input.record?.trim() ?? '', 'viewer');
  const ref = refOf(row);
  if (row.status !== 'accepted') throw badRequest(`${ref} is ${row.status}; a line an item goes against is in force, so its record is accepted`);
  const own = [row.title, row.position?.line ?? '', row.context, row.decision, row.consequences];
  const texts = [...own, ...(await seamTexts(ctx, ctx.db, p.orgId, row.workspace_id, row.id))];
  const wanted = plain(quote);
  if (!texts.some((t) => plain(t).includes(wanted))) throw badRequest(`line.quote is not in ${ref}, nor on a seam of its spine that cites it; quote the line's own words (vantage_read ${ref}#decision)`);
  return { record: row.id, ref, quote };
}

/** Writes how an item weighs against its program's lines. It changes nothing on the item. */
export async function align(ctx: AppContext, p: Principal, ref: string, input: AlignInput, key: string | undefined): Promise<WriteAnswer> {
  const again = await repeat(ctx, p, key);
  if (again) return again;
  const f = await findItem(ctx, p, ref);
  requireAuthor(f);
  const s = f.item;
  if (!(VERDICTS as readonly string[]).includes(input.verdict)) throw badRequest(`verdict is one of ${VERDICTS.join(', ')}`);
  const verdict = input.verdict as Verdict;
  const brief = input.brief?.trim() ?? '';
  if (!brief) throw badRequest('an alignment says what the weighing found in its brief (guide#alignment)');
  if (brief.length > BRIEF_MAX) throw badRequest(tooLong('brief', brief.length, `a brief is read in two minutes, at most ${BRIEF_MAX} characters`));
  if (input.line && verdict === 'fits') throw badRequest('line names the line an item goes against; a verdict of fits names none');
  const line = input.line ? await citedLine(ctx, p, input.line) : undefined;
  const data: Aligned = { verdict, brief, ...(line ? { line } : {}) };
  const def = f.kind.definition;
  const members = await membersOf(ctx.db, p.orgId, def);
  return commit({ ctx, p, key }, s.id, async () => ({
    events: [{ id: s.id, data: { type: 'aligned', ...data } }],
    line: `${s.key} weighed against its program's lines: ${alignedText(data)}; it stands until ${s.key}'s title or body changes`,
    key: s.key,
    named: (x: ItemState) => namedBy(def, x, members),
  }));
}

/** The newest alignment written on an item, and whether it still stands. */
export async function alignmentOn(db: Db, item: Pick<ItemState, 'id'>): Promise<Alignment | undefined> {
  const row = await maybe<{ data: Aligned; actor_id: string | null; agent_id: string | null; at: Date; current: boolean }>(db, NEWEST, [item.id]);
  if (!row) return undefined;
  const by = row.agent_id ? ((await agentLabels(db, [row.agent_id])).get(row.agent_id) ?? 'an agent') : row.actor_id ? ((await personLabels(db, [row.actor_id])).get(row.actor_id) ?? 'someone') : 'the hub';
  const d = row.data;
  return { verdict: d.verdict, brief: d.brief, ...(d.line ? { line: d.line } : {}), by, at: row.at.toISOString(), current: row.current };
}

/** The card's line for an item's alignment, when it was weighed. */
export function alignedLine(key: string, a: Alignment | undefined): { aligned?: string } {
  if (!a) return {};
  const head = a.verdict === 'fits' ? 'fits' : a.line ? `against ${a.line.ref}` : 'against';
  return { aligned: `${head}, by ${a.by} on ${a.at.slice(0, 10)}${a.current ? '' : '; it changed since, so this no longer stands'} (${key}#alignment)` };
}

/** An item's alignment in full, for its `#alignment` part. */
export function alignmentText(key: string, a: Alignment | undefined): string {
  if (!a) return `${key} was not weighed against its program's lines; guide#alignment says when one is, and how`;
  const lines = [
    `${key} alignment: ${a.verdict === 'fits' ? 'it fits' : 'it goes against a line'}, by ${a.by} on ${a.at.slice(0, 10)}${a.current ? '' : `; ${key} changed since, so this no longer stands`}`,
    ...(a.line ? [`line: ${a.line.ref} "${a.line.quote}"`] : []),
    '',
    a.brief,
  ];
  return lines.join('\n');
}

/** How many declined items of a space cite each line (VAN-3149): a line that keeps being hit may be a line to change. */
export interface LinePressure {
  readonly record: string;
  readonly ref: string;
  readonly quote: string;
  readonly declines: number;
  /** The declined items that cite it, newest first. */
  readonly keys: readonly string[];
}

/** The declines of a workspace by the line each cites: every parked item whose newest alignment goes against a quoted line. */
export async function declinesByLine(db: Db, workspaceIds: readonly string[], kindId?: string): Promise<LinePressure[]> {
  if (!workspaceIds.length) return [];
  const rows = await db.query<{ key: string; data: Aligned }>(
    `select i.key, a.data from items i
       join lateral (select e.data from item_events e where e.item_id = i.id and e.type = 'aligned' order by e.position desc limit 1) a on true
      where i.workspace_id = any($1::text[]) and ($2::text is null or i.kind_id = $2) and i.class = 'parked' and a.data ->> 'verdict' = 'against' and a.data ? 'line'
      order by i.updated_at desc`,
    [[...new Set(workspaceIds)], kindId ?? null],
  );
  const out = new Map<string, { record: string; ref: string; quote: string; keys: string[] }>();
  for (const r of rows) {
    const l = r.data.line!;
    const k = `${l.record}\n${plain(l.quote)}`;
    const hit = out.get(k) ?? { record: l.record, ref: l.ref, quote: l.quote, keys: [] };
    hit.keys.push(r.key);
    out.set(k, hit);
  }
  return [...out.values()].map((v) => ({ ...v, declines: v.keys.length })).sort((a, b) => b.declines - a.declines || a.ref.localeCompare(b.ref));
}

/** A kind's declines by line, as its `#declines` part reads. */
export function declinesText(at: string, rows: readonly LinePressure[]): string {
  if (!rows.length) return `${at} declines by line: none of its declined items quotes a line it goes against`;
  const total = rows.reduce((n, r) => n + r.declines, 0);
  return [
    `${at} declines by line: ${total} declined item${total === 1 ? '' : 's'} quote${total === 1 ? 's' : ''} ${rows.length} line${rows.length === 1 ? '' : 's'}; a line hit often may be a line to change`,
    ...rows.map((r) => `  ${r.declines}  ${r.ref} "${r.quote}"  ${r.keys.slice(0, 8).join(', ')}${r.keys.length > 8 ? `, and ${r.keys.length - 8} more` : ''}`),
  ].join('\n');
}
