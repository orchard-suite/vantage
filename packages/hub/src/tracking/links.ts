/**
 * What an item links to, in the words people use and in the form the hub
 * keeps. Another item is kept by its id, a box or a view by its document's
 * id and its own, and a record by its ULID (as `record:<id>` where it is
 * waited on or became), so a rename or a move never breaks a link. A target is checked when the link is made, never when it
 * is taken away: a box deleted since still leaves a link its item can drop.
 */
import { boxNames } from '@vantage/model';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { maybe, type Db } from '../db/db.ts';
import { HttpError, badRequest } from '../http.ts';
import { requireDecision } from '../decisions/read.ts';
import { loadStored } from '../documents/model.ts';
import { documentAt } from '../text/things.ts';
import { workspaceAt } from '../text/workspace-at.ts';
import { ITEM_KEY, OWNER_KEY, findItem, findReadable, type Found } from './access.ts';
import type { Discarded, LinkRel } from './state.ts';
import { stateRead } from './state-read.ts';
import { discardedMark } from './discarded.ts';
import { isMilestone } from './milestone.ts';
import { isGoal, yearOf } from './goal.ts';
import { goalSettings } from './goal-settings.ts';
import { rootOf, takesPart, type KindRow } from './kinds.ts';
import { codeTaken } from './codes.ts';
import { isRisk } from './risk.ts';
import { carrierText, commitText, isCarrierTarget, isCommitTarget, isReleaseTarget, isVerifiedTarget, releaseText, verifiedText } from './commit-target.ts';
import { isTicketTarget, ticketTarget } from './tickets.ts';
import { isMessageTarget, messageTarget, messageText } from './messages.ts';
import { isRunTarget, runTarget } from '../catalog/runs.ts';
import { parseShipTarget } from './ship-target.ts';
import { shipWaitTarget } from './ship-waits.ts';
import { namesRecord, recordWaitTarget } from './record-waits.ts';
import { isInsight, RECORD_TARGET } from '../insights/insight.ts';

/** The relations that name another item: where it came from, what it is part of or waits on, the milestone it works toward, an item it relates to or duplicates, for a risk, what it threatens, and for a goal, the goal of an earlier year it carries on. */
export const ITEM_RELS: readonly LinkRel[] = ['came-from', 'part-of', 'waits-on', 'toward', 'relates', 'duplicates', 'threatens', 'follows'];

/** An incident on the estate's event desk, as a realized risk names what it became. */
const INCIDENT = /^incident:[\w.-]{1,100}$/;

/** The request a person says theirs repeats (VAN-3155 point 12): one they may read, whole or in public. */
export async function repeatedBy(ctx: AppContext, p: Principal, f: Found, target: string): Promise<string> {
  const other = await findReadable(ctx, p, target.trim());
  if (other.item.id === f.item.id) throw badRequest(`${f.item.key} cannot repeat itself`);
  if (rootOf(other.kind.definition) !== 'request') throw badRequest(`${other.item.key} is a ${other.kind.name}, not a request; a request repeats another request`);
  return other.item.id;
}

