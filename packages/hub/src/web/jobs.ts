/**
 * The job pages (VAN-3106). Your jobs, at /settings/jobs, holds each switch
 * a person has: their own on each personal job that names them, and each
 * workspace job in a space they own, with how it acts and its meter beside
 * it. Each space's own Jobs page is at /w/<slug>/jobs (VAN-3112): every job
 * that works there; its owner or a System admin holds each workspace job's
 * switch, and each personal job there that serves the reader shows with
 * their own. A System admin also sees each personal job there for every
 * other person it serves, and acts for that person. Jobs, at /admin/jobs,
 * is the admin's room (VAN-5048 point 4): every install by workspace, each
 * with its switch, Run now, last run, and spend, beside the stop on every
 * job in its space; installing a template and the rules that install by
 * kind; and spend by workspace, what people undid, and the models and cap
 * every job keeps to. A live template
 * installed in a space is no job (ORC-0067): it shows beside the jobs as
 * tools Sprout holds there, with the same owner's switch, and the admin
 * installs one from the tools tab of the Sprout room.
 */
import type { JobsData, AdminJobsData, SpaceJobsData } from './jobs-data.ts';
import { plural } from './library.ts';
import { lastKey } from '../jobs/last-run.ts';
import { pickable } from '../jobs/install.ts';
import { personalRow, toolRow, usd, workspaceRow, type JobRow, type JobStop, type ToolRow } from './job-card.ts';
import { MONEY_JOBS } from './money-paths.ts';
import type { MeteredInstall } from '../jobs/view.ts';
import { sumTriage, triageLines } from '../jobs/triage-meter.ts';

export interface JobsPage {
  readonly error?: string;
  readonly personal: readonly JobRow[];
  readonly spaces: readonly JobRow[];
  /** The live templates in spaces the reader owns: tools Sprout holds there. */
  readonly tools: readonly ToolRow[];
  readonly stops: readonly JobStop[];
}

const scaleOf = (d: { readonly installs: readonly { readonly meter: { readonly month: number } | null }[] }): number => Math.max(1, ...d.installs.map((i) => i.meter?.month ?? 0));

export function jobsPage(d: JobsData): JobsPage {
  const scale = scaleOf(d);
  const mine = d.installs.filter((i) => i.mode === 'personal' && i.people.some((x) => x.address === d.me));
  const owned = d.installs.filter((i) => i.mode === 'workspace' && d.owns.has(i.workspace));
  return {
    ...(d.error ? { error: d.error } : {}),
    personal: mine.map((i) => personalRow(i, d.me, d.me, d.catalog, scale, d.last.get(lastKey(i.id, d.me)))),
    spaces: owned.map((i) => workspaceRow(i, { holds: true, models: pickable(d.settings), catalog: d.catalog, scale, last: d.last.get(i.id) })),
    tools: d.installs.filter((i) => i.mode === 'live' && d.owns.has(i.workspace)).map((i) => toolRow(i, true)),
    stops: [...d.owns].filter((slug) => d.installs.some((i) => i.workspace === slug)).map((slug) => ({ slug, name: slug, stopped: d.stopped.has(slug) })),
  };
}

export interface SpaceJobsPage {
  readonly slug: string;
  readonly name: string;
  /** How many are on, and what they spent this month. */
  readonly summary: string;
  readonly error?: string;
  /** The reader owns the space or acts in the Jobs room: they hold its workspace jobs. */
  readonly holds: boolean;
  readonly admin: boolean;
  readonly space: readonly JobRow[];
  /** Its personal jobs that serve the reader. */
  readonly mine: readonly JobRow[];
  /** For whoever acts in the Jobs room: each personal job here for each other person it serves, one row per person. */
  readonly people: readonly JobRow[];
  /** Its live templates: tools Sprout holds for each person who belongs here. */
  readonly tools: readonly ToolRow[];
  readonly stop?: JobStop;
}

