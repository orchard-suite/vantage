/**
 * What the helper, or an agent, would change in a voice (VAN-5097). Each
 * waits for its owner, one at a time: taken, it makes a version; refused,
 * it is kept with what they said, so the helper never asks it again.
 * Evidence is counts and links, never a message.
 */
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { audit } from '../audit.ts';
import { PersonSchema } from '../cards/schema.ts';
import { randomId } from '../crypto.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { badRequest, conflict, notFound } from '../http.ts';
import { DialsSchema } from './schema.ts';
import { isBlankPerson, placePerson, sectionName, sectionText, VOICE_TEXT_MAX, withSection, type PersonVoice, type Voice } from './model.ts';
import { addVersion, keyOf, liveVoice, OWNED, requireChange, type Live, type Owner } from './store.ts';

const Words = z.string().max(VOICE_TEXT_MAX);
const Line = z.string().trim().min(1).max(4000);

/** What each kind of suggestion says it would change. */
export const BODIES = {
  /** One passage of a section, before and after; an empty before adds a line, an empty after takes one away. */
  change: z.object({ title: z.string().trim().min(1).max(120), before: Words, after: Words }).strict(),
  /** How they wrote before a month, and since: they pick one to go on with. */
  shift: z.object({ title: z.string().trim().min(1).max(120), when: z.string().trim().max(40), before: Line, after: Line, samples: z.object({ before: Line, after: Line }).strict() }).strict(),
  /** A line that reads like an assistant wrote it, and one that reads like them. */
  human: z.object({ before: Line, after: Line }).strict(),
  /** Whether a person belongs in a group. */
  place: z.object({ person: PersonSchema, group: z.string().max(40), like: z.string().trim().max(400) }).strict(),
  /** A group the study read too little of: the person picks the message that sounds like them. */
  pick: z.object({ group: z.string().max(40), ask: z.string().trim().max(300), options: z.array(z.object({ dials: DialsSchema, text: Line }).strict()).min(2).max(4) }).strict(),
} as const;
export type SuggestionKind = keyof typeof BODIES;
export type SuggestionBody<K extends SuggestionKind = SuggestionKind> = z.output<(typeof BODIES)[K]>;

export const EvidenceSchema = z.object({ line: z.string().max(400).default(''), seen: z.array(z.object({ label: z.string().max(80), url: z.string().url().max(2000) }).strict()).max(5).default([]) }).strict();
export type Evidence = z.output<typeof EvidenceSchema>;

export type Source = 'study' | 'edits' | 'agent';
export type Suggested = { readonly [K in SuggestionKind]: { readonly kind: K; readonly section: string; readonly body: SuggestionBody<K>; readonly evidence?: Partial<Evidence> } }[SuggestionKind];
export type Suggestion = { readonly [K in SuggestionKind]: { readonly kind: K; readonly body: SuggestionBody<K> } }[SuggestionKind] & {
  readonly id: string;
  readonly section: string;
  /** The section as the page calls it. */
  readonly name: string;
  readonly evidence: Evidence;
  readonly source: Source;
  readonly at: string;
};

interface Row {
  readonly id: string;
  readonly kind: SuggestionKind;
  readonly section: string;
  readonly body: unknown;
  readonly evidence: unknown;
  readonly source: Source;
  readonly state: 'open' | 'taken' | 'refused';
  readonly said: string | null;
  readonly created_at: Date;
}
const COLUMNS = 'id, kind, section, body, evidence, source, state, said, created_at';

function view(voice: Voice, r: Row): Suggestion | undefined {
  const body = BODIES[r.kind].safeParse(r.body);
  if (!body.success) return undefined;
  const evidence = EvidenceSchema.safeParse(r.evidence);
  return { id: r.id, kind: r.kind, section: r.section, name: sectionName(voice, r.section), body: body.data, evidence: evidence.success ? evidence.data : { line: '', seen: [] }, source: r.source, at: r.created_at.toISOString() } as Suggestion;
}

/** What waits for a voice's owner, oldest first. */
export async function openSuggestions(db: Db, orgId: string, o: Owner, voice: Voice): Promise<Suggestion[]> {
  const rows = await db.query<Row>(`select ${COLUMNS} from voice_suggestions where ${OWNED} and state = 'open' order by created_at, id limit 60`, [orgId, ...keyOf(o)]);
  return rows.flatMap((r) => view(voice, r) ?? []);
}

export async function openCount(db: Db, orgId: string, o: Owner): Promise<number> {
  return (await maybe<{ n: number }>(db, `select count(*)::int as n from voice_suggestions where ${OWNED} and state = 'open'`, [orgId, ...keyOf(o)]))?.n ?? 0;
}

/** What the owner said no to, newest first, as the helper reads it before it suggests again. */
export async function refusedBefore(db: Db, orgId: string, o: Owner, limit = 40): Promise<{ readonly kind: SuggestionKind; readonly section: string; readonly body: unknown; readonly said: string | null }[]> {
  return db.query(`select kind, section, body, said from voice_suggestions where ${OWNED} and state = 'refused' order by settled_at desc limit $4`, [orgId, ...keyOf(o), limit]);
}

