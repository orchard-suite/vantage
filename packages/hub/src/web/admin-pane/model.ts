/**
 * The Control room, whole (VAN-5048): every person with what they hold, how
 * they use it, what they cost, and what they may open, beside what waits on
 * an admin, what runs, and what people changed this week. The page narrows
 * it by itself. Each person's use is there only for a reader who may see
 * it (VAN-3094); everybody else gets the hub's counts together.
 */
import type { AppContext } from '../../context.ts';
import type { Principal } from '../../auth/principal.ts';
import { addMonths, dayOf, monthKey, monthStart } from '../../day.ts';
import { clockText, type PersonAct } from '../changes-data.ts';
import { saidOf } from '../change-words.ts';
import { can, overrides, ROLE_WORDS, type SystemRole } from '../../roles.ts';
import { orgLimits, personLimits } from '../../revise/limits.ts';
import { grants, mailOf, spaces, teams, type HeldPerson } from '../../shared/facts.ts';
import { lastUsedSql } from '../../auth/agents.ts';
import { AI_SPEND } from '../../money/ai-spend.ts';
import { sproutSettings } from '../../sprout/settings.ts';
import { thumbsIn } from '../../sprout/corrections-read.ts';
import { checksOf } from '../../sprout/watch/checks.ts';
import { openProblems } from '../../sprout/watch/problems.ts';
import { computersNow } from '../../sprout/room/computers.ts';
import { roomNow } from '../../sprout/room/keep.ts';
import { hubFacts } from '../hub-facts.ts';
import { hubBoxes, hubNeeds } from '../hub-parts.ts';
import { readsPeople } from '../friction-room-data.ts';
import { dayName, fullMonth, monthDays, whole } from '../money-days.ts';
import { setupNeed } from '../sprout-console/setup.ts';
import { appTitles, countsIn, daysIn, lastDays, quietOnes } from '../sprout-console/facts.ts';
import { timeOf } from '../sprout-console/trouble.ts';
import { USE_DAYS } from '../../money/uses.ts';
import { faces } from '../../toolshed/faces.ts';
import { givable, nameOf, type ShedTool } from '../../toolshed/holdings.ts';
import { whoCounts } from './counted.ts';
import { departmentsOf } from './departments.ts';
import { gapsOf, heldBy, type Held } from './held.ts';
import { calledName } from './names.ts';
import { needsOf } from './needs.ts';
import { NO_TEAM } from './paths.ts';
import { paneReads } from './reads.ts';
import { computersPart, partsOf } from './parts.ts';
import { seatsOf } from './seats.ts';
import { tipAct, wholeOf } from './whole.ts';
import type { About, Everybody, PaneChange, PaneModel, PanePerson, PaneTool, SpaceRole } from './shape.ts';
import { TREND_DAYS } from './trend.ts';
import { teamPane, type Team } from './team.ts';
import { spentIn, sum, type PersonMoney, type Spent } from './spent.ts';

const MONTHS = 12;
const TEAMLESS = { id: NO_TEAM, name: 'No team' } as const;
const NO_MONEY: PersonMoney = { spend: [], rep: [], seen: [], asked: [], counted: 0, cuts: { space: {}, model: {}, job: {} } };

/** The month an address asks for, this one where it names none or one to come. */
export function monthAsked(key: string | undefined, now = new Date()): Date {
  const this_ = monthStart(now);
  return Array.from({ length: MONTHS }, (_, i) => addMonths(this_, -i)).find((m) => monthKey(m) === key) ?? this_;
}

const RANK: Readonly<Record<SpaceRole, number>> = { owner: 2, edit: 1, read: 0 };

