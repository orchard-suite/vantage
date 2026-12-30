/**
 * A person's page (VAN-5102): who they are, who they work with, what they
 * look after, and what they did lately, as one reader may see it. Their
 * role, team, office, and manager are the catalog's; what to ask them is in
 * their own words. Every space,
 * item, page, and record on it is one the reader may open, so two people
 * can read the same page and see different lines. It holds no count and no
 * measure of anyone (VAN-3094).
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { ownWorkspaces, type AccessibleWorkspace } from '../authz.ts';
import { isEntra } from '../auth/photos.ts';
import { notFound } from '../http.ts';
import { knownZone } from '../prefs/model.ts';
import { readPrefs } from '../prefs/repo.ts';
import { scopeRows } from '../scopes/repo.ts';
import { personByAddress } from '../auth/people.ts';
import { labelOf, people, spaces, type HeldPerson } from '../shared/facts.ts';
import { marked } from '../tracking/facts.ts';
import { stewardsOf } from '../tracking/owner.ts';
import { thingsNamed, type ThingKind } from '../badges/things.ts';
import { LATELY } from './builders.ts';
import { badgesOf, ON_CARD, type PersonBadges } from '../badges/read.ts';
import type { ShownBadge } from '../badges/shown.ts';

/** How many lines each list holds. */
const LINES = 5;
/** Deeds read to fill the list: a reader may not open many of them. */
const LOOKED = 60;

