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
 *
 * A clash its agent is sure or fairly sure of settles itself (VAN-3190):
 * the hub applies the pick when it is filed or changed, in the name of a
 * person who rules every record, and that person undoes it in one act. A
 * split pick, a blend, and a challenge to one record wait on a person.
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
import { personPrincipal } from '../models/desk.ts';
import { conflictRulers, KEPT, pickOf, readRecordText, recordConflictText, RECORD_RULINGS, type RecordRuling } from './records.ts';
import { checkChallenge, isChallenge } from './challenge.ts';
import { BY_HUB } from './replaced.ts';
import { applySwaps, swapsOf, undoSwaps } from './swaps.ts';
import { heldBy, settleHeld } from '../tracking/held.ts';

/** `all`, on a challenge: the ruling is for every open challenge to its record, so its rulers rule once (VAN-0015 point 4). */
const all = z.literal(true).optional();
export const SettleSchema = z.union([
  z.object({ accept: z.literal(true), note: z.string().trim().min(1).max(500).optional(), all }).strict(),
  z.object({ none: z.string().trim().max(500), all }).strict(),
  z.object({ decline: z.string().trim().min(1, 'say why the pick is declined').max(500) }).strict(),
  z.object({ undo: z.literal(true) }).strict(),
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
    // A ruling whose own act replaced a record finds the clash closed by the hub already, and stands in its place.
    await tx.query("update standard_conflicts set state = $3, ruling = $4, note = $5, ruled_by = $6, ruled_at = now() where org_id = $1 and number = $2 and (state = 'open' or ruled_by = $7)", [c.org_id, c.number, state, ruling, note, who, BY_HUB]);
  });
}

