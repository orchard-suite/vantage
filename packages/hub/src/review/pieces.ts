/**
 * What a sprint's review says of each piece of work that shipped
 * (VAN-3211), in the item's own words: the problem and how it is now, what
 * its builder asked and measured, the lines it had to meet, the release
 * that carries it, and its screens, or why it has none.
 */
import type { Db } from '../db/db.ts';
import { firstPara } from '../desk/stage.ts';
import { criteriaOf, lineWords } from '../tracking/criteria.ts';
import { typeWord } from '../tracking/kind-words.ts';
import { minutesOf, type Span } from '../tracking/plan-clock.ts';
import { MEASURED } from '../tracking/shown-work.ts';
import type { ReviewAsk, ReviewPiece, ReviewScreen } from './contract.ts';
import { refTo, unseenOf, type ShippedItem } from './screens.ts';

/** How long the problem and the change each read. */
const PARA_MAX = 360;
/** The most a builder's measurements take: this many lines, each this long. */
const MEASURED_LINES = 4;
const MEASURED_MAX = 300;

/** Whole sentences of a paragraph up to a length; a first one longer than that is cut at a word. */
export function sentences(text: string, max: number): string {
  if (text.length <= max) return text;
  const whole = [...text.matchAll(/[.?!](?=\s|$)/g)].map((m) => m.index + 1).filter((n) => n <= max).at(-1);
  return whole ? text.slice(0, whole) : `${text.slice(0, max - 3).replace(/\s+\S*$/, '')}...`;
}

/** The first paragraph of a body's section of this name. */
function sectionPara(body: string, name: string): string {
  const parts = body.split(/^## /m).slice(1);
  const part = parts.find((x) => (x.split('\n', 1)[0] ?? '').trim().toLowerCase() === name.toLowerCase());
  return part ? firstPara(part.slice(part.indexOf('\n') + 1)) : '';
}

/** What a note that begins `Measured` says: its list, line by line, else its first paragraph. */
export function measuredIn(note: string): string[] {
  const list = note.split('\n').filter((l) => /^[-*] /.test(l)).map((l) => firstPara(l.slice(2)));
  return (list.length ? list : [firstPara(note)]).filter(Boolean).slice(0, MEASURED_LINES).map((l) => sentences(l, MEASURED_MAX));
}

interface Said {
  readonly item_id: string;
  readonly type: 'asked' | 'answered' | 'noted';
  readonly at: string;
  readonly data: Readonly<Record<string, unknown>>;
}

const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

/** A question without its bold, as one line: its first paragraph, up to its first question mark. */
const questionOf = (words: string): string => sentences(/^[^?]*\?/.exec(firstPara(words))?.[0] ?? firstPara(words), PARA_MAX);

/** What answered a question: the choice picked, several, or the words said. */
function answerOf(d: Said['data']): string {
  const picks = Array.isArray(d['picks']) ? d['picks'].map(text).filter(Boolean) : [];
  return sentences(firstPara(text(d['answer']) || picks.join(', ') || text(d['text'])), PARA_MAX);
}

/** A shipped item with what its piece reads from it. */
export interface PieceItem extends ShippedItem {
  readonly body: string | null;
  readonly type: string | null;
}

/** What the clock says of a piece: whether it joined late, and the minutes it was built. */
export interface PieceTime {
  readonly added: boolean;
  readonly built: number;
}

/** Whom a question asked, as the page says it. */
export type WhoAsked = (to: unknown) => string;
export function whoAsked(me: string, names: ReadonlyMap<string, string>): WhoAsked {
  return (to) => {
    const asked = Array.isArray(to) ? (to as readonly { readonly kind?: string; readonly id?: string }[]) : [];
    if (asked.some((o) => o.kind === 'user' && o.id === me)) return 'you';
    return (asked.length === 1 && asked[0]!.kind === 'user' && names.get(asked[0]!.id ?? '')) || 'people';
  };
}

/** Each shipped piece, by its item's id. What it asked counts while the sprint ran. */
export async function piecesOf(db: Db, orgId: string, items: readonly PieceItem[], screens: readonly ReviewScreen[], time: ReadonlyMap<string, PieceTime>, ran: Span | undefined, who: WhoAsked): Promise<Map<string, ReviewPiece>> {
  if (!items.length) return new Map();
  const ids = items.map((i) => i.id);
  const [unseen, said, releases] = await Promise.all([
    unseenOf(db, orgId, items),
    db.query<Said>(
      `select item_id, type, to_json(at) #>> '{}' as at, data from item_events
        where item_id = any($1::text[]) and (type in ('asked', 'answered') or (type = 'noted' and data ->> 'text' ilike $2 and not (data ? 'to'))) order by position`,
      [ids, `${MEASURED}%`],
    ),
    db.query<{ item_id: string; tag: string }>(
      `select distinct on (item_id) item_id, m[1] as tag from item_links, lateral regexp_match(target, '^release:.+@([^@]+)@([^@]+)@[^@]+$') as m
        where item_id = any($1::text[]) and rel = 'proof' and target like 'release:%' and m is not null order by item_id, m[2] desc`,
      [ids],
    ),
  ]);
  const tag = new Map(releases.map((r) => [r.item_id, r.tag]));
  const asksOf = (own: readonly Said[]): ReviewAsk[] =>
    own.filter((e) => e.type === 'asked' && (!ran || (Date.parse(e.at) >= ran.from && Date.parse(e.at) <= ran.to))).flatMap((q) => {
      const a = own.find((e) => e.type === 'answered' && e.data['asked'] === q.data['id']);
      return a ? [{ who: who(q.data['to']), question: questionOf(text(q.data['text'])), answer: answerOf(a.data), minutes: minutesOf(Date.parse(a.at) - Date.parse(q.at)) }] : [];
    });
  return new Map(
    items.map((i): [string, ReviewPiece] => {
      const body = i.body ?? '';
      const own = said.filter((e) => e.item_id === i.id);
      const was = sentences(sectionPara(body, 'Why'), PARA_MAX);
      const now = sentences(firstPara(body.split(/^## /m)[0] ?? ''), PARA_MAX);
      const at = time.get(i.id);
      const note = own.filter((e) => e.type === 'noted').at(-1);
      const kind = i.type && typeWord(i.type) === 'Bug' ? 'Bug' : undefined;
      const hidden = unseen.get(i.id);
      return [
        i.id,
        {
          ...refTo(i),
          ...(kind ? { kind } : {}),
          ...(at?.added ? { added: true as const } : {}),
          ...(was ? { was } : {}),
          ...(now ? { now } : {}),
          screens: screens.filter((s) => s.item.key === i.key),
          asked: asksOf(own),
          measured: note ? measuredIn(text(note.data['text'])) : [],
          checks: criteriaOf(body, i.ticks).map((c) => ({ text: lineWords(c.text), met: c.tick !== null })),
          ...(tag.has(i.id) ? { out: tag.get(i.id)! } : {}),
          ...(at?.built ? { built: at.built } : {}),
          ...(hidden ? { unseen: hidden } : {}),
        },
      ];
    }),
  );
}