export interface PersonName {
  readonly id: string;
  readonly name: string;
}
/** Someone beside a person in the reporting line. */
export interface Colleague extends PersonName {
  readonly role?: string;
}
/** A space a person runs or builds in, and the epic it is on now. */
export interface WorkSpace {
  readonly title: string;
  readonly slug: string;
  readonly href: string;
  readonly now?: string;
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
  readonly office?: string;
  /** The time zone they set for themselves; nothing when they never set one, or follow their device. */
  readonly zone?: string;
  readonly manager?: Colleague;
  /** The people who report to them; for someone nobody reports to, the others who share their manager. */
  readonly leads: readonly Colleague[];
  readonly beside: readonly Colleague[];
  /** Where to write to them; nothing for the reader's own page, and for someone who left. */
  readonly email?: string;
  /** People here sign in with Microsoft, so a chat with them opens in Teams. */
  readonly teams?: true;
  /** In their own words. */
  readonly about: string;
  readonly ask: readonly string[];
  /** Their account is off. */
  readonly left?: true;
  /** What is under way now first. */
  readonly runs: readonly WorkSpace[];
  readonly builds: readonly WorkSpace[];
  /** The scopes they answer for in the catalog, less those a space of theirs stands for. */
  readonly after: readonly string[];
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

type Tie = 'self' | 'manager' | 'leads' | 'beside';
interface Placed {
  readonly id: string;
  readonly tie: Tie;
  readonly role: string | null;
  readonly team: string | null;
  readonly office: string | null;
}

/** What the catalog says of a person, and of those beside them in the reporting line. */
const placesBy = (ctx: AppContext, orgId: string, id: string): Promise<Placed[]> =>
  ctx.db.query<Placed>(
    `with boss as (select manager_id as id from person_managers where org_id = $1 and user_id = $2)
     select t.id, t.tie, r.role, r.team, r.office from (
       select $2 as id, 'self' as tie union all select id, 'manager' from boss
       union all select user_id, 'leads' from person_managers where org_id = $1 and manager_id = $2
       union all select m.user_id, 'beside' from person_managers m join boss on boss.id = m.manager_id where m.org_id = $1 and m.user_id <> $2
     ) t left join person_roles r on r.org_id = $1 and r.user_id = t.id`,
    [orgId, id],
  );

const placeIn = (r: Placed | undefined): { role?: string; team?: string; office?: string } => ({ ...(r?.role ? { role: r.role } : {}), ...(r?.team ? { team: r.team } : {}), ...(r?.office ? { office: r.office } : {}) });

/** The team spaces the person owns or leads, of those the reader may open. */
async function runsOf(ctx: AppContext, orgId: string, id: string, open: readonly AccessibleWorkspace[]): Promise<AccessibleWorkspace[]> {
  const led = new Set((await ctx.db.query<{ id: string }>('select workspace_id as id from space_leads where org_id = $1 and user_id = $2', [orgId, id])).map((r) => r.id));
  return open.filter((w) => w.kind === 'team' && !w.mirror_live && (w.owner_user_id === id || led.has(w.id)));
}

/** The epic each space is on now: one in a running plan, else one somebody works on, never one that rests; the first by its place. */
async function nowIn(ctx: AppContext, ids: readonly string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  const rows = await ctx.db.query<{ id: string; title: string }>(
    `select distinct on (i.workspace_id) i.workspace_id as id, i.title from items i join item_kinds k on k.id = i.kind_id left join item_facts f on f.item_id = i.id
      where i.workspace_id = any($1::text[]) and k.definition ->> 'base' = 'roadmap-item' and i.class in ('in-progress', 'not-started') and (f.horizon = 'now' or (i.class = 'in-progress' and not ${marked('rest')})) order by i.workspace_id, f.horizon is not distinct from 'now' desc, i.class = 'in-progress' desc, i.rank collate "C" nulls last, i.key`,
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

/** What a person finished, decided, and wrote lately, newest first, of what the reader may open. */
async function latelyOf(ctx: AppContext, p: Principal, id: string): Promise<Lately[]> {
  const done = await ctx.db.query<{ thing: string; at: Date }>(
    `select thing, max(coalesce(until, at)) as at from badge_deeds where user_id = $1 and deed in ('proven', 'shift', 'decided', 'page', 'diagram', 'deck') and coalesce(until, at) > now() - ${LATELY} group by thing order by at desc limit ${LOOKED}`,
    [id],
  );
  const things = await thingsNamed(ctx, p, done.map((d) => d.thing));
  const seen = done.flatMap((d) => (things.has(d.thing) ? [{ ...things.get(d.thing)!, at: d.at }] : []));
  const personal = new Set((await spaces(ctx.db, p.orgId)).rows.filter((w) => w.kind !== 'team').map((w) => w.id));
  // What someone keeps in their own space is not what they show to others, even to one who may open it.
  const shown = seen.filter((t) => !personal.has(t.workspace));
  return shown.slice(0, LINES).map((t) => ({ kind: t.kind, title: t.title, href: t.href, line: `${DID[t.kind]} in ${t.space}`, at: t.at.toISOString() }));
}

/** A person's page, as `p` may read it. `asOthers` shows someone their own page the way everyone else gets it. */
export async function profileOf(ctx: AppContext, p: Principal, x: HeldPerson, asOthers = false): Promise<Profile> {
  const mine = isMine(p, x.id) && !asOthers;
  const [open, places, prefs, lately, built] = await Promise.all([
    ownWorkspaces(ctx.db, p),
    placesBy(ctx, p.orgId, x.id),
    readPrefs(ctx.db, x.id),
    latelyOf(ctx, p, x.id),
    ctx.db.query<{ id: string }>(`select workspace_id as id from space_builders where user_id = $1 and last_at > now() - ${LATELY}`, [x.id]).then((r) => new Set(r.map((b) => b.id))),
  ]);
  const runs = await runsOf(ctx, p.orgId, x.id, open);
  const builds = open.filter((w) => w.kind === 'team' && !w.mirror_live && built.has(w.id) && !runs.includes(w));
  const [now, after, badges, all] = await Promise.all([nowIn(ctx, [...runs, ...builds].map((w) => w.id)), looksAfter(ctx, p.orgId, x.id, runs), badgesOf(ctx.db, p.orgId, x.id, { mine, opens: new Set(open.map((w) => w.id)) }), people(ctx.db, p.orgId)]);
  const spaced = (list: readonly AccessibleWorkspace[]): WorkSpace[] =>
    [...list].sort((a, b) => Number(now.has(b.id)) - Number(now.has(a.id)) || a.name.localeCompare(b.name)).map((w) => ({ title: w.name, slug: w.slug, href: `/w/${encodeURIComponent(w.slug)}`, ...(now.has(w.id) ? { now: now.get(w.id)! } : {}) }));
  // Someone who left is on nobody's team; a manager who left still says who a person reported to.
  const tied = (tie: Tie): Colleague[] =>
    places
      .flatMap((r) => {
        const y = r.tie === tie ? all.byId.get(r.id) : undefined;
        return y && (tie === 'manager' || !y.disabled) ? [{ ...named(y), ...(r.role ? { role: r.role } : {}) }] : [];
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  const [manager] = tied('manager');
  const leads = tied('leads');
  const about = prefs['profile.about'];
  const zone = prefs['time.zone'];
  const reach = !mine && !asOthers && !x.disabled && x.email;
  return {
    ...named(x),
    ...placeIn(places.find((r) => r.tie === 'self')),
    ...(zone !== 'hub' && zone !== 'device' && knownZone(zone) ? { zone } : {}),
    ...(manager ? { manager } : {}),
    leads,
    beside: leads.length ? [] : tied('beside'),
    ...(reach ? { email: reach, ...(ctx.config.OIDC_ISSUER && isEntra(ctx.config.OIDC_ISSUER) ? { teams: true as const } : {}) } : {}),
    about: about.text,
    ask: about.ask,
    ...(x.disabled ? { left: true as const } : {}),
    runs: spaced(runs),
    builds: spaced(builds),
    after,
    lately,
    ...(badges ? { badges } : {}),
  };
}

/** The card a face opens: who they are, what they run, and their first three badges. */
export async function cardOf(ctx: AppContext, p: Principal, x: HeldPerson): Promise<PersonCard> {
  const open = await ownWorkspaces(ctx.db, p);
  const [places, runs, badges] = await Promise.all([placesBy(ctx, p.orgId, x.id), runsOf(ctx, p.orgId, x.id, open), badgesOf(ctx.db, p.orgId, x.id, { mine: isMine(p, x.id), opens: new Set(open.map((w) => w.id)) })]);
  const { role, team } = placeIn(places.find((r) => r.tie === 'self'));
  return { ...named(x), ...(role ? { role } : {}), ...(team ? { team } : {}), runs: runs.slice(0, 3).map((w) => ({ name: w.name, href: `/w/${encodeURIComponent(w.slug)}` })), badges: badges?.badges.slice(0, ON_CARD) ?? [] };
}