export function spaceJobsPage(d: SpaceJobsData, name: string): SpaceJobsPage {
  const scale = scaleOf(d);
  const space = d.installs.filter((i) => i.mode === 'workspace');
  const mine = d.installs.filter((i) => i.mode === 'personal' && i.people.some((x) => x.address === d.me));
  const people = d.admin ? d.installs.filter((i) => i.mode === 'personal').flatMap((i) => i.people.filter((x) => x.address !== d.me).map((x) => ({ i, x }))) : [];
  const tools = d.installs.filter((i) => i.mode === 'live');
  const jobs = space.length + mine.length + people.length;
  const on = space.filter((i) => i.on).length + mine.filter((i) => i.people.some((x) => x.address === d.me && x.on)).length + people.filter(({ x }) => x.on).length;
  const spent = d.installs.reduce((s, i) => s + (i.meter?.month ?? 0), 0);
  return {
    slug: d.slug,
    name,
    summary: `${jobs ? `${on} of ${plural(jobs, 'job')} on${d.catalog ? `; ${usd(spent)} spent this month` : ''}.` : 'No job works here yet.'}${tools.length ? ` ${tools.filter((i) => i.on).length} of ${plural(tools.length, 'tool template')} on for Sprout.` : ''}`,
    ...(d.error ? { error: d.error } : {}),
    holds: d.holds,
    admin: d.admin,
    space: space.map((i) => workspaceRow(i, { holds: d.holds, models: d.models, catalog: d.catalog, scale, last: d.last.get(i.id) })),
    mine: mine.map((i) => personalRow(i, d.me, d.me, d.catalog, scale, d.last.get(lastKey(i.id, d.me)))),
    people: people.map(({ i, x }) => personalRow(i, x.address, d.me, d.catalog, scale, d.last.get(lastKey(i.id, x.address)))),
    tools: tools.map((i) => toolRow(i, d.holds)),
    ...(d.holds && (space.length || tools.length) ? { stop: { slug: d.slug, name, stopped: d.stopped } } : {}),
  };
}

/** What the admin may install: nothing while the runtime runs no job template, or the templates and the workspaces to install into. */
export type JobOffer =
  | { readonly kind: 'none' }
  | { readonly kind: 'offer'; readonly templates: readonly { readonly name: string; readonly title: string; readonly mode: string; readonly fits: readonly string[] }[]; readonly targets: readonly { readonly slug: string; readonly name: string }[]; readonly into?: string };

/** A share of a whole, as a bar and its words. */
export interface Share {
  readonly name: string;
  readonly text: string;
  readonly pct: number;
}

/** The Jobs room's tabs (VAN-5048 point 4): every install with its switch, Run now, and last run; installing and the rules; spend and limits. */
export const JOBS_TABS = ['installs', 'add', 'spend'] as const;
export type JobsTab = (typeof JOBS_TABS)[number];

/** The jobs in one workspace, with the stop on every job there. */
export interface JobsGroup {
  readonly slug: string;
  readonly name: string;
  readonly rows: readonly JobRow[];
  readonly stop: JobStop;
}

export interface AdminJobsPage {
  readonly tab: JobsTab;
  readonly tabs: readonly { readonly label: string; readonly href: string; readonly current: boolean }[];
  readonly summary: string;
  readonly error?: string;
  /** Every install, by workspace; each row holds its switch, Run now, last run, meter, and Remove. */
  readonly installs?: { readonly groups: readonly JobsGroup[] };
  readonly add?: {
    readonly offer: JobOffer;
    readonly rules: readonly JobsRule[];
  };
  readonly spend?: {
    /** How each triage template judged across every space this month, the most overruled first (VAN-3210). */
    readonly judging: readonly (Share & { readonly line: string })[];
    /** Each template's moves for people, the most undone first (VAN-5022). */
    readonly acts: readonly (Share & { readonly line: string })[];
    readonly byWorkspace: readonly Share[];
    readonly models: string;
    /** The model the estate names as its strongest, or empty. */
    readonly strongest: string;
    readonly cap: number | null;
  };
}