/** Two suggestions ask one thing when they are of one kind, about one section, and would end in the same words or the same place. */
function askOf(kind: SuggestionKind, section: string, body: unknown): string {
  const b = body as { after?: string; person?: { name: string; email?: string }; group?: string };
  const what = kind === 'place' ? `${(b.person?.email ?? b.person?.name ?? '').toLowerCase()}>${b.group}` : kind === 'pick' ? String(b.group) : kind === 'shift' ? 'shift' : (b.after ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
  return `${kind}|${section}|${what}`;
}

/** Keeps what was suggested, and leaves out what waits already and what the owner refused. Answers how many it kept. */
export async function suggest(db: Db, orgId: string, o: Owner, source: Source, list: readonly Suggested[]): Promise<number> {
  if (!list.length) return 0;
  return db.transaction(async (tx) => {
    await tx.query('select pg_advisory_xact_lock(hashtext($1))', [`voice-suggest:${orgId}:${keyOf(o).join(':')}`]);
    const held = await tx.query<Row>(`select ${COLUMNS} from voice_suggestions where ${OWNED} and state in ('open', 'refused')`, [orgId, ...keyOf(o)]);
    const seen = new Set(held.map((r) => askOf(r.kind, r.section, r.body)));
    let kept = 0;
    for (const s of list) {
      const body = BODIES[s.kind].parse(s.body);
      const ask = askOf(s.kind, s.section, body);
      if (seen.has(ask)) continue;
      seen.add(ask);
      await tx.query('insert into voice_suggestions (id, org_id, user_id, workspace_id, kind, section, body, evidence, source) values ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9)', [`vsg_${randomId()}`, orgId, ...keyOf(o), s.kind, s.section, JSON.stringify(body), JSON.stringify(EvidenceSchema.parse(s.evidence ?? {})), source]);
      kept++;
    }
    return kept;
  });
}

/** How an owner settles one: take it (with their own words in place of its, or their pick among its choices), or refuse it, saying why when they want to. */
export const AnswerSchema = z
  .object({ take: z.boolean(), after: Words.optional(), pick: z.number().int().min(0).max(3).optional(), before: z.boolean().optional(), said: z.string().trim().max(1000).optional() })
  .strict();
export type Answer = z.output<typeof AnswerSchema>;

/** The voice as it stands once a suggestion is taken. */
export function taken(v: Voice, s: Pick<Suggestion, 'kind' | 'section' | 'body'>, a: Answer): Voice {
  if (s.kind === 'place') {
    const b = s.body as SuggestionBody<'place'>;
    return placePerson(v as PersonVoice, b.person, b.group);
  }
  if (s.kind === 'pick') {
    const b = s.body as SuggestionBody<'pick'>;
    const o = b.options[a.pick ?? -1];
    if (!o) throw badRequest('say which message sounds like you');
    return { ...(v as PersonVoice), groups: (v as PersonVoice).groups.map((g) => (g.id === b.group ? { ...g, dials: o.dials, examples: [...g.examples.filter((e) => e !== o.text), o.text].slice(-8) } : g)) };
  }
  if (s.kind === 'human') {
    const b = s.body as SuggestionBody<'human'>;
    const line = `Not "${b.before}" but "${(a.after ?? b.after).trim()}"`;
    const text = sectionText(v, 'text') ?? '';
    return withSection(v, 'text', [text.trimEnd(), `- ${line}`].filter(Boolean).join('\n'));
  }
  const now = sectionText(v, s.section);
  if (now === undefined) throw conflict('the part of the voice this would change is gone; say no to it');
  if (s.kind === 'shift') {
    const b = s.body as SuggestionBody<'shift'>;
    const [keep, drop] = a.before ? [b.before, b.after] : [b.after, b.before];
    const rest = now.split('\n').filter((l) => l.trim() !== `- ${drop}` && l.trim() !== `- ${keep}`).join('\n').trimEnd();
    return withSection(v, s.section, [rest, `- ${keep}`].filter(Boolean).join('\n'));
  }
  const b = s.body as SuggestionBody<'change'>;
  const after = a.after ?? b.after;
  if (!b.before.trim()) return withSection(v, s.section, [now.trimEnd(), after.trim()].filter(Boolean).join('\n'));
  if (!now.includes(b.before)) throw conflict('the words this would change have moved on since; say no to it, or make the change by hand');
  return withSection(v, s.section, now.replace(b.before, () => after).replace(/\n{3,}/g, '\n\n'));
}

/** Settles one suggestion as its owner answered, and answers the voice as it stands. */
export async function settleSuggestion(ctx: AppContext, p: Principal, o: Owner, id: string, answer: Answer): Promise<Live> {
  requireChange(p, o);
  const live = await ctx.db.transaction(async (tx) => {
    const row = await maybe<Row>(tx, `select ${COLUMNS} from voice_suggestions where ${OWNED} and id = $4 for update`, [p.orgId, ...keyOf(o), id]);
    if (!row) throw notFound('that suggestion');
    if (row.state !== 'open') throw conflict(`it was ${row.state === 'taken' ? 'taken' : 'turned down'} already`);
    const now = await liveVoice(tx, p.orgId, o);
    const s = view(now.voice, row);
    if (answer.take && !s) throw conflict('this suggestion no longer reads; say no to it');
    const next = answer.take ? await addVersion(tx, p.orgId, o, taken(now.voice, s!, answer), p.userId, 'suggestion', now.version) : now;
    await tx.query("update voice_suggestions set state = $2, said = $3, settled_at = now(), settled_by = $4 where id = $1", [id, answer.take ? 'taken' : 'refused', answer.said || null, p.userId]);
    return next;
  });
  await audit(ctx.db, ctx.log, { orgId: p.orgId, who: p.userId, what: 'voice.suggestion', surface: p.surface, target: id, details: { take: answer.take, version: live.version } });
  return live;
}

/** Whether a person's voice says nothing of its own yet, so what a study finds goes in whole. */
export const blank = (o: Owner, v: Voice): boolean => o.kind === 'person' && isBlankPerson(v as PersonVoice);
