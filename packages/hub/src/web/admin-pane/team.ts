/**
 * The Control room for whoever looks after a team (VAN-5048 point 8): the
 * same page, narrowed on the hub to the people who work in the scopes they
 * lead, so nothing of another team ever leaves it. Each person's own
 * numbers stay with those VAN-3094 names; the rest of the team stands
 * together, and only where enough of them do that a total never says whose
 * it is. It gives no power: what they change is still what their own pages
 * let them.
 */
import type { AppContext } from '../../context.ts';
import type { Principal } from '../../auth/principal.ts';
import { peopleReach, readerOf } from '../../authz.ts';
import { notFound } from '../../http.ts';
import { opensHub } from '../../roles.ts';
import { scopesLed } from '../../scopes/governance-write.ts';
import { listScopes, type Scope } from '../../scopes/repo.ts';
import { scopeSetting } from '../../scopes/setting.ts';
import { people, spaces } from '../../shared/facts.ts';
import { adminFootprint } from '../admin-data.ts';
import { departmentsOf } from './departments.ts';
import { sum, used } from './facts.ts';
import { NO_TEAM } from './paths.ts';
import type { Apart, Cut, CutId, Everybody, PaneModel, PanePerson, Sheet } from './shape.ts';
import type { PersonUse } from '../sprout-console/facts.ts';
import { waysInto } from './ways.ts';

/** The fewest people a total stands for, where the reader may not see each one's own number. */
const TOGETHER = 3;
const REST = 'The rest of the team, together';
const ELSEWHERE = 'Other spaces';
/** The names a cut by space uses for no space at all. */
const NOWHERE: ReadonlySet<string> = new Set(['No space', 'Not known']);

/** What somebody looks after, and who works there. */
export interface Team {
  readonly name: string;
  readonly scopes: ReadonlySet<string>;
  readonly people: ReadonlySet<string>;
  /** Whose own numbers the reader sees. */
  readonly open: ReadonlySet<string>;
  /** The spaces their scopes own, or serve. */
  readonly spaces: ReadonlySet<string>;
}

async function ledTree(ctx: AppContext, p: Principal): Promise<{ readonly tree: readonly Scope[]; readonly led: ReadonlySet<string> }> {
  // As a system role is (VAN-2034), it is the person's own: a token made for a job never carries it.
  if (opensHub(p) || p.connector || p.module || p.rule || (p.token && p.token.kind !== 'personal')) return { tree: [], led: new Set() };
  const db = ctx.dbRead;
  const tree = await listScopes(db, p.orgId, (await scopeSetting(db, p.orgId)).source);
  return { tree, led: new Set(await scopesLed(db, p, tree)) };
}

/** Whether they hold no system role and look after a team, so the Control room opens to them as that team. */
export const leadsTeam = async (ctx: AppContext, p: Principal): Promise<boolean> => (await ledTree(ctx, p)).led.size > 0;

/** The team a person with no system role looks after; none for anyone else. */
export async function teamOf(ctx: AppContext, p: Principal): Promise<Team | undefined> {
  const { tree, led } = await ledTree(ctx, p);
  if (!led.size) return undefined;
  const db = ctx.dbRead;
  const [reach, all, depts] = await Promise.all([peopleReach(db, readerOf(p)), spaces(db, p.orgId), people(db, p.orgId).then((folk) => departmentsOf(ctx, p.orgId, folk))]);
  // The first of a person's departments is where they work; the organization itself is over everybody, and only named there.
  const here = [...depts.of].flatMap(([id, at]) => (led.has(at[0]!) ? [[id, at[0]!] as const] : []));
  const own = new Set(reach.people);
  const under = new Set(reach.scopes);
  const tops = tree.filter((s) => led.has(s.id) && !(s.parent !== undefined && led.has(s.parent))).map((s) => s.name);
  return {
    name: tops.length > 2 ? `${tops.length} teams` : tops.join(' and '),
    scopes: led,
    people: new Set(here.map(([id]) => id)),
    open: new Set(here.flatMap(([id, at]) => (reach.estate || own.has(id) || under.has(at) ? [id] : []))),
    spaces: new Set(all.rows.filter((w) => w.kind === 'team' && ((w.scope !== null && led.has(w.scope)) || (w.program !== null && led.has(w.program)))).map((w) => w.id)),
  };
}

/** A person as the team's reader sees them: only the team's departments and spaces, and no number of theirs that is not the reader's to see. */
function personIn(t: Team, names: ReadonlySet<string>, x: PanePerson): PanePerson {
  const { spend, rep, seen, sent, said, asked, quiet, last, hold, counted, limit, cuts, ...who } = x;
  const at = { ...who, depts: x.depts.filter((d) => t.scopes.has(d)), spaces: Object.fromEntries(Object.entries(x.spaces).filter(([id]) => t.spaces.has(id))) };
  if (!t.open.has(x.id)) return { ...at, hidden: true, last: null, hold: Object.fromEntries(Object.keys(hold).map((id) => [id, [null, 0] as const])), spend: [], rep: [], seen: [], asked: [], limit: null, counted: 0, cuts: { space: {}, model: {}, job: {} } };
  const space: Record<string, number> = {};
  for (const [name, usd] of Object.entries(cuts.space)) {
    const k = names.has(name) || NOWHERE.has(name) ? name : ELSEWHERE;
    space[k] = (space[k] ?? 0) + usd;
  }
  return { ...at, last, hold, spend, rep, seen, ...(sent === undefined ? {} : { sent, said: said ?? 0 }), asked, ...(quiet ? { quiet } : {}), limit, counted, cuts: { ...cuts, space } };
}