/** A rule as the admin reads and changes it: what it gives each install it made, and how many spaces set their own (VAN-3210). */
export interface JobsRule {
  readonly id: string;
  readonly template: string;
  readonly fit: string;
  readonly since: string;
  readonly acts: 'suggest' | 'do';
  readonly guidance: string;
  /** For a triage template: how its installs weigh a request from outside the space's team. */
  readonly outside?: 'strict' | 'open';
  /** Each install it makes is turned on as it is made. */
  readonly on: boolean;
  /** The spaces that set their own value of a setting, and which. */
  readonly differs: readonly string[];
}

/** A kind of space, in words. */
const fitWords = (f: string): string => (f === 'personal' ? 'every personal space' : f === 'team' ? 'every team space' : f === 'program' ? "every program's space" : f.startsWith('program:') ? `program ${f.slice(8)}'s spaces` : f.startsWith('scope:') ? `${f.slice(6)}'s spaces` : `workspace ${f.slice(10)}`);

const pctOf = (n: number, of: number): number => Math.round((n / Math.max(1, of)) * 1000) / 10;

const TAB_WORDS: Readonly<Record<JobsTab, string>> = { installs: 'Installs', add: 'Install and rules', spend: 'Spend and limits' };

export const jobsHref = (tab: JobsTab, into?: string): string => `/admin/jobs${tab === 'installs' && !into ? '' : `?tab=${tab}`}${into ? `&workspace=${encodeURIComponent(into)}` : ''}`;

/** The room's tabs, and beside them what jobs cost, a page of its own (VAN-5048). */
export const jobsTabs = (on: JobsTab | 'cost', installs?: number): AdminJobsPage['tabs'] => [
  ...JOBS_TABS.map((id) => ({ label: id === 'installs' && installs !== undefined ? `${TAB_WORDS[id]} ${installs}` : TAB_WORDS[id], href: jobsHref(id), current: id === on })),
  { label: 'What jobs cost', href: MONEY_JOBS, current: on === 'cost' },
];

/** One install as the admin's rows: a workspace job once, a personal job once for each person it serves; the first carries Remove and, for a personal job, how it acts and its budget. */
function rowsOf(i: MeteredInstall, d: AdminJobsData, scale: number): JobRow[] {
  const models = pickable(d.settings);
  const rows = i.mode === 'workspace' ? [workspaceRow(i, { holds: true, models, catalog: d.catalog, scale, last: d.last.get(i.id) })] : i.people.map((x, n) => personalRow(i, x.address, d.me, d.catalog, scale, d.last.get(lastKey(i.id, x.address)), n === 0 ? models : undefined));
  const all = i.mode === 'personal' && i.people.length > 1 ? `, for all ${i.people.length} people it serves` : '';
  return rows.map((r, n) => (n === 0 ? { ...r, remove: { url: `/api/v1/installs/${encodeURIComponent(i.id)}`, confirm: `Remove ${i.template} from ${i.workspace}${all}? It fires no more.` } } : r));
}

