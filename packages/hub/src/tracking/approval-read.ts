/**
 * Who a request still waits on for approval (VAN-3155 point 8). A type may
 * name approvers: people, a team, or a person the asker names on the form.
 * The accept needs every one of their yeses, worked out here from the type
 * and the request's own answers, as the need to be weighed is worked out
 * from its lane. Nothing is stored beside the answers.
 *
 * A yes is given to words: it stands while the request says what its
 * approver read, and one changed since is asked again. The asker never
 * approves their own, so an approver who is the asker is left out, and a
 * request with no other approver waits until its team names one.
 */
import { createHash } from 'node:crypto';
import { APPROVER_LABEL } from '@vantage/model';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { publicBody } from './audience.ts';
import { classOf, kindById, rootOf, type KindDef } from './kinds.ts';
import { labelTitle } from './label-guide.ts';
import { namedOwner, ownerKey, ownerLabels } from './owner.ts';
import { approverLabels, byAction, typeNamed, type RequestType } from './request-types.ts';
import { fulfilledBy } from './run-work.ts';
import type { ItemState, Owner } from './state.ts';

/** One approver whose yes a request waits for. */
export interface AwaitedApprover {
  /** The approver as the type names them: `user:<id>`, `team:<id>`, or the words that name nobody. */
  readonly who: string;
  /** The name a reader knows them by. */
  readonly name: string;
  /** Whom the hub asks for it; nobody when `blocked` says why. */
  readonly to: readonly Owner[];
  /** Why nobody can give this yes: the approver is the asker, the hub knows no such person or team, or the label that names them is blank. */
  readonly blocked?: 'asker' | 'unknown' | 'blank';
}

/** Where a request stands with its approvers. */
export interface Approval {
  /** What a yes is given to: a digest of the words an approver reads. */
  readonly of: string;
  /** The request's own words, as its public view shows them. */
  readonly words: string;
  readonly waits: readonly AwaitedApprover[];
  /** Who approved it as it reads now, by name. */
  readonly approved: readonly string[];
  /** Its type names the asker among its approvers, and their own yes does not count. */
  readonly askerLeftOut: boolean;
}

/** Whether the accept still lies ahead of a request in this state. */
export const acceptAhead = (def: KindDef, state: string): boolean => rootOf(def) === 'request' && (classOf(def, state) === 'not-started' || def.moves.some((m) => m.from === state && (m.needs ?? []).some((n) => n.split('|').includes('work'))));

/** Whether the action that fulfils an accepted request ended without doing it (VAN-3163): starting it again acts on the words as they read then, so it needs their yes as the accept did. */
const stalled = async (db: Db, def: KindDef, item: ItemState): Promise<boolean> => rootOf(def) === 'request' && classOf(def, item.state) === 'in-progress' && byAction(def, item.labels) && (await fulfilledBy(db, item))?.class === 'parked';

/** The public words of a request, and a digest of what an approver reads and says yes to: the title, the public words, the type, and what its form asked. Who approves it is no part of that. */
async function wordsOf(db: Db, type: RequestType, item: Pick<ItemState, 'title' | 'labels' | 'bodyId'>): Promise<Pick<Approval, 'of' | 'words'>> {
  const text = item.bodyId ? ((await maybe<{ text: string }>(db, 'select text from item_bodies where id = $1', [item.bodyId]))?.text ?? '') : '';
  const words = publicBody(text).trim();
  const who = approverLabels(type);
  const labels = type.asks.filter((n) => !who.includes(n) && item.labels[n] !== undefined).sort().map((n) => [n, item.labels[n]]);
  return { words, of: createHash('sha256').update(JSON.stringify([item.title, type.name, labels, words])).digest('hex').slice(0, 24) };
}

/** Who a list of a type's approvers is on one request, by the names the type or its asker gave them. */
async function approversOf(db: Db, def: KindDef, item: ItemState, list: readonly string[]): Promise<{ readonly name: string; readonly owner?: Owner; readonly blank?: boolean }[]> {
  const out: { name: string; owner?: Owner; blank?: boolean }[] = [];
  for (const a of list) {
    const label = a.startsWith(APPROVER_LABEL) ? a.slice(APPROVER_LABEL.length) : undefined;
    const said = label ? String(item.labels[label] ?? '').trim() : a;
    const owner = said && !(label && said.startsWith('team:')) ? await namedOwner(db, item.orgId, said) : undefined;
    if (owner && out.some((o) => o.owner && ownerKey(o.owner) === ownerKey(owner))) continue;
    out.push(said ? { name: said, ...(owner ? { owner } : {}) } : { name: labelTitle(def.labels.find((l) => l.name === label) ?? { name: label! }), blank: true });
  }
  return out;
}

