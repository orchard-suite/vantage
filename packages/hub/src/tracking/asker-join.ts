/**
 * How more people come to ask for one request (VAN-3155 points 3, 6, and
 * 7): one joins an open request in place of filing their own, an asker or
 * the space's team adds a person, and a request that goes, merged or
 * marked a duplicate, takes its askers to the one that stays. A private
 * request is joined by nobody: its first asker adds people.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { LifecycleMove } from '@vantage/model';
import type { Db } from '../db/db.ts';
import { personByAddress } from '../auth/people.ts';
import { requireFiles } from '../filers.ts';
import { inOwnSpace } from '../workspace-by-id.ts';
import { HttpError, badRequest, forbidden } from '../http.ts';
import { findReadable, notesAsAsker, ownsAsk, requireNotManaged, requireNotStake, type Found } from './access.ts';
import { personWhoMayAsk } from './asker-person.ts';
import { askedText, askersOf, isAsker } from './asker-shape.ts';
import { membersOf, namedBy } from './gate.ts';
import { kindById, rootOf, stateOf, type KindDef } from './kinds.ts';
import { isOpen } from './request-types.ts';
import type { EventData, ItemState } from './state.ts';
import { stateById } from './store.ts';
import { commit, repeat, type Pending, type WriteAnswer } from './write.ts';

const closed = (s: Pick<ItemState, 'class'>): boolean => s.class === 'done' || s.class === 'parked';

/** Why the caller may not join a request as it stands, or add a person to it; nothing when they may. */
function whyNot(f: Found, s: ItemState, self: boolean): HttpError | undefined {
  const def = f.kind.definition;
  if (closed(s)) return new HttpError(409, `${s.key} is ${(stateOf(def, s.state)?.text ?? s.state).toLowerCase()}, so nobody joins it; file your own, and say it repeats ${s.key} if it does`);
  const open = isOpen(def, s);
  if (self) {
    return open ? undefined : forbidden(`${s.key} is private, so nobody joins it by themselves; the person who asked first adds people to it`);
  }
  if (!open && !ownsAsk({ ...f, item: s })) return forbidden(`${s.key} is private, so only the person who asked first adds people to it`);
  if (!notesAsAsker({ ...f, item: s }) && f.caller.role !== 'author') return forbidden(`only someone who asked for ${s.key}, or its team, adds a person to it; join it first`);
  return undefined;
}

function refuse(f: Found, s: ItemState, self: boolean): void {
  const why = whyNot(f, s, self);
  if (why) throw why;
}

/** What a request's page offers its reader beside who asked: to ask for it too, and to add a person. */
export async function askerActs(ctx: AppContext, p: Principal, f: Found): Promise<{ readonly join: boolean; readonly add: boolean }> {
  if (f.locked || f.managed || f.bundled) return { join: false, add: false };
  const join = !isAsker(f.item, p.userId) && !whyNot(f, f.item, true) && (await requireFiles(ctx.db, p, f.item.workspaceId).then(() => true, () => false));
  // A request to a person is between them and their manager, so there is nobody to add.
  return { join, add: !whyNot(f, f.item, false) && !(await inOwnSpace(ctx.db, f.item.workspaceId)) };
}

/** Joins the caller to a request, or adds the person named; one who asks for it already changes nothing. */
export async function join(ctx: AppContext, p: Principal, ref: string, who: true | string, key: string | undefined): Promise<WriteAnswer> {
  const again = await repeat(ctx, p, key);
  if (again) return again;
  const f = await findReadable(ctx, p, ref);
  requireNotManaged(f);
  if (f.locked) throw forbidden(f.locked);
  const self = who === true || who === 'me' || (await personByAddress(ctx.db, p.orgId, who)) === p.userId;
  if (!self) requireNotStake(f);
  const def = f.kind.definition;
  if (rootOf(def) !== 'request') throw badRequest(`people join a request, and ${f.item.key} is a ${f.kind.name}; work says who asked for it through the requests it came from`);
  if (p.module || p.rule || f.caller.job || f.caller.automation) throw forbidden('a person joins a request, themselves or through their agent; an app, a job, and an automation token ask for nothing');
  refuse(f, f.item, self);
  if (self) await requireFiles(ctx.db, p, f.item.workspaceId);
  const person = self ? p.userId : await personWhoMayAsk(ctx, p, f.item.workspaceId, who, f.caller.role === 'author');
  const members = await membersOf(ctx.db, p.orgId, def);
  return commit({ ctx, p, key, ...(f.publicly ? { plain: true as const } : {}) }, f.item.id, async (_tx, before) => {
    const s = before!;
    const named = (x: ItemState): ReturnType<typeof namedBy> => namedBy(def, x, members);
    if (isAsker(s, person)) return { events: [], line: `unchanged: ${self ? 'you already ask' : `${who} already asks`} for ${s.key}`, key: s.key, named };
    refuse(f, s, self);
    return {
      events: [{ id: s.id, data: { type: 'joined', userId: person, ...(self ? {} : { how: 'added' as const }) } }],
      line: `${self ? `you joined ${s.key} and follow it` : `added ${who} to ${s.key}; they follow it and hear each step`}; ${askedText(askersOf(s).length + 1)}`,
      key: s.key,
      named,
    };
  });
}

/** What the request that stays takes from the one that goes: each person who asked for the one, once, and a public line that tells everyone who follows it. Nothing when nobody new comes. */
export function askersMoved(def: KindDef, goes: ItemState, stays: ItemState): EventData[] {
  const come = askersOf(goes).filter((a) => !a.startsWith('app:') && !isAsker(stays, a));
  // Nobody new came, so nothing here changed for the people who follow it.
  if (!come.length) return [];
  // What a private request asked for is not everyone's to read.
  const named = isOpen(def, goes) ? `${goes.key} (${goes.title})` : 'A private request';
  const asked = askersOf(stays).length + come.length;
  return [
    ...come.map((userId): EventData => ({ type: 'joined', userId, how: 'merged', from: goes.id, ...(goes.watchers.includes(userId) ? {} : { quiet: true as const }) })),
    { type: 'noted', text: `${named} asked for the same thing and was joined to this one. ${askedText(asked)} now, and each hears what happens here.`, audience: 'public' },
  ];
}

/** What a move that marks a request a duplicate does to the request it repeats: its askers join that one, where its own askers may read it. Any other move does nothing here. */
export async function askersFollow(tx: Db, orgId: string, def: KindDef, s: ItemState, move: Pick<LifecycleMove, 'needs'>): Promise<Pending[]> {
  if (rootOf(def) !== 'request' || !(move.needs ?? []).includes('link:duplicates')) return [];
  const first = s.links.find((l) => l.rel === 'duplicates');
  const stays = first ? await stateById(tx, first.target, true) : undefined;
  const kind = stays && stays.id !== s.id && !stays.discarded ? await kindById(tx, stays.kindId) : undefined;
  if (!stays || !kind || rootOf(kind.definition) !== 'request') return [];
  const members = await membersOf(tx, orgId, kind.definition);
  return askersMoved(def, s, stays).map((data) => ({ id: stays.id, data, fixed: true as const, named: (x: ItemState) => namedBy(kind.definition, x, members) }));
}
