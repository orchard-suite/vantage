/**
 * A person's page (VAN-5102): who they are, what they look after, and what
 * they did lately, as one reader may see it. Their role, team, and manager
 * are the catalog's; what to ask them is in their own words. Every space,
 * item, page, and record on it is one the reader may open, so two people
 * can read the same page and see different lines. It holds no count and no
 * measure of anyone (VAN-3094).
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { ownWorkspaces, type AccessibleWorkspace } from '../authz.ts';
import { maybe } from '../db/db.ts';
import { notFound } from '../http.ts';
import { readPrefs } from '../prefs/repo.ts';
import { scopeRows } from '../scopes/repo.ts';
import { personByAddress } from '../auth/people.ts';
import { labelOf, people, spaces, type HeldPerson } from '../shared/facts.ts';
import { stewardsOf } from '../tracking/owner.ts';
import { thingsNamed, type ThingKind } from '../badges/things.ts';
import { badgesOf, ON_CARD, type PersonBadges } from '../badges/read.ts';
import type { ShownBadge } from '../badges/shown.ts';

/** How far back "lately" and "builds in it" look, and how many lines each list holds. */
const LATELY = "interval '90 days'";
const LINES = 5;
/** Deeds read to fill the list: a reader may not open many of them. */
const LOOKED = 60;

export interface PersonName {
  readonly id: string;
  readonly name: string;
}
export interface WorksOn {
  readonly kind: 'space' | 'scopes';
  readonly title: string;
  readonly href?: string;
  readonly line: string;
}
export interface Lately {
  readonly kind: ThingKind;
  readonly title: string;
  readonly href: string;
  /** "Finished in Payments". */
  readonly line: string;
  readonly at: string;
}
export interface Profile extends PersonName {
  readonly role?: string;
  readonly team?: string;
  readonly manager?: PersonName;
  /** In their own words. */
  readonly about: string;
  readonly ask: readonly string[];
  /** Their account is off. */
  readonly left?: true;
  readonly worksOn: readonly WorksOn[];
  readonly lately: readonly Lately[];
  /** Nothing where badges are not on. */
  readonly badges?: PersonBadges;
}

/** The card over a face. */
export interface PersonCard extends PersonName {
  readonly role?: string;
  readonly team?: string;
  readonly runs: readonly { readonly name: string; readonly href: string }[];
  readonly badges: readonly ShownBadge[];
}

const named = (x: HeldPerson): PersonName => ({ id: x.id, name: x.displayName ?? labelOf(x) });

/** Whether this is the reader's own page, with what only they see: never an admin's viewing as them, whose reads are the person's (VAN-3094). */
export const isMine = (p: Principal, id: string): boolean => p.userId === id && !p.viewAs;

/** The person an address, or an account's id, names here. */
export async function personNamed(ctx: AppContext, p: Principal, who: string): Promise<HeldPerson> {
  const all = (await people(ctx.db, p.orgId)).byId;
  const found = all.get(who) ?? all.get((await personByAddress(ctx.db, p.orgId, who)) ?? '');
  if (!found) throw notFound('person');
  return found;
}

/** Where a person's page is: the front of their own space, else by their account, for one who has no space yet. */
export async function profileHref(ctx: AppContext, orgId: string, id: string): Promise<string> {
  const own = (await spaces(ctx.db, orgId)).rows.find((w) => w.kind === 'personal' && w.owner_user_id === id);
  return own ? `/w/${encodeURIComponent(own.slug)}` : `/people/${encodeURIComponent(id)}`;
}

async function placeOf(ctx: AppContext, orgId: string, id: string): Promise<{ role?: string; team?: string }> {
  const r = await maybe<{ role: string | null; team: string | null }>(ctx.db, 'select role, team from person_roles where org_id = $1 and user_id = $2', [orgId, id]);
  return { ...(r?.role ? { role: r.role } : {}), ...(r?.team ? { team: r.team } : {}) };
}

/** The team spaces the person owns or leads, of those the reader may open. */
async function runsOf(ctx: AppContext, orgId: string, id: string, open: readonly AccessibleWorkspace[]): Promise<AccessibleWorkspace[]> {
  const led = new Set((await ctx.db.query<{ id: string }>('select workspace_id as id from space_leads where org_id = $1 and user_id = $2', [orgId, id])).map((r) => r.id));
  return open.filter((w) => w.kind === 'team' && !w.mirror_live && (w.owner_user_id === id || led.has(w.id)));
}

/** The epic each space is on now: the first by its place among those under way. */
async function nowIn(ctx: AppContext, ids: readonly string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  const rows = await ctx.db.query<{ id: string; title: string }>(
    `select distinct on (i.workspace_id) i.workspace_id as id, i.title from items i join item_kinds k on k.id = i.kind_id join item_facts f on f.item_id = i.id
      where i.workspace_id = any($1::text[]) and k.definition ->> 'base' = 'roadmap-item' and i.class in ('in-progress', 'not-started') and f.horizon = 'now' order by i.workspace_id, i.class = 'in-progress' desc, i.rank collate "C" nulls last, i.key`,
    [[...ids]],
  );
  return new Map(rows.map((r) => [r.id, r.title]));
}

