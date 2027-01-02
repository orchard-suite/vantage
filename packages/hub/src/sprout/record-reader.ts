/**
 * The compliance reader (VAN-5029 point 3): a person the organization named
 * at `sprout` under `records.readers`, which being an admin does not make
 * one, searches and reads kept conversations, hidden ones too. Every look is
 * logged first, with who, which, when, and why, and an answer is never given
 * without its line in the log. A conversation begun while the hub was
 * private is never found here.
 */
import type { Db } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { randomId } from '../crypto.ts';
import { HttpError, notFound } from '../http.ts';
import type { EventBody } from './contract.ts';
import { recordsSettings } from './records.ts';
import { overrides } from '../roles.ts';
import { withPoints } from '../go/acts.ts';

export const WHY_MAX = 300;

/** A kept conversation as a search finds it. */
export interface RecordHit {
  readonly id: string;
  readonly title: string;
  readonly person: string;
  readonly begun: string;
  readonly touched: string;
  /** Its person deleted it; it is kept until the floor has passed. */
  readonly deleted: boolean;
}

/** A kept conversation as the reader reads it: each message, answer, and tool call in order, with what each tool named. */
export interface RecordRead extends RecordHit {
  readonly lines: readonly { readonly at: string; readonly who: 'person' | 'sprout' | 'tool' | 'act'; readonly text: string }[];
}

/** One look in the log. */
export interface Look {
  readonly at: string;
  readonly reader: string;
  readonly conversation: string | null;
  readonly query: string | null;
  readonly why: string;
}

/** Whether the caller is a compliance reader of their organization. */
export async function isReader(db: Db, p: Principal): Promise<boolean> {
  return !p.viewAs && (await recordsSettings(db, p.orgId)).readers.includes(p.userId);
}

async function reader(db: Db, p: Principal): Promise<void> {
  if (!(await isReader(db, p))) throw new HttpError(403, "only a compliance reader the organization named at sprout reads kept conversations; being an admin is not enough");
}

function why(said: string | undefined): string {
  const w = (said ?? '').trim();
  if (!w) throw new HttpError(400, 'say why you look: every look is logged with its reason');
  if (w.length > WHY_MAX) throw new HttpError(400, `a reason holds at most ${WHY_MAX} characters`);
  return w;
}

async function log(db: Db, p: Principal, look: { conversation?: string; query?: string; why: string }): Promise<void> {
  await db.query('insert into sprout_record_looks (id, org_id, reader_id, conversation_id, query, why) values ($1, $2, $3, $4, $5, $6)', [`look_${randomId()}`, p.orgId, p.userId, look.conversation ?? null, look.query ?? null, look.why]);
}

const HIT = `c.id, c.title, coalesce(u.email, u.display_name, u.subject) as person, c.created_at, c.updated_at, c.hidden_at is not null as deleted`;
type HitRow = { id: string; title: string; person: string; created_at: Date; updated_at: Date; deleted: boolean };
const hitOf = (r: HitRow): RecordHit => ({ id: r.id, title: r.title || 'Untitled', person: r.person, begun: r.created_at.toISOString(), touched: r.updated_at.toISOString(), deleted: r.deleted });

/** Kept conversations whose title or words hold the query, and of the person named, newest first; the look is logged before it answers. */
export async function searchRecords(db: Db, p: Principal, q: { readonly text?: string; readonly person?: string; readonly why?: string }): Promise<RecordHit[]> {
  await reader(db, p);
  const text = (q.text ?? '').trim();
  const person = (q.person ?? '').trim().toLowerCase();
  await log(db, p, { query: [text, person && `person:${person}`].filter(Boolean).join(' ') || '(all)', why: why(q.why) });
  const rows = await db.query<HitRow>(
    `select ${HIT} from sprout_conversation_rows c join users u on u.id = c.user_id
      where c.org_id = $1 and c.kept
        and ($2 = '' or lower(coalesce(u.email, '')) = $2)
        and ($3 = '' or c.title ilike '%' || $3 || '%' or exists (select 1 from sprout_events e where e.conversation_id = c.id and e.body->>'kind' in ('sent', 'text', 'tool.started', 'tool.ended') and e.body::text ilike '%' || $3 || '%'))
      order by c.updated_at desc limit 100`,
    [p.orgId, person, text],
  );
  return rows.map(hitOf);
}

