/**
 * Ruling on a proposed record (VAN-3069, VAN-3073, VAN-2016). Who rules is
 * authority.ts: the record's ruling policy, or with none its owner, its
 * decision makers, its workspace's owner, or the admins. A ruler accepts or
 * declines in one act. Where the policy needs more than one, each accept is
 * an approval of the record's current revision, and the record moves to
 * Accepted when enough rulers approved the same revision; one decline
 * declines it. An agent rules only where the policy says `agents: true`.
 */
import { leadOf } from './lead.ts';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { isAgent, type Principal } from '../auth/principal.ts';
import { accessibleWorkspaces } from '../authz.ts';
import { audit } from '../audit.ts';
import { badRequest, forbidden, HttpError } from '../http.ts';
import { placedById, placedByIds, refOf, setRevision, type PlacedRow } from './repo.ts';
import { present, recordUrl, requireDecision } from './read.ts';
import { remember, updateDecision, whoOf } from './write.ts';
import { tellProposer } from '../sprout/answer-back.ts';
import { heldBy, settleHeld } from '../tracking/held.ts';
import { rulePromotion } from './move.ts';
import type { Decision } from './types.ts';
import { addressesOf } from '../auth/people.ts';
import { openToNamed } from '../in-service.ts';
import { approvalCount, approvedBy, headRevision } from './approvals.ts';
import { authorityOf, backWith, layerWords, mustRule, ownerOf, RULED, WAITING_SQL, waits, type Authority, type Ruled } from './authority.ts';
import { markClash } from './revision.ts';
import { refuseRewritten } from './seen.ts';
import { carry } from './carry.ts';
import { contentText } from './revision-text.ts';
import { overrides } from '../roles.ts';
import { AskAnswerSchema, AskError, rulingFromAsk, type AskAnswer, type RecordAsk } from './ask.ts';

export { waits } from './authority.ts';

/** The people each record waits on now, by record id: its rulers, less anyone who already approved its current revision; a clashing revision waits on its proposer alone (VAN-3087). */
async function waitingOn(db: Db, p: Principal, rows: readonly Ruled[]): Promise<Set<string>> {
  const authority = await authorityOf(db, p.orgId, rows);
  const mine = rows.filter((r) => (backWith(r) ? backWith(r) === p.userId : authority.get(r.id)?.rulers.includes(p.userId))).map((r) => r.id);
  const done = await approvedBy(db, p.userId, mine);
  return new Set(mine.filter((id) => !done.has(id)));
}

/** A proposed record that waits on a person, as their own work lists it. */
export interface WaitingRecord {
  /** The record's id, as an item's decision link names it. */
  readonly id: string;
  readonly ref: string;
  readonly title: string;
  readonly workspace: string;
  /** The record's page, from the hub's root. */
  readonly url: string;
  /** When it was last written, so its row ages from then. */
  readonly updated: string;
  readonly supersedes: string | null;
  /** The registry a pending promotion moves it to; null when it waits as a proposal. */
  readonly promotion: string | null;
  /** Why a pending revision of the accepted record was proposed, what it changes, and whether it clashes and is back with the reader to write again; null when none waits (VAN-3087). */
  readonly revision: { readonly why: string; readonly fields: readonly string[]; readonly clash: boolean } | null;
  /** The first sentence of its decision, so a row says what accepting it means. */
  readonly lead: string;
  /** Who wants the ruling: who proposed its waiting revision, else the first author it names; null when it names none. */
  readonly by: string | null;
  /** The registry it sits in, and the batch it was drafted in: records of one batch in one registry are one card. */
  readonly registry: string;
  readonly batch: string | null;
  /** The people it names to decide it. */
  readonly deciders: readonly string[];
}

/** The most proposed records read to find those that wait on a person. */
const RECORD_SCAN = 500;

