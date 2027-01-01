/**
 * Misses are counted (VAN-0014 point 9). A miss is a card its reader could
 * not act on as written: they pressed Explain, they left it for a question
 * back, the hub refused the ask before anyone saw it, or the cold reader
 * failed its words at the door or on the card. Each is kept
 * against whoever wrote the card: an agent, a job, a person, or a line of
 * the hub's own. The hub's telemetry reads the week's misses beside the
 * week's questions, and an insight names the writer with the most. It
 * loads nothing of the item store, so the metrics read it alone.
 */
import { randomId } from '../crypto.ts';
import { agentLabels } from '../auth/agents.ts';
import { maybe, type Db } from '../db/db.ts';
import type { EventData, QuestionShape } from './state.ts';

export type Miss = 'explain' | 'question-back' | 'refused-ask' | 'cold-read' | 'cold-title' | 'cold-write';
/** Who wrote a card (VAN-0014 point 9). */
export type CardWriter = Extract<EventData, { type: 'explain-asked' }>['writer'];
export type Writer = CardWriter;
export type WriterKind = CardWriter['kind'];

/** Who wrote a card: the agent that asked, the job it ran as (a run no person started, named by the kind its caller gave it), a person, or the hub's own line by its title. */
export async function writerOf(db: Db, orgId: string, q: { readonly agent: string | null; readonly by: string | null; readonly run: string | null; readonly header?: string | undefined }): Promise<Writer> {
  if (q.agent) {
    const job = q.run ? await maybe<{ background: string | null }>(db, 'select background from runs where org_id = $1 and id = $2', [orgId, q.run]) : undefined;
    return job?.background ? { kind: 'job', name: job.background } : { kind: 'agent', name: (await agentLabels(db, [q.agent])).get(q.agent) ?? 'an agent' };
  }
  return q.by ? { kind: 'person', name: 'a person' } : { kind: 'hub', name: q.header ?? 'question' };
}

export interface MissInput {
  readonly orgId: string;
  readonly miss: Miss;
  readonly writer: Writer;
  readonly itemId?: string | undefined;
  readonly card?: string | undefined;
}

/** Keeps one miss. Who wrote the card rides on the row and the log line, never on a metric. */
export async function recordMiss(db: Db, log: { info(msg: string, fields: Record<string, unknown>): void }, m: MissInput): Promise<void> {
  await db.query('insert into card_misses (id, org_id, item_id, card, miss, writer_kind, writer_name) values ($1, $2, $3, $4, $5, $6, $7)', [`miss_${randomId()}`, m.orgId, m.itemId ?? null, m.card ?? null, m.miss, m.writer.kind, m.writer.name]);
  log.info('card.miss', { miss: m.miss, writer: m.writer.kind, name: m.writer.name, ...(m.itemId ? { item: m.itemId } : {}) });
}

const wordsIn = (s: string | undefined): number => (s ? s.split(/\s+/).filter(Boolean).length : 0);

/** The reading a question asks of its person (VAN-0028): every word its writer put on the card, its choices with their lines included. */
export function askWords(q: { readonly text: string; readonly options?: readonly string[] } & QuestionShape): number {
  const choices = q.choices?.reduce((n, c) => n + wordsIn(c.label) + wordsIn(c.line) + wordsIn(c.because) + wordsIn(c.then), 0) ?? q.options?.reduce((n, o) => n + wordsIn(o), 0) ?? 0;
  return wordsIn(q.text) + wordsIn(q.header) + wordsIn(q.why) + wordsIn(q.before) + wordsIn(q.silent) + wordsIn(q.late) + choices;
}

/** Keeps one question as it is asked, in the write that asks it: the week's questions, and the reading they ask, are counted from these rows. */
export async function keepAsked(tx: Db, orgId: string, itemId: string, q: { readonly agentId: string | null; readonly run: string | null; readonly person: boolean; readonly header: string | undefined; readonly words: number }): Promise<void> {
  await tx.query('insert into card_asks (id, org_id, item_id, agent_id, run, person, header, words) values ($1, $2, $3, $4, $5, $6, $7, $8)', [`asked_${randomId()}`, orgId, itemId, q.agentId, q.run, q.person, q.header ?? null, q.words]);
}

/** The days the telemetry and the insight look back over. */
export const MISS_DAYS = 7;

/**
 * Who wrote each question, read from the row its asking kept: an agent's
 * run that nobody watched is a job, a question no person asked is the
 * hub's own line, named by its title.
 */
