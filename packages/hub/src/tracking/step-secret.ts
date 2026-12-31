/**
 * A step that asks its person for a secret (VAN-2044). The agent's step
 * says what the secret is and never holds a value. The person types it on
 * the step's card; the hub hands it once to the store it names, which
 * keeps it for a short time and lets one person read it as themselves:
 * the person whose agent asked. The step's answer says where it is, never
 * what it is, so no event, note, conversation, or log line carries the
 * value. When its time ends, the hub takes the secret and its reader's
 * access away.
 */
import type { AppContext } from '../context.ts';
import { isAgent, type Principal } from '../auth/principal.ts';
import { audit } from '../audit.ts';
import { maybe } from '../db/db.ts';
import { ulid } from '../decisions/ulid.ts';
import { HttpError, badRequest, forbidden } from '../http.ts';
import { findReadable, requireNotManaged, requireNotStake } from './access.ts';
import { SECRET_TYPED, STEP_DONE } from './question-shape.ts';
import { answerQuestion, asks, mayAnswer } from './questions.ts';
import { repeat, type WriteAnswer } from './write.ts';

/** The longest value a card takes: what a vault holds in one secret. */
export const SECRET_MAX = 20_000;

/** Why a hub that names no store takes no secret step. */
export const NO_DROP = 'this hub names no place to keep a typed secret, so a step cannot ask for one; hand the person the step with needs sign-in or hands, and say where the secret goes';

/** Takes the secret a person typed for a step, hands it to the store, and ends the step with where it is. */
export async function storeSecret(ctx: AppContext, p: Principal, ref: string, input: { readonly question: string; readonly value: string }, key: string | undefined): Promise<WriteAnswer> {
  if (isAgent(p) || p.module) throw forbidden('a person types a secret on its card; an agent never sends one');
  const again = await repeat(ctx, p, key);
  if (again) return again;
  const f = await findReadable(ctx, p, ref);
  requireNotManaged(f);
  requireNotStake(f, f.item.questions.some((q) => asks(q, p)));
  if (!ctx.drop) throw new HttpError(409, NO_DROP);
  if (!input.value) throw badRequest('a secret has a value');
  const q = f.item.questions.find((x) => x.id === input.question);
  if (!q?.step || q.needs !== 'secret') throw new HttpError(409, `${f.item.key} has no open step ${input.question} that asks for a secret`);
  if (!mayAnswer(f, q, p)) throw forbidden(`${f.item.key}'s step asks someone else`);
  // The one who reads it is the person whose agent asked: their agent uses it as them.
  const reader = await maybe<{ id: string; object_id: string | null; name: string }>(ctx.db, "select id, object_id, coalesce(nullif(display_name, ''), email, id) as name from users where id = $1 and org_id = $2", [q.by ?? p.userId, p.orgId]);
  if (!reader?.object_id) throw new HttpError(409, `the hub does not hold the id the sign-in provider names ${reader?.name ?? 'the asker'} by, so no store can let them read a secret. They sign in to the hub once more, and then this works`);
  const minutes = ctx.config.SECRET_DROP_MINUTES;
  const expires = new Date(Date.now() + minutes * 60_000);
  const name = `drop-${ulid().toLowerCase()}`;
  const id = `sd_${ulid().toLowerCase()}`;
  const kept = await ctx.drop.put({ name, value: input.value, reader: reader.object_id, expires });
  await ctx.db.query('insert into secret_drops (id, org_id, item_id, question, typed_by, reader, name, access, expires_at) values ($1, $2, $3, $4, $5, $6, $7, $8, $9)', [id, p.orgId, f.item.id, q.id, p.userId, reader.id, name, kept.access ?? null, expires]);
  const text = `${SECRET_TYPED} It is at ${kept.ref}, and only ${reader.name} can read it, until ${expires.toISOString()}. ${kept.how} Never print it, and never write it into a file, a note, or a reply.`;
  try {
    const answer = await answerQuestion(ctx, p, ref, { question: q.id, option: STEP_DONE, text }, key);
    await audit(ctx.db, ctx.log, { orgId: p.orgId, who: p.userId, what: 'secret.drop', surface: p.surface, target: `item:${f.item.key}`, details: { drop: id, reader: reader.id, minutes } });
    return answer;
  } catch (err) {
    // The step did not end, so nothing of the secret stays.
    if (await ctx.drop.remove(name, kept.access).catch(() => false)) await ctx.db.query('update secret_drops set removed_at = now() where id = $1', [id]);
    else await ctx.db.query('update secret_drops set expires_at = now() where id = $1', [id]);
    throw err;
  }
}

/** The organizations that hold a secret whose time has ended. */
export async function dueDropOrgs(db: AppContext['db'], at: Date): Promise<string[]> {
  return (await db.query<{ org_id: string }>('select distinct org_id from secret_drops where removed_at is null and expires_at <= $1', [at])).map((r) => r.org_id);
}

/** Takes away every secret of an organization whose time has ended, and its reader's access; answers how many went. One the store still holds a part of is tried again on the next pass. */
export async function sweepDrops(ctx: AppContext, orgId: string): Promise<number> {
  if (!ctx.drop) return 0;
  let removed = 0;
  for (const r of await ctx.db.query<{ id: string; name: string; access: string | null }>('select id, name, access from secret_drops where org_id = $1 and removed_at is null and expires_at <= now() order by expires_at limit 200', [orgId])) {
    const gone = await ctx.drop.remove(r.name, r.access ?? undefined).catch((err: unknown) => {
      ctx.log.warn('drop.remove.failed', { drop: r.id, error: (err as Error).message });
      return false;
    });
    if (!gone) continue;
    await ctx.db.query('update secret_drops set removed_at = now() where id = $1', [r.id]);
    removed++;
  }
  if (removed) ctx.log.info('drop.swept', { orgId, removed });
  return removed;
}
