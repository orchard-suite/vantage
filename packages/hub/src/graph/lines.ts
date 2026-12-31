/**
 * The index of what every claim rests on (VAN-3221): one row for each
 * reason, whoever holds it. A write puts the lines of what it wrote here
 * in its own transaction, so the index never says what the text does not.
 * A line keeps the version of its source it was judged on, and a line that
 * did not change keeps that version through every later write: only its
 * writer, by changing the line or the day it was read, judges it again.
 */
import type { SupportLine } from '@vantage/model';
import type { Db } from '../db/db.ts';
import { enqueueSooner } from '../worker/jobs.ts';

export type HolderKind = 'document' | 'record' | 'item' | 'conflict';
export type SourceKind = 'record' | 'item' | 'thing' | 'standard' | 'web' | 'entity' | 'code';
/** What a line was written as. */
export type Slot = 'evidence' | 'claim' | 'rests_on' | 'inherits' | 'said' | 'pin' | 'tick' | 'passage' | 'proposal';

/** What a line rests on: a thing of the hub by its id, a web page, a watched entity, or code at a commit. */
export interface Source {
  readonly source_kind: SourceKind | null;
  readonly source: string | null;
  readonly part: string | null;
}

/** One line as the index holds it. */
export interface Line extends Source {
  readonly org_id: string;
  readonly holder_kind: HolderKind;
  readonly holder_id: string;
  readonly claim: string;
  readonly place: string;
  readonly slot: Slot;
  readonly n: number;
  readonly about: string;
  readonly kind: string | null;
  readonly leaf: string | null;
  /** The source as the line names it. */
  readonly written_as: string | null;
  readonly quote: string | null;
  readonly says: string | null;
  readonly by_who: string | null;
  readonly field: string | null;
  readonly read_on: string | null;
  readonly files: string[] | null;
  readonly v: string | null;
}

/** A line a write brings. */
export type NewLine = Pick<Line, 'claim' | 'place' | 'slot'> & Partial<Omit<Line, 'org_id' | 'holder_kind' | 'holder_id' | 'n'>>;

export interface Holder {
  readonly kind: HolderKind;
  readonly id: string;
  readonly orgId: string;
  /** The space it is in, where a source written as `source:id` is looked for. */
  readonly workspaceId: string | null;
}

export const LINE = `s.org_id, s.holder_kind, s.holder_id, s.claim, s.place, s.slot, s.n, s.about, s.kind, s.leaf, s.source_kind, s.source, s.part, s.written_as, s.quote, s.says, s.by_who, s.field, s.read_on::text as read_on, s.files, s.v`;

/** A support line's own fields, as the index keeps them. */
export const fieldsOfLine = (l: SupportLine): Partial<NewLine> => ({
  kind: l.kind ?? null,
  leaf: l.leaf ?? null,
  written_as: l.from ?? null,
  quote: l.quote ?? null,
  says: l.says ?? null,
  by_who: l.by ?? null,
  field: l.field ?? null,
  read_on: l.read ?? null,
});

/** How long after a write that names a source the hub does not have it looks for it again. */
const SOON_MS = 60_000;

export const linesHeld = (db: Db, holderId: string, slots: readonly Slot[]): Promise<Line[]> => db.query<Line>(`select ${LINE} from supports s where s.holder_id = $1 and s.slot = any($2::text[]) order by s.slot, s.place, s.n`, [holderId, [...slots]]);

/**
 * Puts a holder's lines of these slots in the index, in place of the ones
 * it had. Most writes leave what a thing rests on as it was, and write
 * nothing here.
 */
export async function holdLines(tx: Db, h: Holder, slots: readonly Slot[], lines: readonly NewLine[]): Promise<void> {
  const held = await linesHeld(tx, h.id, slots);
  if (!held.length && !lines.length) return;
  const counts = new Map<string, number>();
  const rows = lines.map((l) => {
    const at = `${l.slot}\0${l.place}`;
    const n = counts.get(at) ?? 0;
    counts.set(at, n + 1);
    return { ...l, n };
  });
  const text = (l: NewLine & { n: number }): string =>
    JSON.stringify([l.slot, l.place, l.n, l.claim, l.about ?? '', l.kind ?? null, l.leaf ?? null, l.source_kind ?? null, l.source ?? null, l.part ?? null, l.written_as ?? null, l.quote ?? null, l.says ?? null, l.by_who ?? null, l.field ?? null, l.read_on ?? null, l.files ?? null, l.v ?? null]);
  if (held.length === rows.length && new Set([...held.map(text), ...rows.map(text)]).size === rows.length) return;
  if (held.length) await tx.query('delete from supports where holder_id = $1 and slot = any($2::text[])', [h.id, [...slots]]);
  if (!rows.length) return;
  await tx.query(
    `insert into supports (org_id, holder_kind, holder_id, claim, place, slot, n, about, kind, leaf, source_kind, source, part, written_as, quote, says, by_who, field, read_on, files, v)
       select $1, $2, $3, r.claim, r.place, r.slot, r.n, coalesce(r.about, ''), r.kind, r.leaf, r.source_kind, r.source, r.part, r.written_as, r.quote, r.says, r.by_who, r.field, r.read_on, r.files, r.v
         from jsonb_to_recordset($4::jsonb) r(claim text, place text, slot text, n int, about text, kind text, leaf text, source_kind text, source text, part text, written_as text, quote text, says text, by_who text, field text, read_on date, files text[], v text)`,
    [h.orgId, h.kind, h.id, JSON.stringify(rows)],
  );
  // An import brings a page before the page it rests on: the line finds its source once both are here.
  if (rows.some((r) => r.written_as && !r.source)) await enqueueSooner(tx, { orgId: h.orgId, kind: 'reasons-again', payload: {}, runAt: new Date(Date.now() + SOON_MS), dedupeKey: `reasons-again:${h.orgId}` });
}