/** The scopes a person answers for in the catalog's tree, less the ones a space of theirs already stands for. */
async function looksAfter(ctx: AppContext, orgId: string, id: string, runs: readonly AccessibleWorkspace[]): Promise<string[]> {
  const [rows, owners] = await Promise.all([scopeRows(ctx.db, orgId), stewardsOf(ctx.db, orgId)]);
  const shown = new Set(runs.flatMap((w) => [w.scope, w.program]));
  return rows.filter((s) => !shown.has(s.id) && owners.get(s.id)?.kind === 'user' && owners.get(s.id)?.id === id).map((s) => s.name);
}

const DID: Readonly<Record<ThingKind, string>> = { item: 'Finished', record: 'Decided', page: 'Wrote', diagram: 'Drew', deck: 'Made' };

/** What a person finished, decided, and wrote lately, newest first, of what the reader may open; and the spaces that finished work was in. */
async function latelyOf(ctx: AppContext, p: Principal, id: string): Promise<{ readonly lines: Lately[]; readonly built: ReadonlySet<string> }> {
  const done = await ctx.db.query<{ thing: string; at: Date }>(
    `select thing, max(coalesce(until, at)) as at from badge_deeds where user_id = $1 and deed in ('proven', 'shift', 'decided', 'page', 'diagram', 'deck') and coalesce(until, at) > now() - ${LATELY} group by thing order by at desc limit ${LOOKED}`,
    [id],
  );
  const things = await thingsNamed(ctx, p, done.map((d) => d.thing));
  const seen = done.flatMap((d) => (things.has(d.thing) ? [{ ...things.get(d.thing)!, at: d.at }] : []));
  const personal = new Set((await spaces(ctx.db, p.orgId)).rows.filter((w) => w.kind !== 'team').map((w) => w.id));
  // What someone keeps in their own space is not what they show to others, even to one who may open it.
  const shown = seen.filter((t) => !personal.has(t.workspace));
  return { lines: shown.slice(0, LINES).map((t) => ({ kind: t.kind, title: t.title, href: t.href, line: `${DID[t.kind]} in ${t.space}`, at: t.at.toISOString() })), built: new Set(shown.filter((t) => t.kind === 'item').map((t) => t.workspace)) };
}

/** A person's page, as `p` may read it. `asOthers` shows someone their own page the way everyone else gets it. */
export async function profileOf(ctx: AppContext, p: Principal, x: HeldPerson, asOthers = false): Promise<Profile> {
  const mine = isMine(p, x.id) && !asOthers;
  const [open, place, boss, prefs, lately] = await Promise.all([
    ownWorkspaces(ctx.db, p),
    placeOf(ctx, p.orgId, x.id),
    maybe<{ id: string }>(ctx.db, 'select manager_id as id from person_managers where org_id = $1 and user_id = $2', [p.orgId, x.id]),
    readPrefs(ctx.db, x.id),
    latelyOf(ctx, p, x.id),
  ]);
  const runs = await runsOf(ctx, p.orgId, x.id, open);
  const builds = open.filter((w) => w.kind === 'team' && lately.built.has(w.id) && !runs.includes(w));
  const [now, after, badges, all] = await Promise.all([nowIn(ctx, [...runs, ...builds].map((w) => w.id)), looksAfter(ctx, p.orgId, x.id, runs), badgesOf(ctx.db, p.orgId, x.id, { mine, opens: new Set(open.map((w) => w.id)) }), people(ctx.db, p.orgId)]);
  const line = (does: string, w: AccessibleWorkspace): string => (now.has(w.id) ? `${does}. Now: ${now.get(w.id)}` : does);
  const space = (does: string) => (w: AccessibleWorkspace): WorksOn => ({ kind: 'space', title: w.name, href: `/w/${encodeURIComponent(w.slug)}`, line: line(does, w) });
  const manager = boss && all.byId.get(boss.id);
  const about = prefs['profile.about'];
  return {
    ...named(x),
    ...place,
    ...(manager ? { manager: named(manager) } : {}),
    about: about.text,
    ask: about.ask,
    ...(x.disabled ? { left: true as const } : {}),
    worksOn: [...runs.map(space('Runs it')), ...builds.map(space('Builds in it')), ...(after.length ? [{ kind: 'scopes' as const, title: after.slice(0, 3).join(', ') + (after.length > 3 ? `, and ${after.length - 3} more` : ''), line: `Looks after ${after.length > 1 ? 'them' : 'it'}, as the catalog says` }] : [])].slice(0, LINES + 1),
    lately: lately.lines,
    ...(badges ? { badges } : {}),
  };
}

/** The card a face opens: who they are, what they run, and their first three badges. */
export async function cardOf(ctx: AppContext, p: Principal, x: HeldPerson): Promise<PersonCard> {
  const open = await ownWorkspaces(ctx.db, p);
  const [place, runs, badges] = await Promise.all([placeOf(ctx, p.orgId, x.id), runsOf(ctx, p.orgId, x.id, open), badgesOf(ctx.db, p.orgId, x.id, { mine: isMine(p, x.id), opens: new Set(open.map((w) => w.id)) })]);
  return { ...named(x), ...place, runs: runs.slice(0, 3).map((w) => ({ name: w.name, href: `/w/${encodeURIComponent(w.slug)}` })), badges: badges?.badges.slice(0, ON_CARD) ?? [] };
}