/** The form a link target is kept in, from the words a caller gave. */
export async function linkTarget(ctx: AppContext, p: Principal, f: Found, rel: LinkRel, target: string): Promise<string> {
  const t = target.trim();
  // A wait on a release or a pipeline names the commit, before either exists; as proof, only the connector links one.
  const ship = parseShipTarget(t);
  if (ship && rel !== 'proof') return shipWaitTarget(ctx, p.orgId, rel, ship);
  if (t.startsWith('pipeline:')) throw badRequest(rel === 'proof' ? 'a pipeline is named as pipeline:<host/owner/name>@<sha>, the commit it ran for, with no run id or time' : `a pipeline is named as pipeline:<host/owner/name>@<sha>, the commit it runs for (guide#waiting-on-a-release-or-a-pipeline)`);
  if (rel === 'threatens' && !isRisk(f.kind.definition)) throw badRequest(`threatens links a risk to what it threatens; ${f.item.key} is not a risk (a kind built on base: risk)`);
  if (rel === 'follows' && !isGoal(f.kind.definition)) throw badRequest(`follows links a goal to the goal of an earlier year it carries on (VAN-3161); ${f.item.key} is not a goal (a kind built on base: goal)`);
  if (rel === 'became' && !isRisk(f.kind.definition) && !isInsight(f.kind.definition)) throw badRequest(`became links a risk or an insight to what it became; ${f.item.key} is neither (a kind built on base: risk or base: insight)`);
  if (rel === 'became') {
    if (INCIDENT.test(t) && isRisk(f.kind.definition)) return t;
    // An insight may become a decision (VAN-3032), kept by the record's id.
    if (isInsight(f.kind.definition) && (await codeTaken(ctx.db, p.orgId, t.slice(0, Math.max(0, t.lastIndexOf('-'))))) === 'registry') {
      const { row } = await requireDecision(ctx, p, t, 'viewer');
      return `record:${row.id}`;
    }
    const other = await findItem(ctx, p, t);
    if (other.item.id === f.item.id) throw badRequest(`${f.item.key} cannot become itself`);
    return other.item.id;
  }
  if (rel === 'about') return aboutTarget(ctx, f, t);
  // The work that adds a feature the catalog still calls planned names it, so work that names the feature waits on it (VAN-3211).
  if (FEATURE.test(t)) {
    if (rel !== 'adds') throw badRequest(`only adds names a feature (adds: feature:<key>): the item that builds a feature that is still planned. Work that changes a feature names it in its feature label`);
    return t;
  }
  // A message in the person's own mail or Teams is read as them before it is proof (VAN-3207).
  if (isMessageTarget(t)) return messageTarget(ctx, p, f, rel, t);
  if (isTicketTarget(t)) return ticketTarget(ctx, p, f.item.workspaceId, rel, t);
  if (isRunTarget(t)) return runTarget(ctx, p, rel, t);
  // A wait on a ruling names the proposed record itself (VAN-3156).
  if (rel === 'waits-on' && (await namesRecord(ctx.db, p.orgId, t))) return recordWaitTarget(ctx, p, t);
  if (ITEM_RELS.includes(rel)) {
    const other = await findItem(ctx, p, t);
    if (other.item.id === f.item.id) throw badRequest(`${f.item.key} cannot link to itself`);
    if (rel === 'toward' && !isMilestone(other.kind.definition) && !isGoal(other.kind.definition)) throw badRequest(`${other.item.key} is neither a milestone nor a goal; toward names an item of a kind built on base: milestone or base: goal`);
    if (rel === 'follows') refuseNotCarried(f.item, other);
    if (rel === 'part-of') await refuseLoop(ctx, f.item, other);
    if (rel === 'waits-on') await refuseWaitLoop(ctx, f.item, other);
    if (rel === 'part-of') refuseNotPart(f.kind, other.kind, other.item.key);
    return other.item.id;
  }
  if (rel === 'decision') {
    const { row } = await requireDecision(ctx, p, t, 'viewer');
    return row.id;
  }
  if (isReleaseTarget(t)) throw badRequest('a release is never named by hand: the git connector links it when it carries a commit of the item (VAN-3057); name the commit instead, or wait on the release that will carry it: waits-on release:<host/owner/name>@<sha> (guide#waiting-on-a-release-or-a-pipeline)');
  if (isVerifiedTarget(t)) throw badRequest('a verified pipeline is never named by hand: name the commit as pipeline:<host/owner/name>@<sha>, and the git connector links its pipeline once it passed release-damnit verify (VAN-3070)');
  if (isCarrierTarget(t)) throw badRequest('a branch or a deployment is never named by hand: the git connector links it when it carries a commit of the item (VAN-3059); name the commit instead');
  if (isCommitTarget(t)) throw badRequest(rel === 'proof' ? 'a commit is named as commit:<host/owner/name>@<sha>, with no time: the git connector that reads the repository checks it and gives the time it landed' : `a commit is only ever proof; a ${rel} link names something else`);
  if (rel === 'proof' && (ITEM_KEY.test(t) || OWNER_KEY.test(t))) {
    const other = await findItem(ctx, p, t);
    if (other.item.id === f.item.id) throw badRequest(`${f.item.key} cannot be its own proof`);
    return other.item.id;
  }
  const m = /^([^/#]+)\/([^/#]+)#(.+)$/.exec(t);
  if (!m) throw badRequest(rel === 'proof' ? 'proof names an item (VAN-12) or a box whose real thing a connector should see (workspace/document#box-id)' : `a ${rel} link names workspace/document#${rel === 'view' ? 'view-id' : 'box-id'}`);
  const at = await documentAt(ctx, p, { workspace: m[1]!, document: m[2]! }, 'viewer');
  if (!at?.head) throw badRequest(`no saved document ${m[1]}/${m[2]}`);
  const model = loadStored(at.head.yaml, at.head.imports).model;
  const id = m[3]!;
  if (rel !== 'view' && !(model && boxNames(model).has(id))) throw badRequest(`${m[1]}/${m[2]} has no box ${id}; vantage_outline ${m[1]}/${m[2]} lists its boxes`);
  if (rel === 'view' && !model?.views.some((v) => v.id === id)) throw badRequest(`${m[1]}/${m[2]} has no view ${id}; vantage_outline ${m[1]}/${m[2]} lists its views`);
  return `${at.doc.id}#${id}`;
}

/** A feature of the catalog as the target of `adds`: `feature:<key>`. */
const FEATURE = /^feature:\S{1,300}$/;
export const featureTarget = (key: string): string => `feature:${key}`;

/** `<connector>:<entity>`, as a bound box names a thing a connector reads. */
const ABOUT = /^([a-z0-9][a-z0-9-]*):(.+)$/;

/**
 * An `about` link names a thing in the estate's catalog (VAN-3160), as a
 * bound box names it: a catalog connector of the item's own space, then its
 * entity, `catalog:sw_service:github/acme/shop`. Kept as written.
 */
async function aboutTarget(ctx: AppContext, f: Found, t: string): Promise<string> {
  const m = ABOUT.exec(t);
  if (!m) throw badRequest(`about names a thing in the catalog as a bound box names it, <connector>:<entity>, such as catalog:sw_service:github/acme/shop; got ${t}`);
  const source = await maybe<{ connector: string }>(ctx.db, 'select connector from sources where workspace_id = $1 and slug = $2', [f.item.workspaceId, m[1]]);
  if (!source) throw badRequest(`this space has no connector ${m[1]}; about names a thing through a catalog connector of the item's own space`);
  if (source.connector !== 'orrery') throw badRequest(`${m[1]} reads ${source.connector}, not the catalog; about names a thing through a catalog connector`);
  return t;
}

/** Refuses a goal that carries on something that is no goal, a goal of its own year or a later one, or the goal that carries it on. */
function refuseNotCarried(item: Found['item'], other: Found): void {
  if (!isGoal(other.kind.definition)) throw badRequest(`${other.item.key} is not a goal; follows names the goal of an earlier year that ${item.key} carries on`);
  const [mine, theirs] = [yearOf(item.labels), yearOf(other.item.labels)];
  if (mine !== undefined && theirs !== undefined && theirs >= mine) throw badRequest(`${other.item.key} is a goal of ${theirs} and ${item.key} of ${mine}; a goal carries on one of an earlier year`);
  if (other.item.links.some((l) => l.rel === 'follows' && l.target === item.id)) throw badRequest(`${other.item.key} carries on ${item.key} already; two goals cannot each carry the other on`);
}

/** The kept target of the link an item holds of this relation, named in the words a caller uses; undefined when it holds none. It never asks whether the thing still exists. */
export async function heldLink(ctx: AppContext, p: Principal, f: Found, rel: LinkRel, target: string): Promise<string | undefined> {
  const t = target.trim();
  const held = f.item.links.filter((l) => l.rel === rel);
  for (const l of held) if (l.target === t || (await linkText(ctx, rel, l.target)) === t) return l.target;
  // A name in another form (an item by its owner key, a record by its slug) resolves as a new link would; one that no longer resolves names no link held.
  const kept = await linkTarget(ctx, p, f, rel, t).catch((err: unknown) => (err instanceof HttpError ? undefined : Promise.reject(err)));
  return held.find((l) => l.target === kept)?.target;
}

/** A task is a step a person does, and sits under any item as one (VAN-3139); it is never proof of that item. */
export const isStep = (child: Pick<KindRow, 'definition'>): boolean => rootOf(child.definition) === 'task';

/** A step's kind is not one the parent's kind lists as its parts: it sits under the item as a step, not as a piece of its proof (VAN-3139). */
export const stepUnder = (child: Pick<KindRow, 'id' | 'definition'>, parent: Pick<KindRow, 'definition'>): boolean => isStep(child) && !takesPart(parent, child);

/** Refuses an item of one kind under an item of another, unless the parent's kind lists it, it is a goal under a goal, or it is a step (VAN-3139). */
export function refuseNotPart(child: Pick<KindRow, 'id' | 'address' | 'definition'>, parent: Pick<KindRow, 'address' | 'definition'>, parentRef: string): void {
  if (goalUnderGoal(child, parent) || isStep(child) || takesPart(parent, child)) return;
  throw badRequest(`a ${child.address} item cannot be part of ${parentRef}: kind ${parent.address} lists ${parent.definition.parts.join(', ') || 'no kinds'} as its parts`);
}

/** A goal is part of a goal of any kind, in any workspace its writer may read (VAN-3085). */
export const goalUnderGoal = (child: Pick<KindRow, 'definition'>, parent: Pick<KindRow, 'definition'>): boolean => isGoal(child.definition) && isGoal(parent.definition);

/** Refuses a person's own goal, one in a personal workspace, linking part-of a goal whose kind takes no contributors (VAN-3108). */
export async function refuseContributor(db: Db, childWorkspaceId: string, parent: Pick<KindRow, 'address' | 'definition'>, parentRef: string): Promise<void> {
  if (goalSettings(parent.definition).contributors) return;
  const personal = (await db.query<{ kind: string }>('select kind from workspaces where id = $1', [childWorkspaceId]))[0]?.kind !== 'team';
  if (personal) throw badRequest(`${parentRef}'s kind ${parent.address} takes no contributors: a person's own goal may not link part-of it (its goals: block, guide#goals)`);
}

/** An item never sits under itself: its new parent is not one of its own parts, at any depth. */
export async function refuseLoop(ctx: AppContext, child: { readonly id: string; readonly key: string }, parent: Found): Promise<void> {
  const below = await ctx.db.query<{ id: string }>('with recursive t(id) as (select $1::text union select c.id from items c join t on c.parent_id = t.id) select id from t', [child.id]);
  if (below.some((r) => r.id === parent.item.id)) throw badRequest(`${parent.item.key} sits under ${child.key}; an item cannot be part of an item below it`);
}

/** Whether `onId` waits on `itemId` already, straight or through others, so a wait the other way would close a loop. */
export async function waitsLoop(db: Db, itemId: string, onId: string): Promise<boolean> {
  const ahead = await db.query<{ id: string }>("with recursive t(id) as (select $1::text union select l.target from item_links l join t on l.item_id = t.id where l.rel = 'waits-on') select id from t", [onId]);
  return ahead.some((r) => r.id === itemId);
}

/** Two items never wait on each other, straight or through others: neither could ever start (VAN-3211). */
export async function refuseWaitLoop(ctx: AppContext, item: { readonly id: string; readonly key: string }, on: Found): Promise<void> {
  if (await waitsLoop(ctx.db, item.id, on.item.id)) throw badRequest(`${on.item.key} already waits on ${item.key}, so ${item.key} cannot wait on ${on.item.key}: neither could start. Take away the wait that is wrong first`);
}

/** A kept link target in the words people use: an item's key, workspace/document#id, a record's citation. */
export async function linkText(ctx: AppContext, rel: LinkRel, target: string): Promise<string> {
  if (isCommitTarget(target)) return commitText(target);
  if (parseShipTarget(target)) return target;
  if (isReleaseTarget(target)) return releaseText(target);
  if (isCarrierTarget(target)) return carrierText(target);
  if (isVerifiedTarget(target)) return verifiedText(target);
  if (INCIDENT.test(target) || isRunTarget(target) || rel === 'about' || FEATURE.test(target)) return target;
  if (isMessageTarget(target)) {
    const m = await maybe<{ target: string; dir: 'out' | 'in'; title: string; who: string[] }>(ctx.db, 'select target, dir, title, who from message_proofs where target = $1', [target]);
    return m ? messageText(m) : target.startsWith('mail:') ? 'a mail' : 'a Teams message';
  }
  const record = RECORD_TARGET.exec(target);
  if (record) return linkText(ctx, 'decision', record[1]!);
  if (target.startsWith('ticket:')) {
    const [, sourceId, id] = target.split(':');
    const s = await maybe<{ ws: string; slug: string }>(ctx.db, 'select w.slug as ws, s.slug from sources s join workspaces w on w.id = s.workspace_id where s.id = $1', [sourceId]);
    return s ? `ticket:${s.ws}/${s.slug}#${id}` : `ticket ${id}`;
  }
  if (ITEM_RELS.includes(rel) || rel === 'became' || (rel === 'proof' && !target.includes('#'))) {
    // Read with the request's other states: the page of an item reads its parent's whole.
    const i = await stateRead(ctx.db, target);
    if (!i) return 'an item';
    return i.discarded ? discardedMark(ctx.db, i.key, i.discarded) : i.key;
  }
  if (rel === 'decision') {
    const r = await maybe<{ prefix: string; number: number }>(ctx.db, 'select g.prefix, d.number from decisions d join decision_registries g on g.id = d.registry_id where d.id = $1', [target]);
    return r ? `${r.prefix}-${String(r.number).padStart(4, '0')}` : 'a record';
  }
  const [docId, id] = target.split('#');
  const d = await maybe<{ ws: string; slug: string }>(ctx.db, 'select w.slug as ws, d.slug from documents d join workspaces w on w.id = d.workspace_id where d.id = $1', [docId]);
  return d ? `${d.ws}/${d.slug}#${id}` : `a deleted document#${id}`;
}