/** The proposed records that wait on the person, in workspaces they can open, newest first. */
export async function recordsWaitingOn(ctx: AppContext, p: Principal, limit: number): Promise<{ rows: WaitingRecord[]; total: number }> {
  const open = (await accessibleWorkspaces(ctx.dbRead, p)).map((w) => w.id);
  // A record waits on the people it names to decide it, and on its owner, wherever it sits (VAN-3073).
  const addresses = await addressesOf(ctx.dbRead, p.userId);
  const candidates = await ctx.dbRead.query<Ruled>(
    `select ${RULED} from decisions d join decision_registries r on r.id = d.registry_id
      where d.org_id = $1 and ${WAITING_SQL}
        and (r.workspace_id = any($2::text[]) or ((lower(d.owner) = any($3::text[]) or lower(d.promotion->>'owner') = any($3::text[]) or exists (select 1 from jsonb_array_elements_text(d.deciders) x where lower(x) = any($3::text[]))) and ${openToNamed('r.workspace_id')})) order by d.updated_at desc limit ${RECORD_SCAN}`,
    [p.orgId, open, addresses],
  );
  const waiting = await waitingOn(ctx.dbRead, p, candidates);
  const mine = candidates.filter((c) => waiting.has(c.id)).map((c) => c.id);
  const order = new Map(mine.map((id, i) => [id, i]));
  const placed = (await placedByIds(ctx.dbRead, p.orgId, mine.slice(0, limit))).sort((a, b) => order.get(a.id)! - order.get(b.id)!);
  const touched = new Map(placed.map((r) => [r.id, r.updated_at.toISOString()]));
  const rows = (await present(ctx, p, placed)).map((d) => ({
    id: d.id,
    ref: d.ref,
    title: d.title,
    workspace: d.workspace,
    url: recordUrl(d.workspace, d.ref),
    updated: touched.get(d.id) ?? d.updatedOn,
    supersedes: d.supersedes?.ref ?? null,
    promotion: d.status === 'accepted' ? (d.promotion?.to ?? null) : null,
    revision: d.status === 'accepted' && d.revision ? { why: d.revision.why, fields: d.revision.fields, clash: d.revision.clash !== null } : null,
    lead: leadOf(d.decision),
    by: (d.status === 'accepted' && d.revision ? d.revision.by : d.authors[0]) ?? null,
    registry: d.registry,
    batch: d.batch,
    deciders: d.deciders,
  }));
  return { rows, total: mine.length };
}

/** What a record changes, in a few words: `supersedes ORC-0012`. */
export function changesOf(r: Pick<WaitingRecord, 'supersedes' | 'promotion' | 'revision'>): string {
  return [...(r.revision ? [`${r.revision.clash ? 'your revision' : 'revision'} of ${r.revision.fields.join(', ')}: ${r.revision.why}`] : []), ...(r.promotion ? [`moves to ${r.promotion}`] : []), ...(r.supersedes ? [`supersedes ${r.supersedes}`] : [])].join(', ');
}

/** `forOwner`: an admin rules for the person the record waits on, who cannot or needs help; the history says so (VAN-3073). */
const ForOwner = z.literal(true).optional();
export const RulingSchema = z.union([
  z.object({ accept: z.literal(true), note: z.string().trim().min(1).max(500).optional(), forOwner: ForOwner }).strict(),
  z.object({ decline: z.string().trim().min(1, 'say why it is declined').max(500), forOwner: ForOwner }).strict(),
]);
export type Ruling = z.infer<typeof RulingSchema>;

/** Whether the person may rule on the record now: it waits, they are among its rulers and have not approved its revision, and an agent asks only where the policy lets it. */
export async function mayRule(db: Db, p: Principal, row: PlacedRow): Promise<boolean> {
  if (!waits(row)) return false;
  const a = (await authorityOf(db, p.orgId, [row])).get(row.id)!;
  if (isAgent(p) && !a.agents) return false;
  return (await waitingOn(db, p, [row])).has(row.id);
}

/**
 * Whether the person rules every one of these records now: the seam a
 * ruling with no proposed record passes, such as a conflict ruled not a
 * conflict (VAN-3072). Each record passes the one gate, as a change to
 * what it decides; a conflict is settled by people, never an agent.
 */
