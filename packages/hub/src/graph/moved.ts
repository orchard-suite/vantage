/**
 * Whether what a line rests on is still what it was when the line was
 * judged (VAN-3221). One rule for every line of the index: SQL reads what
 * an id and a version say, which is all an approval's pins need, and the
 * words of a page or a quote are read only for the lines that rest on
 * them. The answer is worked out on every read and kept nowhere, so a line
 * that is judged again is fresh at once.
 */
import { saysQuote, staleTies, type EvidenceTie } from '@vantage/model';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { readHistory, type History } from '../sources/history.ts';
import { HUB_KINDS, keyOf, standOf, wordsOf, wordsOfVersion } from './source.ts';
import type { Line } from './lines.ts';

/** Why a line no longer holds as it was judged. */
export type Why = 'gone' | 'changed' | 'out' | 'quote' | 'code';

export interface ReadLine extends Line {
  readonly moved: boolean;
}

/** One line of the index as a map names it. */
export const lineKey = (l: Pick<Line, 'holder_id' | 'slot' | 'place' | 'n'>): string => `${l.holder_id}\0${l.slot}\0${l.place}\0${l.n}`;

const WHOLE = new Set(['record', 'item', 'standard']);

/** Each line that moved, by its key, and why. */
export async function movedOf(ctx: AppContext, db: Db, orgId: string, lines: readonly ReadLine[]): Promise<Map<string, Why>> {
  const out = new Map<string, Why>();
  const words: ReadLine[] = [];
  for (const l of lines) {
    if (l.moved) out.set(lineKey(l), l.source_kind === 'record' && (l.quote !== null || l.part !== null) ? 'out' : 'changed');
    // A name that led nowhere when it was written, by an import that no one could be asked about.
    else if (l.source === null && l.written_as !== null) out.set(lineKey(l), 'gone');
    else if (l.source === null || l.source_kind === 'code' || l.source_kind === 'web') continue;
    else if (l.quote !== null || l.part !== null || !WHOLE.has(l.source_kind!)) words.push(l);
  }
  await goneOf(db, lines.filter((l) => l.moved), out);
  await wordsMoved(ctx, db, orgId, words, out);
  await webMoved(db, orgId, lines.filter((l) => l.source_kind === 'web'), out);
  await codeMoved(ctx, orgId, lines.filter((l) => l.source_kind === 'code' && l.files?.length), out);
  return out;
}

/** Of the lines SQL says moved, the ones whose source is no longer there at all. */
async function goneOf(db: Db, moved: readonly ReadLine[], out: Map<string, Why>): Promise<void> {
  const ids = [...new Set(moved.filter((l) => HUB_KINDS.includes(l.source_kind!)).map((l) => l.source!))];
  if (!ids.length) return;
  const live = new Set((await db.query<{ id: string }>('select id from things where id = any($1::text[]) and deleted_at is null', [ids])).map((r) => r.id));
  for (const l of moved) if (ids.includes(l.source!) && !live.has(l.source!)) out.set(lineKey(l), 'gone');
}

/** A quote its source no longer says, and a part whose words are not the ones the line was judged on. */
async function wordsMoved(ctx: AppContext, db: Db, orgId: string, lines: readonly ReadLine[], out: Map<string, Why>): Promise<void> {
  const quoted = lines.filter((l) => l.quote !== null);
  const parts = lines.filter((l) => l.quote === null);
  if (quoted.length) {
    const says = await wordsOf(ctx, db, orgId, quoted);
    for (const l of quoted) {
      const text = says.get(keyOf(l));
      if (text === undefined) out.set(lineKey(l), 'gone');
      else if (!saysQuote(text, l.quote!)) out.set(lineKey(l), 'quote');
    }
  }
  if (parts.length) {
    const stand = await standOf(ctx, db, orgId, parts);
    for (const l of parts) {
      const now = stand.get(keyOf(l));
      if (!now?.live) out.set(lineKey(l), 'gone');
      else if (now.v !== null && l.v !== null && now.v !== wordsOfVersion(l.v)) out.set(lineKey(l), 'changed');
    }
  }
}

/** A web page that no longer says what a line quotes, or that is gone, as the last look at it found. */
async function webMoved(db: Db, orgId: string, lines: readonly ReadLine[], out: Map<string, Why>): Promise<void> {
  if (!lines.length) return;
  const lost = new Set((await db.query<{ url: string; quote: string }>('select url, quote from web_sources where org_id = $1 and url = any($2::text[]) and not holds', [orgId, [...new Set(lines.map((l) => l.source!))]])).map((r) => `${r.url}\0${r.quote}`));
  for (const l of lines) if (lost.has(`${l.source}\0${l.quote ?? ''}`)) out.set(lineKey(l), l.quote === null ? 'gone' : 'quote');
}

/** Code that changed since the commit a line was read at, from the history the forge's connector keeps. */
async function codeMoved(ctx: AppContext, orgId: string, lines: readonly ReadLine[], out: Map<string, Why>): Promise<void> {
  const histories = new Map<string, Promise<History | undefined>>();
  for (const l of lines) {
    if (!l.source || !l.v) continue;
    const history = await (histories.get(l.source) ?? histories.set(l.source, readHistory(ctx, orgId, l.source)).get(l.source)!);
    const tie: EvidenceTie = { to: l.place, files: l.files!, commit: l.v };
    if (history && staleTies([tie], history.commits).length) out.set(lineKey(l), 'code');
  }
}