/** Every open team space, and what each person may do there. */
async function reach(ctx: AppContext, orgId: string, folk: readonly HeldPerson[]): Promise<{ readonly spaces: PaneModel['spaces']; readonly of: ReadonlyMap<string, Record<string, SpaceRole>> }> {
  const [all, held, groups] = await Promise.all([spaces(ctx.dbRead, orgId), grants(ctx.dbRead, orgId), teams(ctx.dbRead, orgId)]);
  const of = new Map<string, Record<string, SpaceRole>>();
  const give = (user: string, space: string, role: SpaceRole): void => {
    const mine = of.get(user) ?? {};
    if (!mine[space] || RANK[role] > RANK[mine[space]]) mine[space] = role;
    of.set(user, mine);
  };
  const inTeam = new Map<string, string[]>();
  for (const [user, ids] of groups.ofPerson) for (const id of ids) inTeam.set(id, [...(inTeam.get(id) ?? []), user]);
  const open = all.rows.filter((w) => w.kind === 'team' && !w.disabled_at);
  for (const w of open) {
    if (w.owner_user_id) give(w.owner_user_id, w.id, 'owner');
    for (const g of held.get(w.id) ?? []) for (const user of g.subject_kind === 'user' ? [g.subject_id] : g.subject_kind === 'team' ? (inTeam.get(g.subject_id) ?? []) : folk.map((u) => u.id)) give(user, w.id, g.role === 'author' ? 'edit' : 'read');
  }
  return { spaces: open.map((w) => ({ id: w.id, slug: w.slug, name: w.name })).sort((a, b) => a.name.localeCompare(b.name)), of };
}

/** The day each person's agents, chats, or gateway key last did anything, whatever month the page shows. */
async function lastSeen(ctx: AppContext, orgId: string): Promise<ReadonlyMap<string, string>> {
  const db = ctx.dbRead;
  const [asked, agents, spent] = await Promise.all([
    db.query<{ id: string; day: string }>("select user_id as id, to_char(max(day), 'YYYY-MM-DD') as day from sprout_person_days where org_id = $1 group by 1", [orgId]),
    db.query<{ id: string; at: Date | null }>(`select a.user_id as id, max(${lastUsedSql('a')}) as at from agents a where a.org_id = $1 and a.revoked_at is null group by 1`, [orgId]),
    db.query<{ id: string; at: Date | null }>(`select x.user_id as id, max(x.at) as at from ${AI_SPEND} x where x.org_id = $1 and x.user_id is not null and x.usd > 0 group by 1`, [orgId]),
  ]);
  const out = new Map(asked.map((r) => [r.id, r.day]));
  for (const a of [...agents, ...spent]) if (a.at && dayOf(new Date(a.at)) > (out.get(a.id) ?? '')) out.set(a.id, dayOf(new Date(a.at)));
  return out;
}

const daysBetween = (from: string, to: string): number => Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000));

/** What an act was about, by the names it kept, so a scope keeps it. */
function aboutOf(a: PersonAct, m: Pick<PaneModel, 'departments' | 'teams' | 'tools' | 'spaces'>, folk: ReadonlyMap<string, PanePerson>): About {
  const names = [a.target, a.whom].flatMap((x) => (x ? [x.toLowerCase()] : []));
  const at = <T extends { readonly id: string; readonly name: string }>(list: readonly T[]): T | undefined => list.find((x) => x.id && names.includes(x.name.toLowerCase()));
  const person = names.map((n) => folk.get(n)).find(Boolean);
  const [dept, team, tool, space] = [at(m.departments), at(m.teams), at(m.tools), at(m.spaces)];
  return { ...(person ? { person: person.id } : {}), ...(dept ? { dept: dept.id } : {}), ...(team ? { team: team.id } : {}), ...(tool ? { tool: tool.id } : {}), ...(space ? { spaces: [space.id] } : {}) };
}

function whenSaid(at: Date, today: string): string {
  const day = dayOf(at);
  const n = daysBetween(day, today);
  return `${n === 0 ? 'Today' : n === 1 ? 'Yesterday' : dayName(day)}, ${clockText(at)}`;
}

/** The hub's counts for everybody together. */
async function everybody(ctx: AppContext, orgId: string, days: readonly string[], held: Held): Promise<Everybody> {
  const db = ctx.dbRead;
  const month = await db.query<{ day: string; turns: number }>("select to_char(day, 'YYYY-MM-DD') as day, sum(turns)::int as turns from sprout_person_days where org_id = $1 and day between $2::date and $3::date group by 1", [orgId, days[0]!, days.at(-1)!]);
  const by = new Map(month.map((r) => [r.day, r.turns]));
  const mine = held.sprout.filter((u) => u.has);
  return { asked: days.map((d) => by.get(d) ?? 0), active: mine.filter((u) => u.last && u.last >= days[0]!).length, week: mine.filter((u) => u.days > 0).length, trend: held.all };
}