export async function mayRuleAll(db: Db, p: Principal, rows: readonly PlacedRow[]): Promise<boolean> {
  if (!rows.length) return false;
  for (const r of rows) {
    try {
      await mustRule(db, p, r, refOf(r), 'amend', 'rule');
    } catch {
      return false;
    }
  }
  return true;
}

/** Of these records, the ids of the proposed ones the reader may accept or decline, so a list can show the controls on their rows. */
export async function ruleableIds(db: Db, p: Principal, ids: readonly string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const rows = await db.query<Ruled>(
    `select ${RULED} from decisions d join decision_registries r on r.id = d.registry_id
      where d.org_id = $1 and ${WAITING_SQL} and d.id = any($2::text[])`,
    [p.orgId, [...ids]],
  );
  const authority = await authorityOf(db, p.orgId, rows);
  const open = rows.filter((r) => !isAgent(p) || authority.get(r.id)!.agents);
  return waitingOn(db, p, open);
}

/** Who acted, in the words a revision's message ends with: a deputy for their ruler, an agent for its person. */
function actingFor(a: Authority, p: Principal, rulerLabel: string | null): string {
  const deputy = a.deputyFor.get(p.userId);
  return [deputy && rulerLabel ? ` (by a deputy, for ${rulerLabel})` : '', p.agent ? ` (through ${p.agent.label})` : ''].join('');
}

/** The ruling a choice of the record's ask makes, and the words it keeps as said; a record with no ask, or a label it does not offer, is refused. */
function choiceRuling(at: string, ask: RecordAsk | null, a: AskAnswer): { readonly ruling: Ruling; readonly said: string; readonly label: string } {
  if (!ask) throw badRequest(`${at} asks no question; send accept: true, or decline: why`);
  try {
    const r = rulingFromAsk(ask, a);
    const forOwner = a.forOwner ? { forOwner: true as const } : {};
    return { ruling: r.accept ? { accept: true, note: r.note, ...forOwner } : { decline: r.note, ...forOwner }, said: r.said, label: r.label };
  } catch (err) {
    if (err instanceof AskError) throw badRequest(err.message);
    throw err;
  }
}

