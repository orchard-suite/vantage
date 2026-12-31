/**
 * A request that is not its team's goes on to the space it belongs in
 * (VAN-3155 point 6): it changes its kind for that space's request kind, as
 * any item changes space (rekind.ts), and what is only a request's is here.
 * A request is never declined for being in the wrong place.
 *
 * Its team needs no part in the space it goes to. Either they or the person
 * who asked may file there, so nothing lands where nobody who holds it could
 * have put it. A line everyone who follows it reads says where it went, and
 * its askers go with it. The new team starts afresh: it is new there, its
 * type's owner or the space's takes it, and nobody of the old team holds it.
 */
import { inOwnSpace } from '../workspace-by-id.ts';
import { workspaceLock, type WorkspaceRow } from '../authz.ts';
import type { Principal } from '../auth/principal.ts';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { requireFiles } from '../filers.ts';
import { forbidden, HttpError } from '../http.ts';
import { levelOf } from '../scopes/level.ts';
import { spaces } from '../shared/facts.ts';
import { requireAuthor, type Found } from './access.ts';
import { namesWork } from './gate.ts';
import { jobKindOf, startState, type KindDef, type KindRow } from './kinds.ts';
import { defaultsFor } from './owner.ts';
import { madeDesk, ownDesk } from './projects.ts';
import { typeOwner } from './request-filing.ts';
import { isOpen, natureOf } from './request-types.ts';
import { isRequest } from './risk.ts';
import type { EventData, ItemState, LabelValue } from './state.ts';
import { askerWhoOwns } from './took-on.ts';

/** Whether a change of kind sends an open request on: from one space's door to another's. */
export const sendsOn = (item: Pick<ItemState, 'class'>, from: KindRow, to: KindRow): boolean =>
  isRequest(from.definition) && isRequest(to.definition) && from.workspace_id !== to.workspace_id && item.class !== 'done' && item.class !== 'parked';

/** Whose right to file stands beside the sender's: whoever asked. A token given to one space files nothing in another, whoever asked. */
export const askerBeside = (p: Principal, askerId: string | null | undefined): string | undefined => (p.token?.kind === 'automation' || !askerId || askerId.startsWith('app:') ? undefined : askerId);

/** Throws 403 unless this person, or the asker beside them, may file in a space a request is sent on to. */
export async function mayFile(ctx: AppContext, p: Principal, spaceId: string, asker: string | undefined): Promise<void> {
  // Into a person's own space only what their manager asked goes, whoever sends it (VAN-3155 point 19).
  if (await inOwnSpace(ctx.db, spaceId)) return requireFiles(ctx.db, p, spaceId, { asker: asker ?? '' });
  await requireFiles(ctx.db, p, spaceId).catch(async (err: unknown) => {
    if (!asker || !(err instanceof HttpError) || err.status !== 403) throw err;
    await requireFiles(ctx.db, p, spaceId, { asker }).catch(() => {
      throw err;
    });
  });
}

/** Throws 403 unless whoever sends it on, or whoever asked, may file where it goes. */
export async function maySendTo(ctx: AppContext, p: Principal, to: WorkspaceRow, item: Pick<ItemState, 'key' | 'askerId'>): Promise<void> {
  if (workspaceLock({ ...to, mirror_live: (await spaces(ctx.db, p.orgId)).mirrored.has(to.id) })) throw forbidden(`${to.name} takes no new request now; pick another space for ${item.key}`);
  await mayFile(ctx, p, to.id, askerBeside(p, item.askerId));
}

/** The request kind of the space a request is sent on to, by the space's slug; a person's own list is made with the first request that reaches it. */
export async function sentTo(ctx: AppContext, p: Principal, f: Found, slug: string): Promise<KindRow | undefined> {
  const kept = await jobKindOf(ctx.db, p.orgId, { slug }, 'request');
  if (kept) return kept;
  const desk = await ownDesk(ctx.db, p.orgId, slug);
  if (!desk) return undefined;
  requireAuthor(f);
  return madeDesk(ctx, p, desk, { asker: f.item.askerId ?? '' });
}

/** Work it became or joined stands behind it: it keeps its state, since its team took it on. */
const takenOn = (def: KindDef, state: string): boolean => def.moves.some((m) => m.to === state && namesWork(m));

/** Where it stands in the space it goes to: new there, unless work already stands behind it. */
export const arrivesNew = (def: KindDef, s: Pick<ItemState, 'state'>): boolean => !takenOn(def, s.state);

/** The type it has there: the one of the same name, else the first of the same nature. */
export function typeThere(from: KindDef, to: KindDef, type: LabelValue | undefined): string | undefined {
  const types = to.types ?? [];
  return (types.find((t) => t.name === type) ?? types.find((t) => t.nature === natureOf(from, type)))?.name;
}

/** Whether readers may be told a space's name: never a restricted one's, nor an area's. */
const said = (w: Pick<WorkspaceRow, 'name' | 'level' | 'kind'>): string | undefined => (levelOf(w.level) === 'restricted' || w.kind === 'area' ? undefined : w.name);

/** The line everyone who follows it reads. */
export function sentLine(from: WorkspaceRow, to: WorkspaceRow, key: string, why: string | undefined): string {
  const here = said(from);
  const there = said(to) ?? 'another team';
  const reason = why?.trim();
  return `${here ? `${here} sent this on to ${there}` : `Sent on to ${there}`}, where it is ${key}.${reason ? ` ${/[.!?]$/.test(reason) ? reason : `${reason}.`}` : ` It belongs there, and ${there} answers it from now on.`}`;
}

/** What a request sent on starts afresh with, once it stands in its new kind: its type there, who answers for it, who still reads it, and nobody from the team it left. */
export async function freshThere(tx: Db, orgId: string, s: ItemState, from: KindRow, to: KindRow): Promise<EventData[]> {
  const type = typeThere(from.definition, to.definition, s.labels['type']);
  const labels = { ...s.labels, ...(type ? { type } : {}) };
  const { owner } = await defaultsFor(tx, orgId, to.workspace_id, null, await askerWhoOwns(tx, to.definition, to.workspace_id, s.askerId));
  const named = (await typeOwner(tx, orgId, to.definition, labels)) ?? owner;
  return [
    ...(type && type !== s.labels['type'] ? [{ type: 'changed' as const, labels: { type } }] : []),
    ...(JSON.stringify(named) !== JSON.stringify(s.owner) ? [{ type: 'assigned' as const, owner: named }] : []),
    ...(s.delegate ? [{ type: 'delegated' as const, to: null }] : []),
    // One its readers could not read stays so: only its asker opens it.
    ...(s.open && !isOpen(from.definition, s) && isOpen(to.definition, { open: true, labels }) ? [{ type: 'opened' as const, open: false }] : []),
    ...[...new Set([...s.holders, ...(s.claim ? [s.claim.userId] : [])])].map((userId): EventData => ({ type: 'released', userId })),
  ];
}

/** The state a new request starts in. */
export const firstState = (def: KindDef): { id: string; class: ItemState['class'] } => {
  const s = startState(def);
  return { id: s.id, class: s.class };
};