/** How good the answers of the last 30 days were, as shares. */
async function answersOf(ctx: AppContext, orgId: string): Promise<PaneModel['answers']> {
  const db = ctx.dbRead;
  const span = lastDays(USE_DAYS);
  const [thumbs, counts, checks] = await Promise.all([thumbsIn(db, orgId, timeOf(span)), countsIn(db, orgId, span), checksOf(db, orgId)]);
  const rated = thumbs.reduce((t, x) => t + x.n, 0);
  const ran = checks.filter((c) => c.last?.state === 'passed' || c.last?.state === 'failed');
  const finished = counts.finished();
  return [
    ...(rated ? [{ name: 'Thumbs up', share: thumbs.reduce((t, x) => t + (x.rating === 'up' ? x.n : 0), 0) / rated }] : []),
    ...(finished === undefined ? [] : [{ name: 'Finished', share: finished }]),
    ...(ran.length ? [{ name: 'Your checks passed', share: ran.filter((c) => c.last!.state === 'passed').length / ran.length }] : []),
  ];
}

/** The page for a system role; for one team, where a team is named, the same page with nothing of anyone else on it. */
export async function paneModel(ctx: AppContext, p: Principal, asked?: string, now = new Date(), team?: Team): Promise<PaneModel> {
  const db = ctx.dbRead;
  const { orgId } = p;
  const month = monthAsked(asked, now);
  const key = monthKey(month);
  const today = dayOf(now);
  // A team's page is made from every count, and team.ts takes out what its reader may not see.
  const seesUse = !!team || readsPeople(p);
  const s = await sproutSettings(db, orgId);
  const { folk, names } = await whoCounts(ctx, orgId, now);
  const everyone = folk.everyone;
  const [spent, held, access, groups, depts, titles, seen, limits, own, facts, called, problems, asks, room, computers, answers, roles, setup] = await Promise.all([
    spentIn(ctx, orgId, month, now),
    heldBy(ctx, orgId, s, seesUse),
    reach(ctx, orgId, everyone.filter((u) => !u.disabled)),
    teams(db, orgId),
    departmentsOf(ctx, orgId, folk),
    db.query<{ id: string; role: string }>('select user_id as id, role from person_roles where org_id = $1 and role is not null', [orgId]).then((r) => new Map(r.map((x) => [x.id, x.role]))),
    lastSeen(ctx, orgId),
    orgLimits(db, ctx.config, orgId),
    personLimits(db, orgId).then((l) => new Map(l.map((x) => [x.userId, x]))),
    hubFacts(ctx, orgId, p.userId, overrides(p), now),
    appTitles(db, orgId),
    openProblems(db, orgId),
    db.query<{ id: string; person: string }>("select id, user_id as person from sprout_limit_asks where org_id = $1 and state = 'open' order by at", [orgId]),
    roomNow(db, orgId),
    computersNow(db, orgId),
    answersOf(ctx, orgId),
    db.query<{ id: string; system: SystemRole | null; reader: boolean }>('select id, system_role as system, is_reader as reader from users where org_id = $1 and (system_role is not null or is_reader)', [orgId]).then((r) => new Map(r.map((x) => [x.id, x]))),
    setupNeed(ctx, p, s),
  ]);
  const face = faces(held.shed.state === 'read' ? held.shed.holds : undefined, called);
  const title = (id: string): string => face(id).name;
  const toolOf = (id: string): Pick<PaneTool, 'id' | 'name' | 'app' | 'about'> => ({ id, ...face(id) });
  const all = await spaces(db, orgId);
  const stranded = new Set(all.rows.filter((w) => w.kind === 'personal' && !w.disabled_at && w.owner_user_id && folk.byId.get(w.owner_user_id)?.disabled).map((w) => w.owner_user_id!));
  // Someone who left and left nothing behind is found by a search alone.
  const away = new Set(everyone.filter((u) => u.disabled && !held.people.has(u.id) && !stranded.has(u.id) && sum(spent.people.get(u.id)?.spend ?? []) < 0.005).map((u) => u.id));
  const inTeams = (id: string): readonly string[] => (groups.ofPerson.get(id) ?? []).filter((t) => groups.byId.has(t));
  const gaps = new Map<string, readonly string[]>();
  if (held.shed.state === 'read') {
    const by = new Map<string, { id: string; tools: ReadonlySet<string> }[]>();
    // Whom each person is held against: their own department, or their teams on a hub that knows no departments.
    for (const u of everyone) if (!u.disabled) for (const g of depts.list.length ? (depts.of.get(u.id) ?? []).slice(0, 1) : inTeams(u.id)) by.set(g, [...(by.get(g) ?? []), { id: u.id, tools: new Set(held.people.get(u.id)?.keys() ?? []) }]);
    for (const some of by.values()) for (const [id, g] of gapsOf(some)) if (g.length) gaps.set(id, [...new Set([...(gaps.get(id) ?? []), ...g])]);
  }
  const mail = mailOf(folk);
  const waits = waitsBy(held);
  const quiet = new Set(seesUse ? quietOnes(held.sprout, today).map((u) => u.id) : []);
  const rows = everyone.map((u): PanePerson => {
    const m = spent.people.get(u.id) ?? NO_MONEY;
    const role = roles.get(u.id);
    const used = [seen.get(u.id), held.seen.get(u.id)].filter((d): d is string => !!d).sort().at(-1);
    const work = titles.get(u.id);
    const cap = own.get(u.id)?.monthlyUsd;
    const waiting = Object.assign({}, ...(mail.get(u.id) ?? []).map((a) => waits.get(a.toLowerCase()) ?? {})) as Record<string, string>;
    return {
      id: u.id,
      name: u.displayName ?? u.email ?? u.subject,
      ...(work ? { title: work } : {}),
      depts: depts.of.get(u.id) ?? [],
      teams: inTeams(u.id),
      role: role?.system ? ROLE_WORDS[role.system] : role?.reader ? 'Org reader' : 'Member',
      ...(u.disabled ? { left: true as const, ...(away.has(u.id) ? { away: true as const } : {}) } : u.pending ? { invited: true as const } : {}),
      last: used && seesUse ? daysBetween(used, today) : null,
      hold: Object.fromEntries(held.people.get(u.id) ?? []),
      ...(held.trends.get(u.id) ? { trend: held.trends.get(u.id)! } : {}),
      gaps: gaps.get(u.id) ?? [],
      ...(Object.keys(waiting).length ? { waits: waiting } : {}),
      spend: m.spend,
      rep: m.rep,
      seen: m.seen,
      ...(m.sent === undefined ? {} : { sent: m.sent, said: m.said ?? 0 }),
      asked: seesUse ? m.asked : [],
      ...(quiet.has(u.id) ? { quiet: true as const } : {}),
      spaces: access.of.get(u.id) ?? {},
      limit: cap === undefined ? limits.monthlyUsd : cap,
      counted: seesUse ? m.counted : 0,
      cuts: m.cuts,
    };
  });
  // What each person cost Sprout is theirs to be seen by few: without that right it stands as one line for everybody.
  const cost = seesUse ? { rows, apart: spent.apart } : await withoutSprout(ctx, orgId, spent.days, rows, spent.apart);
  const n = new Map<string, number>();
  for (const r of rows) for (const id of Object.keys(r.hold)) n.set(id, (n.get(id) ?? 0) + 1);
  const gives = overrides(p) && held.shed.state === 'read' && held.shed.holds.changes;
  const none = gives && held.shed.state === 'read' ? [...held.shed.holds.tools.values()].filter((t) => !n.has(t.id) && givable(t)).map((t): PaneTool => ({ ...toolOf(t.id), on: wouldRun(t), gives: true, nobody: true })).sort((a, b) => a.name.localeCompare(b.name)) : [];
  const worn: PaneTool[] = [...n].map(([id]) => ({ ...toolOf(id), on: runs(held.on.get(id)), ...(gives && canGive(held, id) ? { gives: true as const } : {}) })).sort((a, b) => n.get(b.id)! - n.get(a.id)! || a.name.localeCompare(b.name));
  const tools = [...worn, ...none];
  const present = rows.filter((r) => !r.away);
  const used = new Set(present.flatMap((r) => (r.teams.length ? r.teams : [NO_TEAM])));
  const listed = [...groups.byId.values()].filter((t) => used.has(t.id)).map((t) => ({ id: t.id, name: t.name })).sort((a, b) => a.name.localeCompare(b.name));
  const base = { departments: depts.list.filter((d) => present.some((r) => r.depts.includes(d.id))), teams: [...listed, ...(used.has(NO_TEAM) ? [TEAMLESS] : [])], tools, spaces: access.spaces };
  const boxes = hubBoxes(facts);
  const reads = team ? undefined : await paneReads(ctx, orgId, { folk, held, depts, spaces: access.of, teamSpaces: access.spaces.length, persona: s.persona });
  const bySlug = new Map(access.spaces.map((w) => [w.slug, w.id]));
  const byName = new Map(rows.flatMap((r) => [[r.name.toLowerCase(), r] as const, ...(mail.get(r.id) ?? []).map((a) => [a, r] as const)]));
  // A change may be about a name that counts as nobody: it is still called by it.
  const others = new Map(names.flatMap((u) => [u.email, u.subject].flatMap((a) => (a ? [[a.toLowerCase(), calledName(u)] as const] : []))));
  const named = (x: string | undefined): string => (x ? (byName.get(x.toLowerCase())?.name ?? others.get(x.toLowerCase()) ?? x) : '');
  const changes = facts.changes.map((a): PaneChange => {
    const u = a.undo && can(p, 'changes', 'act') && (!a.undo.platform || gives) ? a.undo : undefined;
    return { id: a.id, when: whenSaid(a.at, today), who: named(a.who), what: `${saidOf(a, named(a.whom))}${a.target ? ` ${named(a.target)}` : ''}`, ...aboutOf(a, base, byName), ...(u ? { undo: u } : {}) };
  });
  const ours = (id: string | undefined): boolean => !team || (id !== undefined && team.people.has(id));
  const { shed } = held;
  // A change that waits is the team's only where everyone it is for works there.
  const waited: Held = team && shed.state === 'read' ? { ...held, shed: { ...shed, holds: { ...shed.holds, waiting: shed.holds.waiting.filter((w) => w.changes.every((c) => ours(byName.get(c.person?.toLowerCase() ?? '')?.id))) } } } : held;
  const pane: PaneModel = {
    month: key,
    monthName: fullMonth(key),
    months: Array.from({ length: MONTHS }, (_, i) => monthKey(addMonths(monthStart(now), -i))).map((k) => ({ key: k, label: fullMonth(k, k.slice(0, 4) !== today.slice(0, 4)) })),
    days: spent.days.map(dayName),
    lately: daysIn(lastDays(TREND_DAYS, 0, today)).map(dayName),
    ...base,
    people: cost.rows,
    ...(reads ? { reads } : {}),
    ...(!team && names.length ? { names: names.map((u) => ({ id: u.id, name: calledName(u) })) } : {}),
    apart: cost.apart,
    ...(spent.computers.state === 'read' && spent.gateway.state === 'read' ? { computers: overSaid(spent.computers.over) } : {}),
    ...(today.startsWith(key) ? { runs: monthDays(key, today).all.length } : {}),
    needs: needsOf({ title, whom: (c) => (c.person ? named(c.person) : [...groups.byId.values()].find((t) => t.externalGroup && t.externalGroup === c.group)?.name) ?? c.name ?? 'somebody', hub: hubNeeds(facts, boxes), facts, problems, people: present.filter((r) => ours(r.id)), held: waited, spent, gives, asks: seesUse ? asks.filter((a) => !team || team.open.has(a.person)) : [], ...(team ? { team: true } : {}), stranded, ...(setup ? { setup } : {}), spaceId: (slug) => bySlug.get(slug) }),
    parts: partsOf(boxes, computersPart(room, computers)),
    changes,
    seats: seatsOf(s.seat, can(p, 'sprout', 'act')),
    ...(quiet.size && can(p, 'sprout', 'act') ? { tip: tipAct } : {}),
    whole: wholeOf(p, key),
    answers,
    ...(seesUse ? {} : { everybody: await everybody(ctx, orgId, spent.days, held) }),
    gives,
    says: saysOf(held, spent, seesUse),
  };
  return team ? teamPane(pane, team, held.sprout, spent.days[0]!) : pane;
}

