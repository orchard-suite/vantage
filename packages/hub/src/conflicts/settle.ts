/**
 * Settling a conflict between records (VAN-3072). Its pick is the
 * proposal; the people who rule every one of its records accept it,
 * rule it not a conflict with a reason, or decline the pick and keep it
 * open for a better one. Accepting applies the pick in one act: amend
 * swaps the passage of the record that changes and names the one that
 * stands; blend accepts the proposed record and marks every side
 * superseded by it; none closes it for good. Every change a settlement
 * makes to a record goes through the record's own write and ruling, so
 * the gate that guards them guards this too. An agent changes a pick, and
 * settles only for a person who rules every record, where the ruling
 * policy says `agents: true` (VAN-2020).
 */
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { isAgent } from '../auth/principal.ts';
import { accessibleWorkspaces } from '../authz.ts';
import { audit, type Surface } from '../audit.ts';
import { badRequest, forbidden, HttpError } from '../http.ts';
import { placedById, placedByIds, refOf, type PlacedRow } from '../decisions/repo.ts';
import { mayRuleAll, ruleDecision } from '../decisions/rule.ts';
import { updateDecision } from '../decisions/write.ts';
import { conflictOf, lockStandards, type ConflictRow } from '../standards/repo.ts';
import { personOf } from '../standards/steward.ts';
import { conflictRulers, fieldHolding, KEPT, pickOf, readRecordText, recordConflictText, RECORD_RULINGS, type RecordRuling } from './records.ts';
import { checkChallenge, isChallenge } from './challenge.ts';

export const SettleSchema = z.union([
  z.object({ accept: z.literal(true), note: z.string().trim().min(1).max(500).optional() }).strict(),
  z.object({ none: z.string().trim().min(1, 'say why they do not clash').max(500) }).strict(),
  z.object({ decline: z.string().trim().min(1, 'say why the pick is declined').max(500) }).strict(),
]);
export type Settle = z.infer<typeof SettleSchema>;

/** The conflict's records, in its order. */
async function sides(ctx: AppContext, p: Principal, c: ConflictRow): Promise<PlacedRow[]> {
  const rows = new Map((await placedByIds(ctx.db, p.orgId, c.lines)).map((r) => [r.id, r]));
  return c.lines.flatMap((id) => (rows.has(id) ? [rows.get(id)!] : []));
}

async function close(ctx: AppContext, c: ConflictRow, state: 'settled' | 'dismissed', ruling: string, note: string | null, who: string): Promise<void> {
  await ctx.db.transaction(async (tx) => {
    await lockStandards(tx, c.org_id);
    await tx.query("update standard_conflicts set state = $3, ruling = $4, note = $5, ruled_by = $6, ruled_at = now() where org_id = $1 and number = $2 and state = 'open'", [c.org_id, c.number, state, ruling, note, who]);
  });
}

/** Applies an accepted amend pick: the changed record's passage swapped, and the record that stands named in its related. */
async function amend(ctx: AppContext, p: Principal, c: ConflictRow, rows: readonly PlacedRow[], note: string | undefined): Promise<string> {
  const pick = c.pick!;
  const target = rows.find((r) => r.id === pick.amend);
  const keep = rows.find((r) => r.id === pick.keep);
  // A challenge changes its one record, and names no record that stands (VAN-0015).
  const alone = isChallenge(c);
  if (!target || (!keep && !alone)) throw new HttpError(409, `conflicts/${c.number}'s pick names a record it no longer holds; patch the pick`);
  const field = fieldHolding(target, pick.old!);
  if (!field) throw new HttpError(409, `${refOf(target)} changed since the pick: pick.old is no longer once in it. Patch the pick against its text as it stands`);
  const related = (await placedByIds(ctx.db, p.orgId, target.related)).map(refOf);
  // An agent that settles for its person brings their words: the ruling's note is what they said (VAN-0015).
  if (isAgent(p) && field === 'decision' && !note) throw badRequest(`settling conflicts/${c.number} changes the Decision of ${refOf(target)}: send note: with what your person said, in their words (guide#a-records-two-parts)`);
  const said = isAgent(p) && field === 'decision' ? { said: [...target.said, ...(note ? [note] : [])] } : {};
  await updateDecision(
    ctx,
    p,
    refOf(target),
    { [field]: target[field].replace(pick.old!, () => pick.new!), ...(keep ? { related: [...new Set([...related, refOf(keep)])] } : {}), ...said, changes: 'none', message: keep ? `amended to settle conflicts/${c.number}: ${refOf(keep)} stands` : `changed by its rulers, who took the better way of conflicts/${c.number}` },
    'viewer',
  );
  return keep ? `${refOf(target)} amended; ${refOf(keep)} stands` : `${refOf(target)} changed to the better way`;
}