/** Where a request stands with its approvers; undefined when its type names none, or its accept is behind it and nothing is left to start. */
export async function approvalOf(db: Db, def: KindDef, item: ItemState): Promise<Approval | undefined> {
  const type = typeNamed(def, item.labels['type']);
  if (!type?.approvers?.length || !(acceptAhead(def, item.state) || (await stalled(db, def, item)))) return undefined;
  const { of, words } = await wordsOf(db, type, item);
  return { of, words, ...(await saidYes(db, def, item, type.approvers, of)) };
}

/** Who of a list of approvers said yes to what the digest `of` stands for, and whom it still waits on. The one rule for a request and for a reply (reply-approvals.ts). */
export async function saidYes(db: Db, def: KindDef, item: ItemState, list: readonly string[], of: string): Promise<Pick<Approval, 'waits' | 'approved' | 'askerLeftOut'>> {
  const named = await approversOf(db, def, item, list);
  const teamIds = named.flatMap((a) => (a.owner?.kind === 'team' ? [a.owner.id] : []));
  const members = teamIds.length ? await db.query<{ team_id: string; user_id: string }>('select m.team_id, m.user_id from team_members m join users u on u.id = m.user_id where m.team_id = any($1::text[]) and u.disabled_at is null order by m.user_id', [teamIds]) : [];
  const inTeam = (team: string): string[] => members.filter((m) => m.team_id === team).map((m) => m.user_id);
  const yeses = await db.query<{ who: string; actor_id: string | null }>("select data -> 'approved' ->> 'who' as who, actor_id from item_events where item_id = $1 and type = 'answered' and data -> 'approved' ->> 'of' = $2", [item.id, of]);
  const names = await ownerLabels(db, named.map((a) => a.owner ?? null));
  const waits: AwaitedApprover[] = [];
  const own: AwaitedApprover[] = [];
  const approved: string[] = [];
  for (const a of named) {
    if (!a.owner) {
      waits.push({ who: a.name, name: a.name, to: [], blocked: a.blank ? 'blank' : 'unknown' });
      continue;
    }
    const { owner } = a;
    const who = ownerKey(owner);
    const name = names.get(who) ?? a.name;
    // A team its asker is in is asked through its other members, so nobody is asked who may not answer.
    const team = owner.kind === 'team' ? inTeam(owner.id) : [];
    const to: Owner[] = owner.kind === 'user' ? (owner.id === item.askerId ? [] : [owner]) : item.askerId && team.includes(item.askerId) ? team.filter((id) => id !== item.askerId).map((id) => ({ kind: 'user' as const, id })) : [owner];
    if (!to.length) own.push({ who, name, to, blocked: 'asker' });
    // One yes serves every approver its giver is: themselves, and a team of theirs.
    else if (yeses.some((y) => y.actor_id !== item.askerId && (y.who === who || (y.actor_id !== null && (owner.kind === 'user' ? y.actor_id === owner.id : team.includes(y.actor_id)))))) approved.push(name);
    else waits.push({ who, name, to });
  }
  // The asker is no approver of theirs; where nobody else is one, the request waits until its team names somebody.
  return { waits: waits.length || approved.length ? waits : own, approved, askerLeftOut: own.length > 0 };
}

/** The same, for an item of any kind. */
export async function approvalOn(db: Db, item: ItemState): Promise<Approval | undefined> {
  const def = (await kindById(db, item.kindId))?.definition;
  return def && rootOf(def) === 'request' ? approvalOf(db, def, item) : undefined;
}

export const listed = (names: readonly string[]): string => (names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);

/** Whom the hub has asked and not heard from, in a sentence's words. */
export const approversLeft = (a: Pick<Approval, 'waits'>): string => listed(a.waits.filter((w) => !w.blocked).map((w) => w.name));

/** What a request waits for before it may be accepted, in whole sentences; undefined once every approver said yes. */
export function approvalSays(a: Approval | undefined): string | undefined {
  if (!a?.waits.length) return undefined;
  const left = approversLeft(a);
  const unknown = a.waits.filter((w) => w.blocked === 'unknown').map((w) => w.name);
  const blank = a.waits.filter((w) => w.blocked === 'blank').map((w) => w.name);
  const alone = a.waits.some((w) => w.blocked === 'asker');
  return [
    ...(left ? [`It waits for ${left} to approve it.`] : []),
    ...(unknown.length ? [`Its type names ${listed(unknown)} as an approver, whom this hub does not know, so the team has to name someone else.`] : []),
    ...(blank.length ? [`${listed(blank)} ${blank.length === 1 ? 'is' : 'are'} blank, and it needs the approval of whoever is named there.`] : []),
    ...(alone ? ['Its only approver is the person who asked for it, and nobody approves their own request, so the team has to name someone else.'] : a.askerLeftOut ? ['The person who asked for it is an approver too, and their own yes does not count.'] : []),
  ].join(' ');
}