const ASKED = `
  select e.org_id, e.item_id, e.words,
         case when e.agent_id is not null then case when r.background is not null then 'job' else 'agent' end when not e.person then 'hub' else 'person' end as kind,
         case when e.agent_id is not null then coalesce(r.background, case when a.host is not null and a.name not like '% on ' || a.host then a.name || ' on ' || a.host else a.name end, 'an agent')
              when not e.person then coalesce(e.header, 'question') else 'a person' end as name
    from card_asks e
    left join agents a on a.id = e.agent_id
    left join runs r on r.org_id = e.org_id and r.id = e.run
   where e.at > now() - make_interval(days => ${MISS_DAYS})`;

/** One organization's week by kind of writer: the questions asked, the reading they ask, and the misses of each sort. */
export interface CardMeasure {
  readonly org: string;
  readonly writer: WriterKind;
  readonly questions: number;
  /** The median words a question asked its person to read (VAN-0028); absent with no question that counted them. */
  readonly words?: number;
  readonly misses: Readonly<Record<Miss, number>>;
}

export const MISSES: readonly Miss[] = ['explain', 'question-back', 'refused-ask', 'cold-read', 'cold-title', 'cold-write'];

const noMisses = (): Record<Miss, number> => ({ explain: 0, 'question-back': 0, 'refused-ask': 0, 'cold-read': 0, 'cold-title': 0, 'cold-write': 0 });

/** The measures behind the card telemetry: the last week's questions and misses, by organization and kind of writer. */
export async function cardMeasures(db: Db): Promise<CardMeasure[]> {
  const asked = await db.query<{ org: string; kind: WriterKind; n: string | number; words: string | number | null }>(`select q.org_id as org, q.kind, count(*) as n, percentile_cont(0.5) within group (order by q.words) as words from (${ASKED}) q group by 1, 2`);
  const missed = await db.query<{ org: string; kind: WriterKind; miss: Miss; n: string | number }>(`select org_id as org, writer_kind as kind, miss, count(*) as n from card_misses where at > now() - make_interval(days => ${MISS_DAYS}) group by 1, 2, 3`);
  const out = new Map<string, { org: string; writer: WriterKind; questions: number; words?: number; misses: Record<Miss, number> }>();
  const at = (org: string, writer: WriterKind) => {
    const k = `${org} ${writer}`;
    if (!out.has(k)) out.set(k, { org, writer, questions: 0, misses: noMisses() });
    return out.get(k)!;
  };
  for (const r of asked) {
    const m = at(r.org, r.kind);
    m.questions = Number(r.n);
    if (r.words !== null) m.words = Math.round(Number(r.words));
  }
  for (const r of missed) at(r.org, r.kind).misses[r.miss] = Number(r.n);
  return [...out.values()].sort((a, b) => a.org.localeCompare(b.org) || a.writer.localeCompare(b.writer));
}

/** One writer's week: what the insight names. */
export interface WriterMisses {
  readonly writer: Writer;
  readonly questions: number;
  readonly misses: number;
  readonly by: Readonly<Record<Miss, number>>;
  /** The items its missed cards sit on, newest first, a few. */
  readonly items: readonly string[];
}

/** Each writer with a miss in the last week, in one organization, the most misses first. Words the door sent back reached nobody, so they count against no writer here. */
export async function writerMisses(db: Db, orgId: string): Promise<WriterMisses[]> {
  const missed = await db.query<{ kind: WriterKind; name: string; miss: Miss; n: string | number; items: string[] | null }>(
    `select m.writer_kind as kind, m.writer_name as name, m.miss, count(*) as n, (array_agg(distinct i.key) filter (where i.key is not null))[1:3] as items
       from card_misses m left join items i on i.id = m.item_id
      where m.org_id = $1 and m.miss <> 'cold-write' and m.at > now() - make_interval(days => ${MISS_DAYS}) group by 1, 2, 3`,
    [orgId],
  );
  const asked = await db.query<{ kind: WriterKind; name: string; n: string | number }>(`select q.kind, q.name, count(*) as n from (${ASKED} and e.org_id = $1) q group by 1, 2`, [orgId]);
  const questions = new Map(asked.map((r) => [`${r.kind} ${r.name}`, Number(r.n)]));
  const out = new Map<string, { writer: Writer; questions: number; misses: number; by: Record<Miss, number>; items: string[] }>();
  for (const r of missed) {
    const k = `${r.kind} ${r.name}`;
    const w = out.get(k) ?? { writer: { kind: r.kind, name: r.name }, questions: questions.get(k) ?? 0, misses: 0, by: noMisses(), items: [] };
    w.misses += Number(r.n);
    w.by[r.miss] = Number(r.n);
    w.items = [...new Set([...w.items, ...(r.items ?? [])])].sort().slice(0, 3);
    out.set(k, w);
  }
  return [...out.values()].sort((a, b) => b.misses - a.misses || a.writer.name.localeCompare(b.writer.name));
}
