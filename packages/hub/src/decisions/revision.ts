/**
 * A proposed revision of an accepted record (VAN-3087). A write its writer
 * may not make alone, because it changes the record's Decision,
 * Consequences, or position, waits beside the record under the same number
 * instead of being refused. The record in force stays as it was until one
 * of its rulers accepts the revision, which lands in place as a new
 * revision of the same record, or declines it. A change to the rule a
 * position states is a revision too: a decision changes in place unless its
 * direction is abandoned outright. A record that changes while its
 * revision waits takes the revision as it reads now (carry.ts); one that
 * cannot goes back to its proposer.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { badRequest, forbidden, HttpError } from '../http.ts';
import { notifyHearers } from '../notify/notify.ts';
import { authorityOf } from './authority.ts';
import { placedById, refOf, setRevision, type DecisionFields, type LinkRow, type PendingRevisionRow, type PlacedRow } from './repo.ts';
import { present, recordUrl } from './read.ts';
import { contentText } from './revision-text.ts';
import { ANSWERS } from './carry.ts';
import { checkRevisionMarks } from '../tracking/ruling-work.ts';
import type { Decision, DecisionPatch, Governs, Position } from './types.ts';
import { workspaceById } from '../workspace-by-id.ts';

/** A patch's fields in the text form's words, for the answer and the record's header. */
const WORDS: Readonly<Record<string, string>> = { decidedOn: 'decided' };

/** What a revision may carry: content, never a ruling, a date the hub keeps, or a word about the write itself. */
const NOT_CONTENT = new Set(['status', 'owner', 'supersededBy', 'supersedes', 'updatedOn', 'minor', 'message']);

/** The write a revision keeps: its content fields, and its seam answer, as the writer sent them. */
const keptPatch = (v: DecisionPatch): Record<string, unknown> => Object.fromEntries(Object.entries(v).filter(([k, x]) => x !== undefined && !NOT_CONTENT.has(k)));

/** The boxes and views a set of links names, as a record shows them. */
async function governsOf(db: Db, links: readonly Omit<LinkRow, 'decision_id'>[]): Promise<Governs[]> {
  if (!links.length) return [];
  const docs = new Map(
    (await db.query<{ id: string; slug: string; name: string; ws: string }>('select d.id, d.slug, d.name, w.slug as ws from documents d join workspaces w on w.id = d.workspace_id where d.id = any($1::text[])', [[...new Set(links.map((l) => l.document_id))]])).map((d) => [d.id, d]),
  );
  return links.flatMap((l) => {
    const d = docs.get(l.document_id);
    return d ? [{ workspace: d.ws, document: d.slug, documentName: d.name, ...(l.target_kind === 'box' ? { box: l.target_id } : { view: l.target_id }) }] : [];
  });
}

export interface Proposal {
  /** The write as it was sent. */
  readonly patch: DecisionPatch;
  /** The record's fields with the write applied. */
  readonly fields: DecisionFields;
  /** Its boxes and views with the write applied; undefined when it leaves them. */
  readonly links: Omit<LinkRow, 'decision_id'>[] | undefined;
  /** Why the hub would not take it directly: the gate's refusal. */
  readonly refusal: HttpError;
}

/**
 * Keeps a write the gate refused as the record's pending revision, and tells its rulers it waits.
 * A change to the rule itself waits here too: a decision changes in place short of a 180 (VAN-3087). Refused when it says no reason, when its marks name work that does not rest on the record, or when another writer's revision or a promotion already waits.
 */