/** Applies an accepted blend pick: the blended record accepted, and every side superseded by it. */
async function blend(ctx: AppContext, p: Principal, c: ConflictRow, rows: readonly PlacedRow[]): Promise<string> {
  const by = await placedById(ctx.db, p.orgId, c.pick!.by!);
  if (!by) throw new HttpError(409, `conflicts/${c.number}'s blended record is gone; patch the pick`);
  if (by.status === 'proposed') await ruleDecision(ctx, p, refOf(by), { accept: true, note: `settles conflicts/${c.number}` });
  else if (by.status !== 'accepted') throw new HttpError(409, `${refOf(by)} is ${by.status}; a blend settles only with a proposed or accepted record`);
  for (const r of rows) {
    const now = await placedById(ctx.db, p.orgId, r.id);
    if (!now || now.status === 'superseded') continue;
    await updateDecision(ctx, p, refOf(now), { status: 'superseded', supersededBy: refOf(by), message: `superseded by ${refOf(by)}, settling conflicts/${c.number}` }, 'viewer');
  }
  return `${refOf(by)} accepted; ${rows.map(refOf).join(' and ')} superseded by it`;
}

/** A ruling on a records conflict by a person who rules every one of its records. */
export async function settleConflict(ctx: AppContext, p: Principal, n: number, input: unknown, surface: Surface): Promise<{ status: 'saved'; message: string }> {
  const parsed = SettleSchema.safeParse(input);
  if (!parsed.success) throw badRequest('send accept: true to settle it as picked, none: why they do not clash, or decline: why the pick is wrong');
  const c = await conflictOf(ctx.db, p.orgId, n);
  if (!c || c.kind !== 'records') throw new HttpError(404, `no conflict between records at conflicts/${n}; vantage_outline conflicts lists them`);
  if (c.state !== 'open') throw new HttpError(409, `conflicts/${n} is ${c.state}; its ruling stands`);
  const rows = await sides(ctx, p, c);
  if (!(await mayRuleAll(ctx.db, p, rows))) {
    if (isAgent(p)) throw forbidden(`settling conflicts/${n} stays with people: an agent settles only for a person who rules every record, where the ruling policy says agents: true; otherwise it files and picks, and tells the person it waits on`);
    const { names } = await conflictRulers(ctx.db, p.orgId, rows);
    throw forbidden(`only a person who rules ${rows.map(refOf).join(' and ')} settles conflicts/${n}${names.length ? `: ${names.join(', ')}` : ''}`);
  }
  const who = await personOf(ctx.db, p);
  const ruling = parsed.data;
  let message: string;
  if ('decline' in ruling) {
    await ctx.db.query("update standard_conflicts set ruling = 'declined', note = $3 where org_id = $1 and number = $2", [p.orgId, n, ruling.decline]);
    message = `declined the pick of conflicts/${n}; it stays open for a better one`;
  } else if ('none' in ruling || c.pick?.way === 'none') {
    const note = 'none' in ruling ? ruling.none : (ruling.note ?? c.pick!.reason);
    await close(ctx, c, 'dismissed', 'none', note, who);
    message = isChallenge(c) ? `ruled that ${rows.map(refOf).join('')} stands; the challenge of conflicts/${n} is not raised again` : `ruled conflicts/${n} not a conflict; ${rows.map(refOf).join(' and ')} are not raised again`;
  } else {
    const done = c.pick?.way === 'amend' ? await amend(ctx, p, c, rows, ruling.note) : await blend(ctx, p, c, rows);
    await close(ctx, c, 'settled', c.pick!.way, ruling.note ?? null, who);
    message = `settled conflicts/${n}: ${done}`;
  }
  await audit(ctx.db, ctx.log, { orgId: p.orgId, who, what: 'record.conflict.settle', surface, target: `conflicts/${n}`, details: { ruling: Object.keys(ruling)[0], way: c.pick?.way } });
  ctx.metrics.decisionRulings.add(1, { outcome: `conflict-${'decline' in ruling ? 'declined' : 'none' in ruling ? 'none' : 'settled'}` });
  ctx.log.info('conflict.ruled', { orgId: p.orgId, number: n, ruling: Object.keys(ruling)[0], way: c.pick?.way });
  return { status: 'saved', message };
}

