/**
 * What a goal's record says since a day (VAN-3161): its notes, its
 * measures, and its owner's attestations, oldest first. A drafted field
 * of a checkpoint is written from these, the record since the last
 * checkpoint, and from nothing else. A draft older than the newest of
 * them is behind the record, and the pack says so.
 */
import type { Db } from '../db/db.ts';
import { valueText } from './goal.ts';
import { EDITED, RESTATED, UNRETRACTED } from './note-sql.ts';

/** The most lines of a goal's record one read shows: the newest, since they say where it stands. */
export const RECORD_SHOWN = 20;

/** The most of one line's words a read shows. */
export const RECORD_LINE = 400;

/** One thing a goal's record says: the day, what kind of thing, and its words. */
export interface RecordLine {
  readonly day: string;
  readonly what: 'noted' | 'measured' | 'attested';
  readonly text: string;
}

/** The events a draft is written from: a note, a measure, or an attestation. A note left for a run says nothing of the goal. */
const EVIDENCE = (e: string): string => `${e}.type in ('noted', 'measured', 'attested') and not (${e}.type = 'noted' and ${e}.data ? 'to')`;

const cut = (text: string): string => {
  const one = text.replace(/\s+/g, ' ').trim();
  return one.length > RECORD_LINE ? `${one.slice(0, RECORD_LINE)}...` : one;
};

/** What a goal's record says after a day, oldest first: the newest `RECORD_SHOWN` of it, and how many older lines it left out. */
export async function recordSince(db: Db, itemId: string, since: string, unit: string | undefined): Promise<{ readonly lines: readonly RecordLine[]; readonly more: number }> {
  const rows = await db.query<{ at: Date; type: RecordLine['what']; data: { text?: string; value?: number; points?: number; note?: string; from?: string }; edited: string | null; total: string }>(
    `select e.at, e.type, e.data, ${EDITED('e')} as edited, count(*) over () as total from item_events e
      where e.item_id = $1 and ${EVIDENCE('e')} and e.at >= ($2::date + 1) and ${UNRETRACTED('e')} and not ${RESTATED}
      order by e.position desc limit ${RECORD_SHOWN}`,
    [itemId, since],
  );
  const lines = rows.reverse().map((r): RecordLine => {
    const day = new Date(r.at).toISOString().slice(0, 10);
    if (r.type === 'noted') return { day, what: 'noted', text: cut(r.edited ?? r.data.text ?? '') };
    const note = r.edited ?? r.data.note;
    const why = note ? `: ${cut(note)}` : '';
    if (r.type === 'attested') return { day, what: 'attested', text: `${(r.data.points ?? 0) > 0 ? '+' : ''}${r.data.points ?? 0} points${why}` };
    return { day, what: 'measured', text: `${valueText(r.data.value ?? 0, unit)}${r.data.from ? `, read from ${r.data.from}` : ''}${why}` };
  });
  return { lines, more: Math.max(0, Number(rows[0]?.total ?? 0) - rows.length) };
}

/** Where a goal's record last moved: the place in the log of its newest note, measure, or attestation, and its day. */
export interface Moved {
  readonly position: number;
  readonly day: string;
}

/** Where each goal's record last moved; a goal nobody noted or measured has none. */
export async function movedAt(db: Db, ids: readonly string[]): Promise<Map<string, Moved>> {
  if (!ids.length) return new Map();
  const rows = await db.query<{ id: string; position: string; at: Date }>(`select e.item_id as id, max(e.position) as position, max(e.at) as at from item_events e where e.item_id = any($1::text[]) and ${EVIDENCE('e')} and ${UNRETRACTED('e', '$1::text[]')} group by e.item_id`, [[...ids]]);
  return new Map(rows.map((r) => [r.id, { position: Number(r.position), day: new Date(r.at).toISOString().slice(0, 10) }]));
}