/** What waits for a second yes for one person, by their address: each tool, and where it is decided. */
function waitsBy(held: Held): ReadonlyMap<string, Readonly<Record<string, string>>> {
  const out = new Map<string, Record<string, string>>();
  for (const w of held.shed.state === 'read' ? held.shed.holds.waiting : [])
    for (const c of w.changes) {
      const at = c.person?.toLowerCase();
      if (at) out.set(at, { ...out.get(at), [nameOf(c.tool ?? c.shelf ?? '')]: w.url ?? '' });
    }
  return out;
}

/** Whether the Toolshed gives and takes this tool. */
function canGive(held: Held, id: string): boolean {
  const t = held.shed.state === 'read' ? held.shed.holds.tools.get(id) : undefined;
  return !!t && givable(t);
}

/** Where a tool nobody holds runs once somebody is given it. */
const wouldRun = (t: ShedTool): PaneTool['on'] => (!t.parts.length ? 'sprout' : !t.shelf && t.parts.every((x) => x.startsWith('cli/')) ? 'computer' : 'both');
const runs = (on: { readonly sprout: boolean; readonly computer: boolean } | undefined): PaneTool['on'] => (on?.sprout && on.computer ? 'both' : on?.computer ? 'computer' : 'sprout');

function overSaid(o: { readonly day: string; readonly sent: number; readonly used: number } | undefined): NonNullable<PaneModel['computers']> {
  return o ? { over: `${dayName(o.day)}: computers sent ${whole(o.sent)}, and the gateway counted ${whole(o.used)}. The two counts disagree.` } : {};
}