/**
 * A write to an open records conflict's text: a better pick, evidence, or
 * case against, by anyone who may author; or a ruling (`ruling: accept`,
 * `none`, or `decline`, with `note:`), by a person who rules its records.
 */
export async function writeRecordConflict(ctx: AppContext, p: Principal, c: ConflictRow, text: string, surface: Surface): Promise<{ status: 'saved' | 'unchanged'; message: string }> {
  const current = readRecordText(await recordConflictText(ctx.db, p.orgId, c));
  const next = readRecordText(text);
  for (const k of KEPT) if (JSON.stringify(next.header[k]) !== JSON.stringify(current.header[k])) throw badRequest(`${k} stays as the hub keeps it; other records are a new conflict at conflicts`);
  if (next.sections.Why !== current.sections.Why) throw badRequest('## Why stays as it was filed; argue the pick under ## Pick and ## Against');
  const ruling = next.header['ruling'];
  if (ruling !== undefined && ruling !== current.header['ruling']) {
    if (!RECORD_RULINGS.includes(ruling as RecordRuling)) throw badRequest(`ruling is one of ${RECORD_RULINGS.join(', ')}, with note: why (needed for none and decline)`);
    const note = typeof next.header['note'] === 'string' ? next.header['note'].trim() : '';
    const input = ruling === 'accept' ? { accept: true, ...(note ? { note } : {}) } : { [String(ruling)]: note };
    return settleConflict(ctx, p, c.number, input, surface);
  }
  const changed = JSON.stringify(next.header['pick']) !== JSON.stringify(current.header['pick']) || next.sections.Pick !== current.sections.Pick || next.sections.Evidence !== current.sections.Evidence || next.sections.Against !== current.sections.Against;
  if (!changed) return { status: 'unchanged', message: `unchanged: conflicts/${c.number}` };
  if (c.state !== 'open') throw badRequest(`conflicts/${c.number} is ${c.state}; its ruling stands`);
  if (!(await accessibleWorkspaces(ctx.db, p)).some((w) => w.role === 'author')) throw forbidden('changing a pick needs the author role in a space');
  for (const s of ['Evidence', 'Against'] as const) if (!next.sections[s]) throw badRequest(`## ${s} is empty`);
  const rows = await sides(ctx, p, c);
  const pick = await pickOf(ctx.db, p.orgId, next.header['pick'], next.sections.Pick, rows);
  if (isChallenge(c) && rows[0]) checkChallenge(rows[0], c.passages ?? [], pick);
  await ctx.db.query("update standard_conflicts set pick = $3, evidence = $4, against = $5, ruling = null, note = null where org_id = $1 and number = $2 and state = 'open'", [p.orgId, c.number, JSON.stringify(pick), next.sections.Evidence, next.sections.Against]);
  const who = await personOf(ctx.db, p);
  await audit(ctx.db, ctx.log, { orgId: p.orgId, who, what: 'record.conflict.pick', surface, target: `conflicts/${c.number}`, details: { way: pick.way, confidence: pick.confidence } });
  return { status: 'saved', message: `conflicts/${c.number} now picks ${pick.way} (${pick.confidence})` };
}