export function adminJobsPage(d: AdminJobsData, tab: JobsTab = 'installs', into?: string): AdminJobsPage {
  const scale = scaleOf(d);
  const total = d.installs.reduce((s, i) => s + (i.meter?.month ?? 0), 0);
  const failed = d.installs.reduce((s, i) => s + (i.meter?.failed ?? 0), 0);
  const t = d.templates.filter((x) => x.mode !== 'live');
  const byWorkspace = [...d.installs.reduce((acc, i) => acc.set(i.workspace, (acc.get(i.workspace) ?? 0) + (i.meter?.month ?? 0)), new Map<string, number>())].sort((a, b) => b[1] - a[1]);
  const names = new Map(d.targets.map((w) => [w.slug, w.name]));
  const spaces = [...new Set(d.installs.map((i) => i.workspace))].sort((a, b) => (names.get(a) ?? a).localeCompare(names.get(b) ?? b));
  const on = d.installs.filter((i) => (i.mode === 'workspace' ? i.on : i.people.some((x) => x.on))).length;
  return {
    tab,
    tabs: jobsTabs(tab, d.installs.length),
    summary: `${on} of ${plural(d.installs.length, 'install')} on.${d.catalog ? ` ${usd(total)} spent this month${d.settings.cap !== null ? ` of a ${usd(d.settings.cap)} cap` : ''}${failed ? `; ${plural(failed, 'run')} failed` : ''}.` : ' No catalog to meter spend.'}`,
    ...(d.error ? { error: d.error } : {}),
    ...(tab === 'installs'
      ? {
          installs: {
            groups: spaces.map((slug) => ({
              slug,
              name: names.get(slug) ?? slug,
              rows: d.installs.filter((i) => i.workspace === slug).flatMap((i) => rowsOf(i, d, scale)),
              stop: { slug, name: `Every job in ${names.get(slug) ?? slug}`, stopped: d.stopped.has(slug) },
            })),
          },
        }
      : {}),
    ...(tab === 'add'
      ? {
          add: {
            offer: !t.length ? { kind: 'none' } : { kind: 'offer', templates: t.map((x) => ({ name: x.name, title: x.title, mode: x.mode, fits: x.fits })), targets: d.targets, ...(into ? { into } : {}) },
            rules: d.rules.map((r) => {
              const made = d.installs.filter((i) => i.rule === r.id);
              const triage = (r.settings.trigger?.on ?? made[0]?.trigger.on) === 'triage';
              return { id: r.id, template: r.template, fit: fitWords(r.fit), since: r.madeAt.slice(0, 10), on: r.on, acts: r.settings.acts ?? 'suggest', guidance: r.settings.guidance ?? '', ...(triage ? { outside: r.settings.outside ?? 'strict' } : {}), differs: made.filter((i) => i.differs.length).map((i) => `${names.get(i.workspace) ?? i.workspace}: its own ${i.differs.join(', ')}`) };
            }),
          },
        }
      : {}),
    ...(tab === 'spend'
      ? {
          spend: {
            judging: judgingOf(d.installs),
            acts: [...d.acts]
              .sort((a, b) => b[1].undone / Math.max(1, b[1].moved) - a[1].undone / Math.max(1, a[1].moved))
              .map(([template, c]) => ({ name: template, line: `${plural(c.moved, 'move')} for people: ${c.undone} undone (${Math.round(pctOf(c.undone, c.moved))}%), ${c.dismissed} dismissed, ${c.moved - c.undone - c.dismissed} left as they are.`, text: `${Math.round(pctOf(c.undone, c.moved))}%`, pct: pctOf(c.undone, c.moved) })),
            byWorkspace: byWorkspace.map(([slug, spent]) => ({ name: names.get(slug) ?? slug, text: usd(spent), pct: pctOf(spent, byWorkspace[0]![1]) })),
            models: d.settings.models.join(', '),
            strongest: d.settings.strongest ?? '',
            cap: d.settings.cap,
          },
        }
      : {}),
  };
}

/** Each triage template's counts added up across every space, the most overruled first: the share of its verdicts a person overruled is how well it judges. */
function judgingOf(installs: readonly MeteredInstall[]): (Share & { readonly line: string })[] {
  const by = new Map<string, MeteredInstall[]>();
  for (const i of installs) if (i.triage) by.set(i.template, [...(by.get(i.template) ?? []), i]);
  return [...by]
    .map(([template, all]) => {
      const t = sumTriage(all.map((i) => i.triage!));
      return { name: template, line: [`In ${plural(all.length, 'space')}.`, ...triageLines(t).map((l) => `${l}.`)].join(' '), text: `${Math.round(pctOf(t.overruled, t.weighed))}%`, pct: pctOf(t.overruled, t.weighed) };
    })
    .sort((a, b) => b.pct - a.pct);
}