/** Each day added up over some people; nothing at all where they have none. */
function daily(rows: readonly (readonly number[])[], days: number): readonly number[] {
  const all = Array.from({ length: days }, (_, i) => Math.round(sum(rows.map((r) => r[i] ?? 0)) * 100) / 100);
  return all.some(Boolean) ? all : [];
}

/** Whether these people are enough for one total of them; somebody invited, or gone and with nothing in it, hides nobody. */
const enough = (some: readonly PanePerson[]): boolean => some.filter((x) => !x.invited && (!x.left || used(x) > 0)).length >= TOGETHER;

/** What the whole page says, for the team alone. Every part of the model is named here, so a part added to the page reaches a team only on purpose. */
export function teamPane(m: PaneModel, t: Team, sprout: readonly PersonUse[], first: string): PaneModel {
  const full = m.people.filter((x) => t.people.has(x.id));
  const names = new Set(m.spaces.filter((w) => t.spaces.has(w.id)).map((w) => w.name));
  const folk = full.map((x) => personIn(t, names, x));
  const here = full.filter((x) => !x.away);
  const closed = here.filter((x) => !t.open.has(x.id));
  const together = enough(closed);
  const counted = together ? here : here.filter((x) => t.open.has(x.id));
  const has = new Set(folk.flatMap((x) => [...Object.keys(x.hold), ...x.gaps]));
  const tools = m.tools.filter((x) => has.has(x.id)).map(({ id, name, on }) => ({ id, name, on }));
  const departments = m.departments.filter((d) => t.scopes.has(d.id) && folk.some((x) => x.depts.includes(d.id))).map((d) => ({ id: d.id, name: d.name, ...(d.parent !== undefined && t.scopes.has(d.parent) ? { parent: d.parent } : {}) }));
  const teams = m.teams.filter((g) => here.some((x) => (g.id === NO_TEAM ? !x.teams.length : x.teams.includes(g.id))));
  const says = [...m.says, ...(folk.length ? [] : [`The hub was not told who works in ${t.name} yet, so nobody shows here.`])];
  if (closed.length) says.push(`What each person used shows only to them, their manager, and whoever an admin lets see it. ${together ? 'The rest of the team stands together, in one line.' : `The totals leave out ${closed.length === 1 ? 'one person' : `${closed.length} people`}: with so few, a total would say whose it is.`}`);

  let everybody: Everybody | undefined;
  if (closed.length) {
    const counts: Record<string, readonly [number, number]> = {};
    let left = false;
    for (const x of tools) {
      const shut = closed.filter((p) => p.hold[x.id]);
      const some = enough(shut);
      left ||= together && shut.length > 0 && !some;
      const uses = here.flatMap((p) => (p.hold[x.id] && (some || t.open.has(p.id)) ? [p.hold[x.id]!] : []));
      counts[x.id] = [sum(uses.map(([n]) => n ?? 0)), sum(uses.map(([, n]) => n))];
    }
    if (left) says.push('The calls of a tool that only one or two of them have are left out too.');
    const ids = new Set(counted.map((x) => x.id));
    const mine = sprout.filter((u) => u.has && ids.has(u.id));
    everybody = { asked: m.days.map((_, i) => sum(counted.map((x) => x.asked[i] ?? 0))), active: mine.filter((u) => u.last !== null && u.last >= first).length, week: mine.filter((u) => u.days > 0).length, ...(together ? {} : { few: true as const }), tools: counts };
  }
  const spend = together ? daily(closed.map((x) => x.spend), m.days.length) : [];
  const all: Cut = { [REST]: sum(spend) };
  const rest: Apart = { name: REST, people: closed.length, spend, rep: daily(closed.map((x) => x.rep), m.days.length), seen: daily(closed.map((x) => x.seen), m.days.length), cuts: { space: all, model: all, job: all } satisfies Record<CutId, Cut> };
  return {
    month: m.month,
    monthName: m.monthName,
    team: t.name,
    months: m.months,
    days: m.days,
    departments,
    teams,
    tools,
    spaces: m.spaces.filter((w) => t.spaces.has(w.id)),
    people: folk,
    apart: together ? [rest] : [],
    ...(m.computers ? { computers: {} } : {}),
    ...(m.runs === undefined ? {} : { runs: m.runs }),
    needs: m.needs,
    parts: [],
    changes: [],
    seats: {},
    whole: { money: [], use: [], fails: [], runs: [], changed: [] },
    answers: [],
    ...(everybody ? { everybody } : {}),
    gives: false,
    says,
  };
}

/** One person of the team: how they come into each of its spaces. What acts in their name, their addresses, and every act stay with the admins. */
export async function teamPersonSheet(ctx: AppContext, p: Principal, t: Team, id: string): Promise<Sheet> {
  if (!t.people.has(id)) throw notFound('user');
  const footprint = await adminFootprint(ctx.dbRead, p.orgId);
  const person = footprint.people.find((x) => x.id === id);
  if (!person) throw notFound('user');
  return { acts: [], groups: [], ways: waysInto({ ...footprint, workspaces: footprint.workspaces.filter((w) => t.spaces.has(w.id)) }, id, person.name) };
}