/** Accepts a proposed record, or declines it with a note, as one of its rulers; under a policy that needs more than one, an accept is an approval until enough rulers gave one. */
export async function ruleDecision(ctx: AppContext, p: Principal, ref: string, input: unknown): Promise<Decision> {
  const answer = AskAnswerSchema.safeParse(input);
  const parsed = answer.success ? undefined : RulingSchema.safeParse(input);
  if (parsed && !parsed.success) throw badRequest('send accept: true (with an optional note), or decline: why it is declined, or option: one of the labels its ask offers, with text: your own words if you have any');
  const { row } = await requireDecision(ctx, p, ref, 'viewer');
  const at = refOf(row);
  // A choice of its ask is the ruling, and the choice as it was put is what its person said (VAN-0024, VAN-0017).
  const fromAsk = answer.success ? choiceRuling(at, row.ask, answer.data) : undefined;
  const asked = fromAsk?.said;
  const ruling: Ruling = fromAsk ? fromAsk.ruling : parsed!.data!;
  await refuseRewritten(ctx.db, p, row);
  if (!waits(row)) throw new HttpError(409, `${at} is ${row.status}, not proposed; only a proposed record, or an accepted one whose promotion or revision waits, is accepted or declined`);
  const accept = 'accept' in ruling;
  const authority = (await authorityOf(ctx.db, p.orgId, [row])).get(row.id)!;
  // An admin may act for the person it waits on at any layer, on purpose and on the record (VAN-3073); never through an agent.
  const forOwner = !authority.rulers.includes(p.userId) && overrides(p) && !isAgent(p) && ruling.forOwner === true;
  const owner = ownerOf(row);
  // Its proposer drops their own waiting revision, as a ruler declines it (VAN-3087).
  const own = !accept && row.status === 'accepted' && row.revision?.by === p.userId;
  if (!forOwner && !own) {
    try {
      await mustRule(ctx.db, p, row, at, accept ? 'accept' : 'decline', 'rule');
    } catch (err) {
      if (overrides(p) && !isAgent(p) && err instanceof HttpError && err.status === 403) throw forbidden(`${err.message}; as an admin you may rule for them with forOwner: true, and the history says so`);
      throw err;
    }
  }
  if (accept && !forOwner && !row.revision && (await approvedBy(ctx.db, p.userId, [row.id])).has(row.id)) throw new HttpError(409, `you already approved ${at} as it stands; it waits for ${authority.needs} rulers in all`);
  const helped = forOwner ? ` (by an admin, for ${owner ?? `its rulers, by ${layerWords(authority.policy?.from.rulers)}`})` : actingFor(authority, p, await rulerLabel(ctx.db, authority.deputyFor.get(p.userId)));
  const via = p.agent ? 'agent' : forOwner ? 'admin' : authority.deputyFor.has(p.userId) ? 'deputy' : 'person';
  if (row.status === 'accepted' && row.revision) {
    // A ruler's ruling on a pending revision: accept applies it in place, decline leaves the record as it stands (VAN-3087).
    const d = await ruleRevision(ctx, p, row, ruling, helped);
    if (!own) await tellProposer(ctx, p, row.id, accept ? undefined : ruling.decline, accept ? 'accepted' : 'declined');
    ctx.metrics.decisionRulings.add(1, { outcome: accept ? 'revision-accepted' : 'revision-declined', via });
    ctx.log.info('decision.ruled', { id: row.id, ref: at, outcome: accept ? 'revision-accepted' : 'revision-declined', via });
    return d;
  }
  if (row.status === 'accepted' && row.promotion) {
    // The new owner's ruling on a promotion: accept moves it under their authority, decline leaves it where it stands.
    const d = await rulePromotion(ctx, p, row, accept ? { accept: true, ...(ruling.note ? { note: ruling.note } : {}) } : { decline: ruling.decline }, helped);
    ctx.metrics.decisionRulings.add(1, { outcome: accept ? 'promoted' : 'promotion-declined', via });
    ctx.log.info('decision.ruled', { id: row.id, ref: at, outcome: accept ? 'promoted' : 'promotion-declined', via });
    return d;
  }
  if (accept && !forOwner && authority.needs > 1) {
    const given = await approve(ctx, p, row, authority, ruling.note);
    if (given < authority.needs) {
      ctx.metrics.decisionRulings.add(1, { outcome: 'approved', via });
      ctx.log.info('decision.ruled', { id: row.id, ref: at, outcome: 'approved', approvals: given, needs: authority.needs, via });
      return (await present(ctx, p, [row]))[0]!;
    }
  }
  // The gate passed above; the write needs only to read the record, and keeps who acted.
  // An agent that rules sends what its person said as its note; it stays on the record as the words the Decision rests on (VAN-0015).
  const said = accept && asked ? { said: [...row.said, asked] } : accept && isAgent(p) && ruling.note ? { said: [...row.said, ruling.note] } : {};
  // Words kept in said are its deciders' alone, so the history every reader sees names the choice, never the words (VAN-0030).
  const noted = !accept ? '' : asked ? `: ${fromAsk!.label}` : said.said ? ", on its person's word" : ruling.note ? `: ${ruling.note}` : '';
  const message = `${accept ? `accepted${noted}` : `declined: ${ruling.decline}`}${helped}`;
  const d = await updateDecision(ctx, p, at, { status: accept ? 'accepted' : 'declined', message, ...said }, 'viewer', { ruled: true });
  ctx.metrics.decisionRulings.add(1, { outcome: accept ? 'accepted' : 'declined', via });
  ctx.log.info('decision.ruled', { id: row.id, ref: at, outcome: accept ? 'accepted' : 'declined', via });
  return d;
}