function clip(s: string, n = 2000): string {
  return s.length > n ? `${s.slice(0, n)} [cut at ${n} characters]` : s;
}

/** One kept conversation, whole, as lines; the look is logged before it answers. */
export async function readRecord(db: Db, p: Principal, id: string, said: string | undefined): Promise<RecordRead> {
  await reader(db, p);
  const reason = why(said);
  const [row] = await db.query<HitRow>(`select ${HIT} from sprout_conversation_rows c join users u on u.id = c.user_id where c.id = $1 and c.org_id = $2 and c.kept`, [id, p.orgId]);
  if (!row) throw notFound('kept conversation');
  await log(db, p, { conversation: id, why: reason });
  const events = await db.query<{ at: Date; body: EventBody }>("select at, body from sprout_events where conversation_id = $1 and body->>'kind' in ('sent', 'text', 'tool.started', 'tool.ended', 'act.held', 'act.settled', 'offer', 'offer.settled', 'form', 'form.moved') order by seq", [id]);
  const lines: { at: string; who: 'person' | 'sprout' | 'tool' | 'act'; text: string }[] = [];
  for (const { at, body: e } of events) {
    const when = at.toISOString();
    if (e.kind === 'sent') lines.push({ at: when, who: 'person', text: withPoints(e.text, e.points) });
    else if (e.kind === 'text') {
      // An answer streams in parts; the reader reads it whole.
      const last = lines.at(-1);
      if (last?.who === 'sprout') last.text += e.delta;
      else lines.push({ at: when, who: 'sprout', text: e.delta });
    } else if (e.kind === 'tool.started') lines.push({ at: when, who: 'tool', text: `${e.name} ${clip(JSON.stringify(e.input ?? {}), 600)}` });
    else if (e.kind === 'tool.ended') lines.push({ at: when, who: 'tool', text: `${e.input === undefined ? '' : `${clip(JSON.stringify(e.input), 600)} `}${e.error ? 'failed: ' : 'answered: '}${clip(e.output)}` });
    else if (e.kind === 'act.held') lines.push({ at: when, who: 'act', text: `held for Send: ${e.tool}` });
    else if (e.kind === 'offer') lines.push({ at: when, who: 'act', text: `offered work: ${e.card.work.title}` });
    else if (e.kind === 'offer.settled') lines.push({ at: when, who: 'act', text: `${e.end.outcome}: ${e.end.title}. ${clip(e.end.text, 400)}` });
    else if (e.kind === 'form') lines.push({ at: when, who: 'act', text: `opened a form: ${e.card.title}` });
    else if (e.kind === 'form.moved') lines.push({ at: when, who: 'act', text: e.stand.kind === 'run' ? `the form's run ${e.stand.run}: ${e.stand.word}` : `the form was ${e.stand.kind}` });
    else if (e.kind === 'act.settled') lines.push({ at: when, who: 'act', text: `${e.outcome}${e.text ? `: ${clip(e.text, 400)}` : ''}` });
  }
  return { ...hitOf(row), lines };
}

/** The log of looks, newest first: a reader's, or an admin's to see who looked. */
export async function looks(db: Db, p: Principal, limit = 200): Promise<Look[]> {
  if (!overrides(p) && !(await isReader(db, p))) throw new HttpError(403, 'only an admin or a compliance reader reads the log of looks');
  const rows = await db.query<{ at: Date; reader: string; conversation_id: string | null; query: string | null; why: string }>(
    'select l.created_at as at, coalesce(u.email, u.display_name, u.subject) as reader, l.conversation_id, l.query, l.why from sprout_record_looks l join users u on u.id = l.reader_id where l.org_id = $1 order by l.created_at desc limit $2',
    [p.orgId, limit],
  );
  return rows.map((r) => ({ at: r.at.toISOString(), reader: r.reader, conversation: r.conversation_id, query: r.query, why: r.why }));
}