export async function proposeRevision(ctx: AppContext, p: Principal, row: PlacedRow, w: Proposal, remember: (tx: Db, message: string, what: string, details: Record<string, unknown>) => Promise<void>): Promise<Decision> {
  const ref = refOf(row);
  if (row.promotion) throw new HttpError(409, `${ref} waits on a move to another scope; its revision waits until that is ruled`);
  const people = await ctx.db.query<{ id: string; label: string }>('select id, coalesce(lower(email), display_name, subject) as label from users where id = any($1::text[])', [[p.userId, ...(row.revision ? [row.revision.by] : [])]]);
  const label = (id: string): string => people.find((u) => u.id === id)?.label ?? 'someone no longer on the hub';
  if (row.revision && row.revision.by !== p.userId) throw new HttpError(409, `${ref} already has a revision waiting, proposed by ${label(row.revision.by)} at ${row.revision.at}: ${row.revision.why}. One revision waits at a time; its rulers rule on it first`);
  const why = w.patch.message?.trim();
  if (!why) throw forbidden(`${w.refusal.message}. You may propose it as a revision of ${ref} that its rulers accept in place: send the same write again with a message that says why (VAN-3087)`);
  await checkRevisionMarks(ctx, p, { id: row.id, ref }, w.patch.touches);
  const [current] = await present(ctx, p, [row]);
  const [next] = await present(ctx, p, [{ ...row, ...w.fields }]);
  const proposed: Decision = { ...next!, governs: w.links ? await governsOf(ctx.db, w.links) : current!.governs };
  const base = contentText(current!);
  const after = contentText(proposed);
  if (base === after) throw badRequest(`${ref} reads the same with this write; nothing to propose`);
  const patch = keptPatch(w.patch);
  const revision: PendingRevisionRow = { patch, why, by: p.userId, via: p.agent?.label ?? null, at: new Date().toISOString(), fields: Object.keys(patch).filter((k) => !ANSWERS.includes(k)).map((k) => WORDS[k] ?? k), base, proposed: after, said: [...row.said] };
  await ctx.db.transaction(async (tx) => {
    await setRevision(tx, row.id, revision);
    await remember(tx, `revision proposed${p.agent ? ` (through ${p.agent.label})` : ''}: ${why}`, 'decision.revision', { fields: revision.fields });
  });
  ctx.log.info('decision.revision.proposed', { id: row.id, ref, fields: revision.fields, replaced: row.revision !== null, agent: p.agent?.label ?? null });
  ctx.metrics.decisionRulings.add(1, { outcome: 'revision-proposed', via: p.agent ? 'agent' : 'person' });
  const fresh = (await placedById(ctx.db, p.orgId, row.id))!;
  await tellRulers(ctx, p, fresh, revision, label(p.userId));
  return (await present(ctx, p, [fresh]))[0]!;
}

/** Each ruler hears that the revision waits on them; a failure to tell is logged and never undoes the revision. */
async function tellRulers(ctx: AppContext, p: Principal, row: PlacedRow, r: PendingRevisionRow, by: string): Promise<void> {
  try {
    const rulers = (await authorityOf(ctx.db, p.orgId, [row])).get(row.id)?.rulers ?? [];
    const ws = (await workspaceById(ctx.db, row.workspace_id))?.slug ?? '';
    const ref = refOf(row);
    await notifyHearers(
      ctx,
      { orgId: p.orgId, workspaceId: row.workspace_id, kind: 'waiting', title: `A revision of ${ref} waits on you`, body: `${by} proposes changing ${r.fields.join(', ')} of ${ref} ${row.title}: ${r.why}. Accept it to apply it in place, or decline it with a note.`, link: `${ctx.config.PUBLIC_URL}${recordUrl(ws, ref)}` },
      rulers.filter((id) => id !== p.userId),
    );
  } catch (err) {
    ctx.log.warn('decision.revision.notify_failed', { id: row.id, error: (err as Error).message });
  }
}

/**
 * Keeps whether a waiting revision clashes with the record as it reads now: after a write to the record, and when an accept finds one.
 * A revision that newly clashes goes back to its proposer, who hears it; one that carries again waits on its rulers as before.
 * Answers whether who it waits on changed.
 */
export async function markClash(ctx: AppContext, p: Principal, row: PlacedRow, clashes: boolean): Promise<boolean> {
  const r = row.revision;
  if (!r || !!r.clash === clashes) return false;
  const { clash: _was, ...carries } = r;
  await setRevision(ctx.db, row.id, clashes ? { ...r, clash: new Date().toISOString() } : carries);
  ctx.log.info('decision.revision.clash', { id: row.id, ref: refOf(row), clashes });
  if (clashes) await tellProposer(ctx, p, row, r);
  return true;
}

/** The proposer hears that their revision came back; a failure to tell is logged and never undoes the mark. */
async function tellProposer(ctx: AppContext, p: Principal, row: PlacedRow, r: PendingRevisionRow): Promise<void> {
  if (r.by === p.userId) return;
  try {
    const ws = (await workspaceById(ctx.db, row.workspace_id))?.slug ?? '';
    const ref = refOf(row);
    await notifyHearers(
      ctx,
      { orgId: p.orgId, workspaceId: row.workspace_id, kind: 'waiting', title: `Your revision of ${ref} needs writing again`, body: `${ref} ${row.title} changed in the same lines as your revision of ${r.fields.join(', ')}: ${r.why}. The hub could not carry it over. Write it again against the record as it reads now, or drop it.`, link: `${ctx.config.PUBLIC_URL}${recordUrl(ws, ref)}` },
      [r.by],
    );
  } catch (err) {
    ctx.log.warn('decision.revision.notify_failed', { id: row.id, error: (err as Error).message });
  }
}
