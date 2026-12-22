/**
 * Striking text from a record's history: words that should never have
 * been written (a person's own circumstances, a secret, a name) leave
 * every place the hub kept them once the record no longer holds them.
 * Each passage becomes a mark in every earlier revision, in its line and
 * in its snapshot, in the waiting revision, in the `said` its words were
 * written from, and in the audit log's entries for the record. Those who
 * rule the record strike, as they would change its Decision. Anyone else
 * takes back only their own words: a passage found only in revisions,
 * a waiting revision, and audit entries they wrote. The audit log keeps
 * that a strike happened and how much it changed, never the text.
 */
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { audit } from '../audit.ts';
import { badRequest, forbidden, HttpError } from '../http.ts';
import { recordText } from '../text/record-text.ts';
import { mustRule } from './authority.ts';
import { present, recordUrl, requireDecision } from './read.ts';
import { placedById, refOf } from './repo.ts';
import { whoOf } from './write.ts';

/** What a struck passage reads as wherever the hub kept it. */
export const STRUCK = '[struck]';

export const StrikeSchema = z
  .object({
    text: z.array(z.string().trim().min(3).max(4000)).min(1).max(20),
  })
  .strict();
export type StrikeInput = z.input<typeof StrikeSchema>;

export interface StrikeReport {
  readonly ref: string;
  readonly title: string;
  readonly url: string;
  /** How many places each passage was struck from, in the order sent. */
  readonly found: readonly number[];
  /** Revisions whose line or snapshot changed. */
  readonly revisions: number;
  /** Audit entries for the record that changed. */
  readonly audit: number;
}

/** A JSON value with every passage replaced by the mark; `hits` counts each passage's places. */
function scrubbed(v: unknown, texts: readonly string[], hits: number[]): unknown {
  if (typeof v === 'string') {
    return texts.reduce((s, t, i) => {
      const parts = s.split(t);
      hits[i]! += parts.length - 1;
      return parts.join(STRUCK);
    }, v);
  }
  if (Array.isArray(v)) return v.map((x) => scrubbed(x, texts, hits));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, scrubbed(x, texts, hits)]));
  return v;
}

/** Whether scrubbing changed anything: the hits it added. */
const scrub = <T>(v: T, texts: readonly string[], hits: number[]): { value: T; changed: boolean } => {
  const before = hits.reduce((a, b) => a + b, 0);
  const value = scrubbed(v, texts, hits) as T;
  return { value, changed: hits.reduce((a, b) => a + b, 0) > before };
};

export async function strikeFromHistory(ctx: AppContext, p: Principal, ref: string, input: StrikeInput): Promise<StrikeReport> {
  const parsed = StrikeSchema.safeParse(input);
  if (!parsed.success) throw badRequest('invalid strike', { issues: parsed.error.issues.map((i) => `${i.path.join('.') || 'strike'}: ${i.message}`) });
  const texts = parsed.data.text;
  const { row, workspace } = await requireDecision(ctx, p, ref, 'author');
  const base = refOf(row);
  // Someone who does not rule the record may still take back words only they wrote.
  const ruler = await mustRule(ctx.db, p, row, base, 'amend', 'write').then(
    () => null,
    (err: unknown) => {
      if (err instanceof HttpError && err.status === 403) return err;
      throw err;
    },
  );
  const others = texts.map(() => 0);

  const hits = texts.map(() => 0);
  let revisions = 0;
  let audited = 0;
  await ctx.db.transaction(async (tx) => {
    await tx.query('select id from decisions where id = $1 for update', [row.id]);
    const fresh = (await placedById(tx, p.orgId, row.id))!;
    // The record as it reads now must not hold a passage: the history keeps what the record says.
    const now = recordText((await present({ ...ctx, db: tx }, p, [fresh], undefined, true))[0]!);
    const held = texts.flatMap((t, i) => (now.includes(t) ? [`text[${i}]`] : []));
    if (held.length) throw badRequest(`${base} still holds ${held.join(', ')}: take it out of the record with vantage_patch first, then strike it from the history`);

    const kept = await tx.query<{ id: string; snapshot: unknown; message: string; author_user_id: string | null }>('select id, snapshot, message, author_user_id from decision_revisions where decision_id = $1', [row.id]);
    for (const r of kept) {
      const into = r.author_user_id === p.userId ? hits : others;
      const snapshot = scrub(r.snapshot, texts, into);
      const message = scrub(r.message, texts, into);
      if (!snapshot.changed && !message.changed) continue;
      await tx.query('update decision_revisions set snapshot = $2::jsonb, message = $3 where id = $1', [r.id, JSON.stringify(snapshot.value), message.value]);
      revisions++;
    }
    const entries = await tx.query<{ id: string; details: unknown; who: string }>('select id, details, who from audit where org_id = $1 and target = $2', [p.orgId, `decision:${row.id}`]);
    for (const e of entries) {
      const details = scrub(e.details, texts, e.who === p.userId || e.who.startsWith(`${p.userId} `) ? hits : others);
      if (!details.changed) continue;
      await tx.query('update audit set details = $2::jsonb where id = $1', [e.id, JSON.stringify(details.value)]);
      audited++;
    }
    const own = await tx.query<{ revision: unknown; words_of: unknown }>('select revision, words_of from decisions where id = $1', [row.id]);
    const pending = own[0]?.revision as { by?: unknown } | null | undefined;
    const waiting = scrub(pending ?? null, texts, pending?.by === p.userId ? hits : others);
    const wordsOf = scrub(own[0]?.words_of ?? null, texts, others);
    if (waiting.changed || wordsOf.changed) {
      await tx.query('update decisions set revision = $2::jsonb, words_of = $3::jsonb where id = $1', [row.id, waiting.value === null ? null : JSON.stringify(waiting.value), wordsOf.value === null ? null : JSON.stringify(wordsOf.value)]);
    }

    if (ruler) {
      const theirs = others.flatMap((n, i) => (n ? [`text[${i}]`] : []));
      if (theirs.length) throw forbidden(`${ruler.message.split(';')[0]}. Anyone else strikes only words they wrote, and others wrote ${theirs.join(', ')} too`);
    }
    for (const [i, n] of others.entries()) hits[i]! += n;
    const missing = hits.flatMap((n, i) => (n ? [] : [`text[${i}]`]));
    if (missing.length) throw badRequest(`${base}'s history holds no ${missing.join(', ')}: copy each passage exactly as vantage_history shows it`);
    await audit(tx, ctx.log, { orgId: p.orgId, who: whoOf(p), what: 'decision.strike', surface: p.surface, target: `decision:${row.id}`, details: { ref: base, passages: texts.length, revisions, audit: audited } });
  });
  ctx.log.info('decision.struck', { id: row.id, ref: base, passages: texts.length, revisions, audit: audited });
  return { ref: base, title: row.title, url: recordUrl(workspace, base), found: hits, revisions, audit: audited };
}

export function strikeText(r: StrikeReport): string {
  return `Struck ${r.found.length} passage${r.found.length === 1 ? '' : 's'} from the history of ${r.ref} (${r.title}): ${r.found.join(', ')} place${r.found.length === 1 && r.found[0] === 1 ? '' : 's'}, in ${r.revisions} revision${r.revisions === 1 ? '' : 's'} and ${r.audit} audit entr${r.audit === 1 ? 'y' : 'ies'}. Each reads ${STRUCK} now. ${r.url}`;
}
