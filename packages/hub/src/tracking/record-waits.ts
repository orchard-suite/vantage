/**
 * An item waits on a proposed record (VAN-3156): a `waits-on` link kept as
 * `record:<id>`, so a move or a renumbering never breaks it. The wait holds
 * while the record is proposed, as `RECORD_UNRULED` says. When a ruling
 * takes it out of proposed, each item that waits on it hears how, and the
 * session that waited wakes (ORC-1021). Accepted ends it well; any other
 * ruling asks the item's owner what follows.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { badRequest } from '../http.ts';
import { requireDecision, recordUrl } from '../decisions/read.ts';
import { placedById, refOf } from '../decisions/repo.ts';
import { authorityOf, labels, RULED, type Ruled } from '../decisions/authority.ts';
import { codeTaken } from './codes.ts';
import type { LinkRel } from './state.ts';
import { tellWaiting, type WaitAsk } from './waited.ts';
import { wakePass } from './wake.ts';

/** A record as a link target. */
const RECORD_WAIT = /^record:(.+)$/;

/** Whether the words name a record by its citation: a registry's prefix and a number. */
export async function namesRecord(db: Db, orgId: string, t: string): Promise<boolean> {
  const dash = t.lastIndexOf('-');
  return dash > 0 && /^\d+$/.test(t.slice(dash + 1)) && (await codeTaken(db, orgId, t.slice(0, dash).toUpperCase())) === 'registry';
}

/** The kept form of a record an item waits on: only a proposed one is waited on. */
export async function recordWaitTarget(ctx: AppContext, p: Principal, t: string): Promise<string> {
  const { row } = await requireDecision(ctx, p, t, 'viewer');
  if (row.status !== 'proposed') throw badRequest(`${refOf(row)} is ${row.status}: only a proposed record is waited on, and a ruled one has nothing left to wait for (VAN-3156)`);
  return `record:${row.id}`;
}

/** A proposed record an item waits on, with who may rule it. */
export interface WaitedRecord {
  readonly target: string;
  readonly ref: string;
  readonly rulers: string;
}

/** The proposed records among an item's waits, in the order linked. */
export async function recordsWaitedOn(db: Db, orgId: string, links: readonly { readonly rel: LinkRel; readonly target: string }[]): Promise<WaitedRecord[]> {
  const ids = links.filter((l) => l.rel === 'waits-on').map((l) => RECORD_WAIT.exec(l.target)?.[1]).filter((id): id is string => !!id);
  if (!ids.length) return [];
  const rows = await db.query<Ruled & { prefix: string; number: number }>(`select ${RULED}, r.prefix, d.number from decisions d join decision_registries r on r.id = d.registry_id where d.org_id = $1 and d.id = any($2::text[]) and d.status = 'proposed'`, [orgId, ids]);
  const authority = await authorityOf(db, orgId, rows);
  const out: WaitedRecord[] = [];
  for (const r of rows) out.push({ target: `record:${r.id}`, ref: refOf(r), rulers: await labels(db, authority.get(r.id)?.rulers ?? []) });
  return out;
}

/** A waited record in one line, as a next turn says it. */
export const recordText = (w: WaitedRecord): string => `${w.ref}, for ${w.rulers} to rule on it`;

/** What the hub asks when a record an item waits on was ruled any way but accepted. */
export const RECORD_ASK: WaitAsk = {
  header: 'A decision it needed was turned down',
  why: 'This item waited on that decision, and cannot go on until you say what follows.',
  before: 'This item could not start until a proposed decision was accepted. The decision was turned down instead.',
  silent: 'With no answer, this item stays open with nothing to wait on and nobody working on it.',
  choices: [
    { label: 'Change the work', line: 'An agent changes what this item asks for, so it no longer needs that decision.', then: 'Your agents read your answer the next time one starts, and change the item.' },
    { label: 'Drop the work', line: 'This item is closed as not done, with the decision as the reason.', then: 'Your agents read your answer the next time one starts, and close the item.' },
  ],
  follows: 'What follows is yours to say: change the work, or drop it.',
  linkWord: 'The decision',
  noReason: 'No reason was given.',
  said: 'Whoever turned it down said',
  whatWord: 'It waited on',
  agents: 'Read the ruling, and change the work to fit it. Ask the owner only for a decision that is theirs, such as whether to drop the work, with your pick (VAN-3162).',
};

/** The open items that wait on this record. */
async function waiters(db: Db, orgId: string, id: string): Promise<{ id: string }[]> {
  return db.query("select i.id from item_links l join items i on i.id = l.item_id where i.org_id = $1 and l.rel = 'waits-on' and l.target = $2 and i.class not in ('done', 'parked') order by i.key", [orgId, `record:${id}`]);
}

/** A record left proposed: each item that waits on it hears how it was ruled, and the session that waited wakes. Answers how many it told. */
export async function recordRuled(ctx: AppContext, orgId: string, id: string, reason?: string): Promise<number> {
  const items = await waiters(ctx.db, orgId, id);
  if (!items.length) return 0;
  const row = await placedById(ctx.db, orgId, id);
  if (!row || row.status === 'proposed') return 0;
  const ws = (await ctx.db.query<{ slug: string }>('select slug from workspaces where id = $1', [row.workspace_id]))[0]?.slug ?? '';
  const ref = refOf(row);
  const link = `${ctx.config.PUBLIC_URL}${recordUrl(ws, ref)}`;
  for (const w of items) await tellWaiting(ctx, orgId, w.id, { type: 'waited', target: ref, state: row.status, well: row.status === 'accepted', ...(reason && row.status !== 'accepted' ? { reason } : {}), link }, RECORD_ASK, `${ref} (${row.title})`);
  await wakePass(ctx, orgId);
  return items.length;
}
