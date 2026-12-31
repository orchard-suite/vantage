/**
 * The jobs that already do what a request asks (VAN-3155 point 20): one of
 * the sources of what answers a request, held against its words by the same
 * rule as the help pages. A match says what the job does and where it
 * stands for one person: on for them, theirs to turn on, someone else's to
 * turn on, or offered and not installed. It reads only the spaces that
 * person opens and the jobs that name them, and it carries no setting, no
 * spend, no run, and nobody else a job names.
 *
 * On a request that was filed, the person is its first asker, so everyone
 * who weighs it reads the same matches, and whoever may turn the job on for
 * the asker gets that one act.
 */
import { isAgent, type Principal } from '../auth/principal.ts';
import { accessibleWorkspaces, isWorkspaceOwner, ownWorkspaces, type AccessibleWorkspace } from '../authz.ts';
import type { AppContext } from '../context.ts';
import { asPerson } from '../files/as-person.ts';
import { can } from '../roles.ts';
import { treeOf } from '../steering/rules.ts';
import type { Found } from '../tracking/access.ts';
import { closest, telling } from '../tracking/closest.ts';
import type { MoveOption } from '../tracking/gate.ts';
import { stemsOf } from '../tracking/help-pages.ts';
import { templateFits } from './fit.ts';
import { INSTALLS, installsOfTemplates, isOn, type Install } from './install.ts';
import { shippedJob } from './shipped.ts';
import { jobTemplates, type JobTemplate } from './templates.ts';

/** The state a request goes to once a job answers it. */
export const REQUEST_DONE = 'resolved';
/** Where a person holds the switch of each job that serves them. */
export const YOUR_JOBS = '/settings/jobs';
/** Where a space's jobs are. */
export const spaceJobs = (slug: string): string => `/w/${encodeURIComponent(slug)}/jobs`;

/** Where a job stands for one person: on, theirs to turn on, someone else's to turn on, or offered and not installed. */
export type Standing = 'on' | 'yours' | 'others' | 'offered';

/** A job that does what was asked, as its reader may know it. */
export interface JobMatch {
  /** The template's name. */
  readonly name: string;
  readonly title: string;
  /** What it does, in a few words. */
  readonly does: string;
  readonly stands: Standing;
  /** The same, as a sentence. */
  readonly says: string;
  /** Where its reader finds it. */
  readonly href?: string;
}

/** A match for the person who asks, with their own switch when they hold it. */
export interface JobAnswer extends JobMatch {
  readonly install?: string;
}

/** A match on a filed request, with the one act that turns the job on for its asker, for a person who may. */
export interface JobForAsker extends JobMatch {
  readonly turnOn?: { readonly api: string; readonly body: Readonly<Record<string, unknown>> };
}

/** What was asked, as its writer has it. */
export interface Words {
  readonly title: string;
  readonly body: string;
}

/** One job where it stands for a person: in a space of theirs, installed there or not. */
interface Place {
  readonly template: JobTemplate;
  readonly does: string;
  readonly stands: Standing;
  readonly ws?: AccessibleWorkspace;
  readonly install?: Install;
  /** Its space's owner stopped every job there. */
  readonly stopped: boolean;
}

/** The most jobs shown. */
const MOST = 3;
/** The start of a long body says what it asks. */
const BODY_CHARS = 4000;
/** What a way people ask for a job counts beside what the job does. */
const ASKED = 0.8;

/** The jobs that do what was asked, the closest first. One that says nothing of what it does is never found. */
async function doing(ctx: AppContext, who: Principal, w: Words): Promise<{ readonly template: JobTemplate; readonly does: string }[]> {
  const jobs = (await jobTemplates(ctx, who)).flatMap((template) => (template.mode !== 'live' && template.does ? [{ template, does: template.does }] : []));
  if (!jobs.length) return [];
  const [title, body, ...said] = await stemsOf(ctx.dbRead, [w.title, w.body.slice(0, BODY_CHARS), ...jobs.flatMap((j) => [j.does, j.template.title, shippedJob(j.template.name)?.asks ?? ''])]);
  if (!telling([...title!, ...body!]).length) return [];
  // What it does comes first, as a job's name: "goals" alone would answer any request that says the word.
  const from = jobs.map((it, i) => ({ it, says: [{ stems: said[i * 3]!, counts: 1 }, { stems: said[i * 3 + 1]!, counts: 1 }, { stems: said[i * 3 + 2]!, counts: ASKED }] }));
  return closest({ title: title!, body: body! }, from, MOST);
}

