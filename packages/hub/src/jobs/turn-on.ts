/**
 * The one act that answers a request with a job (VAN-3155 point 20): the
 * job is turned on for whoever asked, and the request is resolved with a
 * public note that says what is on and where to find it. Both happen or
 * neither does: a request that cannot move leaves the job as it was. The
 * powers are the ones the switch and the install ask for anyway.
 */
import type { Principal } from '../auth/principal.ts';
import type { WorkspaceRow } from '../authz.ts';
import type { AppContext } from '../context.ts';
import { badRequest, conflict, forbidden } from '../http.ts';
import { can } from '../roles.ts';
import { approveFirst } from '../templates/store.ts';
import type { Found } from '../tracking/access.ts';
import { askersOf } from '../tracking/asker-shape.ts';
import { membersOf, openMoves } from '../tracking/gate.ts';
import { isOpen } from '../tracking/request-types.ts';
import { move } from '../tracking/write.ts';
import { REQUEST_DONE, spaceJobs, YOUR_JOBS } from './answers.ts';
import { appendInstall, heldWorkspace, isOn, type Install } from './install.ts';
import { forChange, installInto, liveWorkspace, opens, removeInstall, requestOf, requireAdmin, switchInstall, templateOf, type InstallInput } from './install-write.ts';
import { jobTemplate, type JobTemplate } from './templates.ts';
import { visibleInstall } from './view.ts';

/** The people a job may be turned on for: everyone who asked and opens its space, the first asker always among them. */
interface Served {
  readonly people: readonly { readonly id: string; readonly address: string }[];
  /** Nobody who asked is left out. */
  readonly all: boolean;
}

/** The request as its caller may resolve it now, refused before any job is touched. */
async function toResolve(ctx: AppContext, p: Principal, key: string): Promise<Found> {
  const f = await requestOf(ctx, p, key);
  const open = openMoves(f.kind.definition, f.item, f.caller, await membersOf(ctx.db, p.orgId, f.kind.definition));
  if (!open.some((m) => m.to === REQUEST_DONE)) throw conflict(`${f.item.key} cannot be ${REQUEST_DONE} by you from where it stands`);
  return f;
}

async function servedIn(ctx: AppContext, ws: WorkspaceRow, f: Found): Promise<Served> {
  if (await heldWorkspace(ctx.db, ws.id)) throw conflict(`${ws.slug} stopped its jobs, so one turned on there would not run; let them run again first`);
  const asked = askersOf(f.item);
  const rows = await ctx.db.query<{ id: string; address: string }>('select id, lower(email) as address from users where org_id = $1 and id = any($2::text[]) and disabled_at is null and email is not null', [ws.org_id, asked]);
  const people: { id: string; address: string }[] = [];
  for (const r of rows) if (await opens(ctx, ws, r.id)) people.push(r);
  if (!people.some((x) => x.id === asked[0])) throw badRequest(`whoever asked for ${f.item.key} does not open ${ws.slug}, so a job there would do nothing for them`);
  return { people, all: people.length === asked.length };
}

/**
 * What the asker reads. Everyone who may file here can read an open
 * request, so a space is named only where each of them opens it or the
 * request is its askers' alone.
 */
function noteOf(ctx: AppContext, f: Found, ws: WorkspaceRow, i: Install, t: Pick<JobTemplate, 'title' | 'does'> | undefined, served: Served): string {
  const site = ctx.config.PUBLIC_URL;
  const personal = i.mode === 'personal';
  const told = ws.id === f.item.workspaceId || (served.all && !isOpen(f.kind.definition, f.item));
  const where = personal ? `See it, or turn it off, in [Your jobs](${site}${YOUR_JOBS}).` : told ? `See it on [the Jobs page of ${ws.name}](${site}${spaceJobs(ws.slug)}).` : 'See it on the Jobs page of your space.';
  const name = t?.title ?? i.template;
  return [
    `A job already does this, and it is on ${served.all ? (personal ? 'for you ' : '') : 'for the first person who asked '}now: ${name}.${t?.does ? ` ${t.does}.` : ''}`,
    where,
    ...(served.all ? [] : [`If you asked too, ask here for the ${name} job by its name.`]),
  ].join(' ');
}

const resolve = async (ctx: AppContext, p: Principal, f: Found, ws: WorkspaceRow, i: Install, t: JobTemplate | undefined, served: Served): Promise<void> => {
  await move(ctx, p, f.item.key, { to: REQUEST_DONE, note: noteOf(ctx, f, ws, i, t, served), audience: 'public' }, undefined);
  ctx.log.info('jobs.request.on', { install: i.id, request: f.item.key, people: i.mode === 'personal' ? served.people.length : 0 });
};

/** Turns an installed job on for whoever asked, naming them first where a personal job does not, and resolves the request. */
export async function switchFor(ctx: AppContext, p: Principal, id: string, request: string): Promise<Install> {
  const found = await visibleInstall(ctx, p, id);
  const f = await toResolve(ctx, p, request);
  const personal = found.mode === 'personal';
  if (personal && !can(p, 'jobs', 'act')) throw forbidden('only whoever acts in the Jobs room turns a personal job on for someone else');
  const { ws } = await forChange(ctx.db, p.orgId, id);
  const served = await servedIn(ctx, ws, f);
  const names = served.people.map((x) => x.id);
  const added = personal ? names.filter((u) => !found.people.some((x) => x.user === u)) : [];
  const renamed = (add: readonly string[], remove: readonly string[]): Promise<Install> => ctx.db.transaction(async (tx) => appendInstall(tx, p.orgId, id, (await forChange(tx, p.orgId, id)).install, { type: 'named', add, remove }, p));
  if (added.length) await renamed(added, []);
  // What this act turned on, so a request that does not move puts back that alone.
  const off = personal ? served.people.filter((x) => !isOn(found, x.id)) : [];
  let now = found;
  try {
    if (!personal) now = await switchInstall(ctx, p, id, true);
    for (const x of off) now = await switchInstall(ctx, p, id, true, x.address);
    await resolve(ctx, p, f, ws, now, await jobTemplate(ctx, p, found.template), served);
  } catch (err) {
    if (!personal && !isOn(found)) await switchInstall(ctx, p, id, false);
    for (const x of off) if (!added.includes(x.id)) await switchInstall(ctx, p, id, false, x.address);
    if (added.length) await renamed([], added);
    throw err;
  }
  return now;
}

/** Installs a job where it is not, turns it on for whoever asked, and resolves the request. */
export async function installFor(ctx: AppContext, p: Principal, input: InstallInput): Promise<Install> {
  requireAdmin(p);
  if (!input.request) throw badRequest('on turns the job on for whoever asked, so it goes with request; without one, install it and switch it on');
  const f = await toResolve(ctx, p, input.request);
  const ws = await liveWorkspace(ctx, p.orgId, input.workspace);
  const template = await templateOf(ctx, p, input.template);
  const served = await servedIn(ctx, ws, f);
  const personal = template.mode === 'personal';
  const people = personal ? [...new Set([...(input.people ?? []), ...served.people.map((x) => x.address)])] : input.people;
  const made = await installInto(ctx, p, ws, template, { ...input, people }, { request: f.item.key });
  let now = made;
  try {
    if (!personal) now = await switchInstall(ctx, p, made.id, true);
    else for (const x of served.people) now = await switchInstall(ctx, p, made.id, true, x.address);
    await resolve(ctx, p, f, ws, now, template, served);
  } catch (err) {
    await removeInstall(ctx, p, made.id);
    throw err;
  }
  await approveFirst(ctx, p, template.name);
  return now;
}