/** Applies an accepted amend pick: the changed record's passage swapped, and the record that stands named in its related. */
async function amend(ctx: AppContext, p: Principal, c: ConflictRow, rows: readonly PlacedRow[], note: string | undefined, byAgent = false): Promise<string> {
  const pick = c.pick!;
  const target = rows.find((r) => r.id === pick.amend);
  const keep = rows.find((r) => r.id === pick.keep);
  // A challenge changes its one record, and names no record that stands (VAN-0015).
  const alone = isChallenge(c);
  if (!target || (!keep && !alone)) throw new HttpError(409, `conflicts/${c.number}'s pick names a record it no longer holds; patch the pick`);
  const swaps = swapsOf(pick);
  const applied = applySwaps(target, swaps);
  if ('missing' in applied) throw new HttpError(409, `${refOf(target)} changed since the pick: "${applied.missing.old.slice(0, 80)}" is no longer once in it. Patch the pick against its text as it stands`);
  const related = (await placedByIds(ctx.db, p.orgId, target.related)).map(refOf);
  const decides = applied.changed.includes('decision');
  // An agent that settles for its person brings their words: the ruling's note is what they said (VAN-0015).
  if (isAgent(p) && decides && !note) throw badRequest(`settling conflicts/${c.number} changes the Decision of ${refOf(target)}: send note: with what your person said, in their words (guide#a-records-two-parts)`);
  const said = isAgent(p) && decides ? { said: [...target.said, ...(note ? [note] : [])] } : {};
  await updateDecision(
    ctx,
    p,
    refOf(target),
    { ...Object.fromEntries(applied.changed.map((f) => [f, applied.text[f]])), ...(keep ? { related: [...new Set([...related, refOf(keep)])] } : {}), ...said, changes: 'none', message: keep ? `amended to settle conflicts/${c.number}: ${refOf(keep)} stands${byAgent ? `. ${BY_AGENT} settled it, with no person's yes (VAN-3190); its rulers undo it at conflicts/${c.number}` : ''}` : `changed by its rulers, who took the better way of conflicts/${c.number}` },
    'viewer',
    // A settlement is a ruling: its rulers passed the gate above, and the work the clash held hears it once it closes (VAN-0025).
    { ruled: true },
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
    await updateDecision(ctx, p, refOf(now), { status: 'superseded', supersededBy: refOf(by), message: `superseded by ${refOf(by)}, settling conflicts/${c.number}` }, 'viewer', { ruled: true });
  }
  return `${refOf(by)} accepted; ${rows.map(refOf).join(' and ')} superseded by it`;
}

/** What a write's answer adds when its pick settled the conflict at once. */
export const SETTLED_ALONE = '. You were sure enough, so the hub settled it at once (VAN-3190); its rulers see it as news and may undo it. Tell your person what changed, in a line';

/** Who the hub names as the ruler of a clash its agent settled alone. */
export const BY_AGENT = 'The agent that found it';

/** Whether a conflict settles with no person: a clash between records, with a pick its agent is sure or fairly sure of that changes no more than one passage. */
export const settlesAlone = (c: Pick<ConflictRow, 'kind' | 'state' | 'lines' | 'pick' | 'ruling'>): boolean =>
  c.kind === 'records' && c.state === 'open' && !isChallenge(c) && c.ruling !== 'declined' && !!c.pick && (c.pick.way === 'amend' || c.pick.way === 'none') && !c.pick.more?.length && c.pick.confidence !== 'split';

/**
 * Settles a conflict its agent is sure of, with no person (VAN-3190).
 * It acts as a person who rules every record, so the record's own gate
 * holds. A pick that no longer applies leaves the conflict open, for a
 * better pick or a person. Answers whether it settled.
 */
export async function settleAlone(ctx: AppContext, orgId: string, n: number): Promise<boolean> {
  const c = await conflictOf(ctx.db, orgId, n);
  if (!c || !settlesAlone(c)) return false;
  const rows = new Map((await placedByIds(ctx.db, orgId, c.lines)).map((r) => [r.id, r]));
  const records = c.lines.flatMap((id) => (rows.has(id) ? [rows.get(id)!] : []));
  const ruler = (await conflictRulers(ctx.db, orgId, records)).ids[0];
  const p = ruler ? await personPrincipal(ctx.db, ruler) : undefined;
  if (!p || records.length !== c.lines.length || !(await mayRuleAll(ctx.db, p, records))) return false;
  const held = await heldBy(ctx, ctx.db, orgId, `conflict:${n}`);
  try {
    if (c.pick!.way === 'none') await close(ctx, c, 'dismissed', 'none', c.pick!.reason, BY_AGENT);
    else {
      await amend(ctx, p, c, records, undefined, true);
      await close(ctx, c, 'settled', 'amend', null, BY_AGENT);
    }
  } catch (err) {
    if (!(err instanceof HttpError)) throw err;
    ctx.log.info('conflict.alone.left', { orgId, number: n, why: err.message });
    return false;
  }
  await settleHeld(ctx, p, held, c.pick!.way !== 'none', `conflicts/${n} was settled`);
  await audit(ctx.db, ctx.log, { orgId, who: BY_AGENT, what: 'record.conflict.settle', surface: 'system', target: `conflicts/${n}`, details: { ruling: 'accept', way: c.pick!.way, confidence: c.pick!.confidence, alone: true } });
  ctx.metrics.decisionRulings.add(1, { outcome: 'conflict-settled-alone' });
  ctx.log.info('conflict.ruled', { orgId, number: n, ruling: 'accept', way: c.pick!.way, alone: true });
  return true;
}

/** Settles every open conflict that settles alone, on every hub. The hub runs it with its migrations. Answers how many it settled. */
export async function settleSureConflicts(ctx: AppContext): Promise<number> {
  const open = await ctx.db.query<{ org_id: string; number: number }>("select org_id, number from standard_conflicts where kind = 'records' and state = 'open' order by org_id, number");
  let settled = 0;
  for (const c of open) if (await settleAlone(ctx, c.org_id, c.number)) settled++;
  return settled;
}

/** Undoes a settlement an agent made alone: the passage goes back as it was, and the conflict opens again as declined. */
async function undo(ctx: AppContext, p: Principal, c: ConflictRow, rows: readonly PlacedRow[]): Promise<string> {
  if (c.state === 'open' || c.ruled_by !== BY_AGENT) throw new HttpError(409, `conflicts/${c.number} was not settled by an agent alone; a person's ruling stands`);
  const pick = c.pick;
  if (c.state === 'settled' && pick?.way === 'amend') {
    const target = rows.find((r) => r.id === pick.amend);
    const back = target ? undoSwaps(target, swapsOf(pick)) : undefined;
    if (!target || !back || 'missing' in back) throw new HttpError(409, `the record changed since the fix: its new words are no longer once in it. Change the record by hand, then rule conflicts/${c.number}`);
    await updateDecision(ctx, p, refOf(target), { ...Object.fromEntries(back.changed.map((f) => [f, back.text[f]])), changes: 'none', message: `undid the fix of conflicts/${c.number}, which an agent made alone` }, 'viewer');
  }
  await ctx.db.transaction(async (tx) => {
    await lockStandards(tx, c.org_id);
    await tx.query("update standard_conflicts set state = 'open', ruling = 'declined', note = $3, ruled_by = null, ruled_at = null where org_id = $1 and number = $2", [c.org_id, c.number, 'Its ruler undid the fix an agent made alone.']);
  });
  return `undid conflicts/${c.number}; it is open again, and waits for a better pick or your ruling`;
}

/** The reason a challenge's ruler gives with no words of their own: the case its filer made for the record as it stands. */
export function standsBecause(against: string | null): string {
  const text = (against ?? '').replace(/\s+/g, ' ').trim();
  const cut = text.length > 380 ? `${text.slice(0, 380).replace(/\s+\S*$/, '')}...` : text;
  return cut ? `Kept as written. The case for it, as the challenge gave it: ${cut}` : 'Kept as written.';
}

/**
 * A ruling on a records conflict by a person who rules every one of its
 * records. With `all`, on a challenge, it rules every open challenge to
 * the same record, oldest first, so its rulers rule once (VAN-0015 point
 * 4): one that no longer applies stays open, and the answer says which.
 */
export async function settleConflict(ctx: AppContext, p: Principal, n: number, input: unknown, surface: Surface): Promise<{ status: 'saved'; message: string }> {
  const parsed = SettleSchema.safeParse(input);
  if (!parsed.success) throw badRequest('send accept: true to settle it as picked, none: why they do not clash, or decline: why the pick is wrong');
  const { all: every, ...ruling } = parsed.data as Settle & { all?: true };
  const first = await conflictOf(ctx.db, p.orgId, n);
  if (!every || !first || !isChallenge(first) || first.state !== 'open') return settleOne(ctx, p, n, ruling as Settle, surface);
  const open = await ctx.db.query<ConflictRow>("select * from standard_conflicts where org_id = $1 and kind = 'records' and state = 'open' and pair = $2 order by number", [p.orgId, first.lines[0]!]);
  // Taking the better ways skips one its rulers declined: it waits for a better pick.
  const mine = open.filter((c) => isChallenge(c) && ('none' in ruling || (c.ruling !== 'declined' && !!c.pick)));
  const done: number[] = [];
  const left: string[] = [];
  for (const c of mine) {
    try {
      await settleOne(ctx, p, c.number, ruling as Settle, surface);
      done.push(c.number);
    } catch (err) {
      // The first is the one the person ruled on: its refusal is theirs to read. Another that no longer applies stays open.
      if (!(err instanceof HttpError) || err.status !== 409 || !done.length) throw err;
      left.push(`conflicts/${c.number} stays open: ${err.message}`);
    }
  }
  const ref = (await sides(ctx, p, first)).map(refOf).join('');
  const what = 'none' in ruling ? `ruled that ${ref} stands against ${done.length === 1 ? 'its challenge' : `all ${done.length} challenges`}` : `changed ${ref} to ${done.length === 1 ? 'the better way' : `all ${done.length} better ways`}`;
  return { status: 'saved', message: `${what} (${done.map((x) => `conflicts/${x}`).join(', ')})${left.length ? `; ${left.join('; ')}` : ''}` };
}

async function settleOne(ctx: AppContext, p: Principal, n: number, ruling: Settle, surface: Surface): Promise<{ status: 'saved'; message: string }> {
  const c = await conflictOf(ctx.db, p.orgId, n);
  if (!c || c.kind !== 'records') throw new HttpError(404, `no conflict between records at conflicts/${n}; vantage_outline conflicts lists them`);
  const undoing = 'undo' in ruling;
  if (c.state !== 'open' && !undoing) throw new HttpError(409, `conflicts/${n} is ${c.state}; its ruling stands`);
  const rows = await sides(ctx, p, c);
  if (undoing && isAgent(p)) throw forbidden(`undoing conflicts/${n} stays with a person who rules its records`);
  if (!(await mayRuleAll(ctx.db, p, rows))) {
    if (isAgent(p)) throw forbidden(`settling conflicts/${n} stays with people: an agent settles only for a person who rules every record, where the ruling policy says agents: true; otherwise it files and picks, and tells the person it waits on`);
    const { names } = await conflictRulers(ctx.db, p.orgId, rows);
    throw forbidden(`only a person who rules ${rows.map(refOf).join(' and ')} settles conflicts/${n}${names.length ? `: ${names.join(', ')}` : ''}`);
  }
  const who = await personOf(ctx.db, p);
  const held = c.state === 'open' ? await heldBy(ctx, ctx.db, p.orgId, `conflict:${n}`) : [];
  let changed = false;
  let message: string;
  if ('undo' in ruling) {
    message = await undo(ctx, p, c, rows);
  } else if ('decline' in ruling) {
    await ctx.db.query("update standard_conflicts set ruling = 'declined', note = $3 where org_id = $1 and number = $2", [p.orgId, n, ruling.decline]);
    message = `declined the pick of conflicts/${n}; it stays open for a better one`;
  } else if ('none' in ruling || c.pick?.way === 'none') {
    // A challenge's ruler may rule with no words: the case its filer made for the record is the reason agents read (VAN-0015).
    const said = 'none' in ruling ? ruling.none : (ruling.note ?? c.pick!.reason);
    if (!said && !isChallenge(c)) throw badRequest('none: says why they do not clash');
    if (!said && isAgent(p)) throw badRequest(`none: says why ${rows.map(refOf).join('')} stands, in your person's words`);
    const note = said || standsBecause(c.against);
    await close(ctx, c, 'dismissed', 'none', note, who);
    message = isChallenge(c) ? `ruled that ${rows.map(refOf).join('')} stands; the challenge of conflicts/${n} is not raised again` : `ruled conflicts/${n} not a conflict; ${rows.map(refOf).join(' and ')} are not raised again`;
  } else {
    const done = c.pick?.way === 'amend' ? await amend(ctx, p, c, rows, ruling.note) : await blend(ctx, p, c, rows);
    await close(ctx, c, 'settled', c.pick!.way, ruling.note ?? null, who);
    message = `settled conflicts/${n}: ${done}`;
    changed = true;
  }
  // A decline keeps the clash open, so its hold stands; any other ruling ends it.
  if (!('decline' in ruling) && !('undo' in ruling)) await settleHeld(ctx, p, held, changed, `conflicts/${n} was ${changed ? 'settled' : 'ruled not a conflict'}`);
  await audit(ctx.db, ctx.log, { orgId: p.orgId, who, what: 'record.conflict.settle', surface, target: `conflicts/${n}`, details: { ruling: Object.keys(ruling)[0], way: c.pick?.way } });
  ctx.metrics.decisionRulings.add(1, { outcome: `conflict-${'undo' in ruling ? 'undone' : 'decline' in ruling ? 'declined' : 'none' in ruling ? 'none' : 'settled'}` });
  ctx.log.info('conflict.ruled', { orgId: p.orgId, number: n, ruling: Object.keys(ruling)[0], way: c.pick?.way });
  return { status: 'saved', message };
}

/**
 * A write to an open records conflict's text: a better pick, evidence, or
 * case against, by anyone who may author; or a ruling (`ruling: accept`,
 * `none`, or `decline`, with `note:`, and `all: true` for every open
 * challenge to the record), by a person who rules its records.
 */
export async function writeRecordConflict(ctx: AppContext, p: Principal, c: ConflictRow, text: string, surface: Surface): Promise<{ status: 'saved' | 'unchanged'; message: string }> {
  const current = readRecordText(await recordConflictText(ctx.db, p.orgId, c));
  const next = readRecordText(text);
  for (const k of KEPT) if (JSON.stringify(next.header[k]) !== JSON.stringify(current.header[k])) throw badRequest(`${k} stays as the hub keeps it; other records are a new conflict at conflicts`);
  if (next.sections.Why !== current.sections.Why) throw badRequest('## Why stays as it was filed; argue the pick under ## Pick and ## Against');
  const ruling = next.header['ruling'];
  if (ruling !== undefined && ruling !== current.header['ruling']) {
    if (!RECORD_RULINGS.includes(ruling as RecordRuling)) throw badRequest(`ruling is one of ${RECORD_RULINGS.join(', ')}, with note: why (needed for decline, and for none between two records), and all: true to rule every open challenge to the record at once`);
    const note = typeof next.header['note'] === 'string' ? next.header['note'].trim() : '';
    const all = next.header['all'] === true && (ruling === 'accept' || ruling === 'none') ? { all: true } : {};
    const input = ruling === 'accept' ? { accept: true, ...(note ? { note } : {}), ...all } : ruling === 'undo' ? { undo: true } : { [String(ruling)]: note, ...all };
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
  const settled = await settleAlone(ctx, p.orgId, c.number);
  return { status: 'saved', message: `conflicts/${c.number} now picks ${pick.way} (${pick.confidence})${settled ? SETTLED_ALONE : ''}` };
}