const holdsSwitch = (p: Principal, ws: Pick<AccessibleWorkspace, 'owner_user_id'>): boolean => isWorkspaceOwner(p, ws) || can(p, 'jobs', 'act');

/** Where each job that does what was asked stands for one person who asks at a space's door. */
async function placesFor(ctx: AppContext, who: Principal, door: string, w: Words): Promise<Place[]> {
  const jobs = await doing(ctx, who, w);
  if (!jobs.length) return [];
  const [spaces, installs, tree, holds] = await Promise.all([
    ownWorkspaces(ctx.db, who).then((all) => all.filter((x) => x.area_of === null)),
    installsOfTemplates(ctx.db, who.orgId, jobs.map((j) => j.template.name)),
    treeOf(ctx.db, who.orgId),
    ctx.db.query<{ workspace_id: string }>('select workspace_id from job_holds where org_id = $1', [who.orgId]),
  ]);
  const opens = new Map(spaces.map((x) => [x.id, x]));
  const held = new Set(holds.map((h) => h.workspace_id));
  // The space they ask in first, then their own, then the others they open.
  const near = (x: AccessibleWorkspace): number => (x.id === door ? 0 : x.owner_user_id === who.userId ? 1 : 2);
  const order = [...spaces].sort((a, b) => near(a) - near(b));
  return jobs.flatMap(({ template, does }): Place[] => {
    const personal = template.mode === 'personal';
    const names = (i: Install): boolean => i.people.some((x) => x.user === who.userId);
    const there = installs.filter((i) => i.template === template.name && !i.removedAt && (opens.has(i.workspaceId) || names(i)));
    const at = (i: Install): Place => {
      const ws = opens.get(i.workspaceId);
      const stopped = held.has(i.workspaceId);
      const mine = personal ? names(i) : ws !== undefined && holdsSwitch(who, ws);
      const stands: Standing = stopped ? 'others' : isOn(i, who.userId) ? 'on' : mine ? 'yours' : 'others';
      return { template, does, stands, ...(ws ? { ws } : {}), install: i, stopped };
    };
    // On where they ask, or for them; then a switch of their own; then on in another space of theirs; then someone else's switch.
    const rank = (x: Place): number => (x.stands === 'on' ? (personal || x.ws?.id === door ? 0 : 2) : x.stands === 'yours' ? 1 : 3);
    const place = (x: Place): number => (x.ws ? near(x.ws) : 3);
    const best = there.map(at).sort((a, b) => rank(a) - rank(b) || place(a) - place(b))[0];
    if (best) return [best];
    const fits = order.filter((x) => templateFits(template.fits, x, tree));
    // A person's job lives in their own space where it may; a space's job goes where they ask, or to a team space of theirs.
    const own = personal ? fits.find((x) => x.kind === 'personal' && x.owner_user_id === who.userId) : undefined;
    const ws = own ?? fits.find((x) => x.kind !== 'personal');
    return ws ? [{ template, does, stands: 'offered', ws, stopped: false }] : [];
  });
}

/** A space as the words name it: by its name to a reader who opens it, else only as theirs. */
const spaceWords = (name: string | undefined, you: boolean): string => name ?? (you ? 'a space of yours' : 'a space of theirs');

/** Where a job stands, in one sentence, to the person it is about or to someone who weighs their request. */
function standsText(x: Place, you: boolean, name: string | undefined): string {
  const personal = x.template.mode === 'personal';
  const [them, whose] = you ? ['you', 'yours'] : ['them', 'theirs'];
  const space = spaceWords(name, you);
  if (x.stopped) return `Installed, but the owner of ${space} stopped every job there.`;
  switch (x.stands) {
    case 'on':
      return personal ? `On for ${them} now.` : `On in ${space} now.`;
    case 'yours':
      return personal ? `Off, and ${whose} to turn on.` : `Off in ${space}, and ${whose} to turn on.`;
    case 'others':
      return personal ? `Off for ${them}. An admin turns it on.` : `Off in ${space}. Its owner or an admin turns it on.`;
    case 'offered':
      return personal ? `Not installed for ${them}. An admin adds it.` : `Not installed in ${space}. An admin adds it.`;
  }
}

