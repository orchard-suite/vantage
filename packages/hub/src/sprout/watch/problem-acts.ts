/**
 * What an admin does about a problem (VAN-5021 point 19): go back to the
 * version it worked with, turn the app off for now, say that someone is on
 * it, or hand it to the team that owns the app as a request with its
 * numbers on it. Who it failed for is never in what is handed on.
 */
import type { AppContext } from '../../context.ts';
import type { Principal } from '../../auth/principal.ts';
import { audit } from '../../audit.ts';
import { memberWorkspaces } from '../../authz.ts';
import { dayOf } from '../../day.ts';
import type { Db } from '../../db/db.ts';
import { conflict, notFound } from '../../http.ts';
import { switches, setSwitch } from '../../live/switches.ts';
import { agentTemplates } from '../../templates/store.ts';
import { put } from '../../tracking/write.ts';
import { patchSproutSettings } from '../settings-patch.ts';
import { WEB_APP } from './act-name.ts';
import { actDays, problemOf, type Problem } from './problems.ts';
import { goBack } from './trials-act.ts';
import { trialsPast, type Trial } from './trials.ts';

async function openOne(ctx: AppContext, p: Principal, id: string): Promise<Problem> {
  const it = await problemOf(ctx.db, p.orgId, id);
  if (!it) throw notFound('that problem');
  if (it.state === 'closed') throw conflict('That one works again, so there is nothing to do about it.');
  return it;
}

const told = (ctx: AppContext, p: Principal, what: string, it: Problem, details: Record<string, unknown> = {}): Promise<void> => audit(ctx.db, ctx.log, { orgId: p.orgId, who: p.userId, what, surface: p.surface, target: `sprout/${it.app}`, details: { problem: it.id, kind: it.kind, acts: it.acts, ...details } });

/** The version a problem began with, as everyone was given it, while the one before it is kept to go back to. */
export async function givenWith(db: Db, orgId: string, it: Pick<Problem, 'app' | 'version' | 'before'>): Promise<Trial | undefined> {
  if (it.before === null) return undefined;
  const last = (await trialsPast(db, orgId)).find((t) => t.kind === 'tools' && t.name === it.app && t.state === 'given');
  return last?.was.copy?.version === it.before && last.new.copy?.version === it.version ? last : undefined;
}

export async function backFrom(ctx: AppContext, p: Principal, id: string): Promise<void> {
  const it = await openOne(ctx, p, id);
  const t = await givenWith(ctx.db, p.orgId, it);
  if (!t) throw conflict('The version before this one is not kept, so there is nothing to go back to.');
  await goBack(ctx, p, t.id);
}

/** Turns the app off in Sprout for everyone; the web and people's own tools each have a switch, and any other app its rule. */
export async function turnOff(ctx: AppContext, p: Principal, id: string): Promise<void> {
  const it = await openOne(ctx, p, id);
  if (it.app === WEB_APP) await patchSproutSettings(ctx, p, { 'web.on': false });
  else if ((await switches(ctx.db, p.orgId)).some((s) => s.template === it.app && s.on)) await setSwitch(ctx, p, it.app, { on: false });
  else throw conflict('It is not an app the hub turns on or off.');
}

export async function sayState(ctx: AppContext, p: Principal, id: string, state: 'open' | 'fixing'): Promise<void> {
  const it = await openOne(ctx, p, id);
  await ctx.db.query("update sprout_problems set state = $3 where org_id = $1 and id = $2 and state <> 'closed'", [p.orgId, id, state]);
  await told(ctx, p, 'sprout.problem.state', it, { before: it.state, after: state });
}

/** A team's list of requests, which takes a problem to whoever owns the app. */
export interface Door {
  readonly kind: string;
  readonly name: string;
}

/** The request lists of the spaces a person belongs to, the app owner's own first where its template names one. */
export async function doorsFor(db: Db, p: Principal, app: string): Promise<Door[]> {
  const spaces = await memberWorkspaces(db, p);
  const [kinds, template] = await Promise.all([
    db.query<{ address: string; name: string }>("select k.address, w.name from item_kinds k join workspaces w on w.id = k.workspace_id where k.org_id = $1 and k.root = 'request' and w.disabled_at is null and not w.read_only and w.id = any($2::text[]) order by w.name", [p.orgId, spaces.map((w) => w.id)]),
    agentTemplates(db, p.orgId).then((all) => all.find((t) => t.name === app)),
  ]);
  const owner = template?.now?.facts.owner.toLowerCase() ?? '';
  return kinds.map((k) => ({ kind: k.address, name: k.name })).sort((a, b) => Number(b.name.toLowerCase() === owner) - Number(a.name.toLowerCase() === owner));
}

/** Files the problem as one request, with its numbers and what it answered, and nobody's name. */
export async function sendToOwner(ctx: AppContext, p: Principal, id: string, o: { readonly kind: string; readonly title: string; readonly says: string; readonly link: string }): Promise<string> {
  const it = await openOne(ctx, p, id);
  if (!(await doorsFor(ctx.db, p, it.app)).some((d) => d.kind === o.kind)) throw notFound('that list of requests');
  const week = await actDays(ctx.db, p.orgId, it, dayOf(new Date(Date.now() - 6 * 86_400_000)));
  const codes = await ctx.db.query<{ code: string | null; n: number }>('select code, count(*)::int as n from sprout_tool_fails where org_id = $1 and app = $2 and kind = $3 and act = any($4::text[]) and at >= $5 group by code order by count(*) desc limit 4', [p.orgId, it.app, it.kind, it.acts, it.beganAt]);
  const [calls, fails] = [week.reduce((n, d) => n + d.calls, 0), week.reduce((n, d) => n + d.fails, 0)];
  const body = [
    o.says,
    `In the last 7 days ${fails} of ${calls} calls failed. It began ${dayOf(it.beganAt)}${it.version ? `, on version ${it.version}` : ''}.`,
    ...(it.acts.length > 1 ? [`What fails:\n${it.acts.map((a) => `- ${a}`).join('\n')}`] : []),
    ...(codes.length ? [`What came back:\n${codes.map((c) => `- ${c.code || 'no answer'}: ${c.n}`).join('\n')}`] : []),
    `The numbers, day by day: [Failures](${o.link})`,
  ].join('\n\n');
  const a = await put(ctx, p, { kind: o.kind, title: o.title, body, byHub: true }, `sprout-problem-${it.id}`);
  await sayState(ctx, p, id, 'fixing');
  await told(ctx, p, 'sprout.problem.sent', it, { item: a.key });
  return a.key;
}