function saysOf(held: Held, spent: Spent, seesUse: boolean): string[] {
  return [
    ...(held.shed.state === 'off' ? ['This hub reads no Toolshed, so the tools here are the ones Sprout itself opens.'] : held.shed.state === 'failed' ? [held.shed.coming ? 'Who holds which tool is still being read. Look again in a minute.' : 'The Toolshed could not be read, so who holds which tool is not all here.'] : held.shed.error ? ['The Toolshed did not answer just now, so this is what it said before.'] : []),
    ...(spent.gateway.state === 'off' ? ['This hub reads no AI gateway, so its money is only what agents reported.'] : []),
    ...(spent.computers.state === 'failed' ? ['What people’s computers sent Tally could not be read, so the money leaves it out.'] : []),
    ...(held.computers ? ['What people used on their own computers could not be read.'] : []),
    ...(seesUse ? [] : ['Who used what, and how much, shows to a Platform admin or an organization reader.']),
  ];
}

/** Each person without what they cost Sprout, which stands as one line for everybody. */
async function withoutSprout(ctx: AppContext, orgId: string, days: readonly string[], rows: readonly PanePerson[], apart: PaneModel['apart']): Promise<Pick<PaneModel, 'apart'> & { readonly rows: readonly PanePerson[] }> {
  const paid = await ctx.dbRead.query<{ id: string; day: string; usd: number }>("select user_id as id, to_char(day, 'YYYY-MM-DD') as day, total as usd from sprout_person_counts where org_id = $1 and what = 'hub' and day between $2::date and $3::date", [orgId, days[0]!, days.at(-1)!]);
  const at = new Map(days.map((d, i) => [d, i]));
  const total = days.map(() => 0);
  const of = new Map<string, number[]>();
  for (const x of paid) {
    const i = at.get(x.day)!;
    total[i]! += x.usd;
    of.set(x.id, (of.get(x.id) ?? days.map(() => 0)).map((v, k) => (k === i ? v + x.usd : v)));
  }
  const cents = (v: number): number => Math.round(v * 100) / 100;
  const less = (v: readonly number[], by: readonly number[]): readonly number[] => {
    const left = v.map((n, i) => Math.max(0, cents(n - by[i]!)));
    return left.some(Boolean) ? left : [];
  };
  const quiet = { space: {}, model: {}, job: {} };
  const theirs = rows.map((r): PanePerson => {
    const by = of.get(r.id);
    return { ...r, ...(by ? { spend: less(r.spend, by), rep: less(r.rep, by) } : {}), cuts: quiet };
  });
  const row = total.map(cents);
  return { rows: theirs, apart: [...(row.some(Boolean) ? [{ name: 'Sprout, for everyone', spend: row, rep: row }] : []), ...apart] };
}