const matchOf = (x: Place): Pick<JobMatch, 'name' | 'title' | 'does' | 'stands'> => ({ name: x.template.name, title: x.template.title, does: x.does, stands: x.stands });

/** The page that has the job, for a person: their own jobs, or its space's. Nothing for one not installed. */
function whereOf(x: Place): string | undefined {
  if (!x.install) return undefined;
  if (x.template.mode === 'personal') return x.stands === 'on' || x.stands === 'yours' ? YOUR_JOBS : undefined;
  return x.ws ? spaceJobs(x.ws.slug) : undefined;
}

/** The jobs that do what a person means to ask, as they stand for that person. */
export async function jobAnswers(ctx: AppContext, p: Principal, door: { readonly id: string }, w: Words): Promise<JobAnswer[]> {
  if (p.module) return [];
  return (await placesFor(ctx, p, door.id, w)).map((x) => {
    const href = whereOf(x);
    return { ...matchOf(x), says: standsText(x, true, x.ws?.name), ...(href ? { href } : {}), ...(x.stands === 'yours' && x.install ? { install: x.install.id } : {}) };
  });
}

/** The act that turns a job on for a request's asker, where its reader holds the switch, or may install it. */
function turnOnOf(x: Place, p: Principal, request: string): JobForAsker['turnOn'] {
  if (x.stopped || x.stands === 'on') return undefined;
  const admin = can(p, 'jobs', 'act');
  if (!x.install) return admin && x.ws ? { api: `/api/v1/${INSTALLS}`, body: { workspace: x.ws.slug, template: x.template.name, request, on: true } } : undefined;
  // A person's job is turned on for them by an admin alone, and a job in a space they lost names no place to find it.
  const may = x.template.mode === 'personal' ? admin && x.ws !== undefined : x.ws !== undefined && holdsSwitch(p, x.ws);
  return may ? { api: `/api/v1/${INSTALLS}/${encodeURIComponent(x.install.id)}/switch`, body: { on: true, request } } : undefined;
}

/** The jobs that do what an open request asks, as they stand for its first asker, for whoever reads the whole request. `moves` are the ones open to the reader. */
export async function jobsForAsker(ctx: AppContext, p: Principal, f: Found, body: string, moves: readonly Pick<MoveOption, 'to'>[]): Promise<JobForAsker[]> {
  const { item } = f;
  if (p.module || f.publicly || !item.askerId || item.class === 'done' || item.class === 'parked') return [];
  const you = item.askerId === p.userId;
  const who = you ? p : await asPerson(ctx.db, item.orgId, item.askerId);
  if (!who) return [];
  const places = await placesFor(ctx, who, item.workspaceId, { title: item.title, body });
  if (!places.length) return [];
  // A space's name is said only to a reader who opens it.
  const opens = you ? undefined : new Set((await accessibleWorkspaces(ctx.db, p)).map((w) => w.id));
  const named = (x: Place): string | undefined => (x.ws && (!opens || opens.has(x.ws.id)) ? x.ws.name : undefined);
  const acts = !isAgent(p) && !f.locked && moves.some((m) => m.to === REQUEST_DONE);
  return places.map((x) => {
    const turnOn = acts ? turnOnOf(x, p, item.key) : undefined;
    const href = you ? whereOf(x) : x.template.mode === 'workspace' && named(x) ? whereOf(x) : undefined;
    return { ...matchOf(x), says: standsText(x, you, named(x)), ...(href ? { href } : {}), ...(turnOn ? { turnOn } : {}) };
  });
}

/** A match in one line, as an agent reads it; with `site`, the hub's address, where its reader finds it. */
export const matchLine = (m: JobMatch, site?: string): string => `${m.does} (the ${m.title} job): ${m.says}${site && m.href ? ` ${site}${m.href}` : ''}`;