/**
 * Applies a pending revision as a new revision of the same record, by a ruler who accepted it, or drops it with the decline's note (VAN-3087).
 * A record that changed since takes the revision as it reads now; only a revision that changed the same lines is refused, and goes back to its proposer.
 */
async function ruleRevision(ctx: AppContext, p: Principal, row: PlacedRow, ruling: Ruling, helped: string): Promise<Decision> {
  const r = row.revision!;
  const at = refOf(row);
  const who = await maybe<{ label: string; name: string }>(ctx.db, 'select coalesce(lower(email), display_name, subject) as label, coalesce(display_name, email, subject) as name from users where id = $1', [r.by]);
  const by = who?.label ?? 'someone no longer on the hub';
  if ('decline' in ruling) {
    const own = r.by === p.userId;
    const held = await heldBy(ctx, ctx.db, p.orgId, `record:${row.id}`);
    await ctx.db.transaction(async (tx) => {
      await setRevision(tx, row.id, null);
      await remember(ctx, tx, p, row.id, `${own ? 'revision dropped by its proposer' : `revision by ${by} declined`}: ${ruling.decline}${helped}`, 'decision.revision.decline');
    });
    // The record stands as it was, so the work its revision held goes on as planned (VAN-0025).
    await settleHeld(ctx, p, held, false, `the revision of ${at} was ${own ? 'dropped' : 'declined'}`);
    return (await present(ctx, p, [(await placedById(ctx.db, p.orgId, row.id))!]))[0]!;
  }
  const [inForce] = await present(ctx, p, [row]);
  const c = carry(r, contentText(inForce!), row.said);
  if (!c.ok) {
    await markClash(ctx, p, row, true);
    throw new HttpError(409, `${at} and this revision changed the same lines, so the hub cannot carry it onto the record as it reads now. It is back with ${who?.name ?? 'its proposer'} to write again, and it waits on you no longer`);
  }
  const said = isAgent(p) && ruling.note ? { said: [...(c.patch.said ?? row.said), ruling.note] } : {};
  const message = `revision by ${by} accepted${c.moved ? ', carried onto the record as it reads now' : ''}${said.said ? ", on its person's word" : ruling.note ? `: ${ruling.note}` : ''} (it said: ${r.why})${helped}`;
  return updateDecision(ctx, p, at, { ...c.patch, ...said, message: message.slice(0, 500) }, 'viewer', { ruled: true, accepting: true });
}

async function rulerLabel(db: Db, id: string | undefined): Promise<string | null> {
  if (!id) return null;
  return (await maybe<{ label: string }>(db, 'select coalesce(lower(email), display_name, subject) as label from users where id = $1', [id]))?.label ?? null;
}

/** Keeps one ruler's approval of the record's current revision, and answers how many different rulers approved it. A deputy's approval counts for the ruler they stand for. */
async function approve(ctx: AppContext, p: Principal, row: PlacedRow, a: Authority, note: string | undefined): Promise<number> {
  const head = await headRevision(ctx.db, row.id);
  if (!head) throw new HttpError(409, `${refOf(row)} has no revision to approve`);
  const forUser = a.deputyFor.get(p.userId) ?? null;
  await ctx.db.query(
    `insert into decision_approvals (decision_id, user_id, revision_id, for_user, agent) values ($1, $2, $3, $4, $5)
     on conflict (decision_id, user_id) do update set revision_id = excluded.revision_id, for_user = excluded.for_user, agent = excluded.agent, at = now()`,
    [row.id, p.userId, head, forUser, p.agent?.label ?? null],
  );
  await audit(ctx.db, ctx.log, { orgId: p.orgId, who: whoOf(p), what: 'decision.approve', surface: p.surface, target: `decision:${row.id}`, details: { ref: refOf(row), revision: head, ...(forUser ? { for: forUser } : {}), ...(note ? { note } : {}) } });
  return approvalCount(ctx.db, row.id, head);
}
