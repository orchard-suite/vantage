/**
 * The job pages (VAN-3106). Your jobs, at /settings/jobs, holds each switch
 * a person has: their own on each personal job that names them, and each
 * workspace job in a space they own, with how it acts and its meter beside
 * it. Each space's own Jobs page is at /w/<slug>/jobs (VAN-3112): every job
 * that works there; its owner or an org admin holds each workspace job's
 * switch, and each personal job there that serves the reader shows with
 * their own. An org admin also sees each personal job there for every
 * other person it serves, and acts for that person. Jobs, at /admin/jobs, is the admin's: install a template into
 * a workspace, every install with its spend and what its runs did, by
 * workspace, and the models and cap every job keeps to. A live template
 * installed in a space is no job (ORC-0067): it shows beside the jobs as
 * tools Sprout holds there, with the same owner's switch, and the admin
 * installs one from Sprout's tools, at /admin/tools.
 */
import type { JobsData, AdminJobsData, SpaceJobsData } from './jobs-data.ts';
import { plural } from './library.ts';
import { lastKey } from '../jobs/last-run.ts';
import { meterOf, personalRow, toolRow, triggerWords, usd, workspaceRow, type JobMeter, type JobRow, type JobStop, type ToolRow } from './job-card.ts';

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
    spaces: owned.map((i) => workspaceRow(i, { holds: true, models: d.settings.models, catalog: d.catalog, scale, last: d.last.get(i.id) })),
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
  /** The reader owns the space or is an org admin: they hold its workspace jobs. */
  readonly holds: boolean;
  readonly admin: boolean;
  readonly space: readonly JobRow[];
  /** Its personal jobs that serve the reader. */
  readonly mine: readonly JobRow[];
  /** For an org admin: each personal job here for each other person it serves, one row per person. */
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

/** What the admin may install: nothing with no catalog, the catalog's refusal, or its templates and the workspaces to install into. */
export type JobOffer =
  | { readonly kind: 'none' }
  | { readonly kind: 'error'; readonly error: string }
  | { readonly kind: 'offer'; readonly templates: readonly { readonly name: string; readonly title: string; readonly mode: string; readonly fits: readonly string[] }[]; readonly targets: readonly { readonly slug: string; readonly name: string }[]; readonly into?: string };

/** A share of a whole, as a bar and its words. */
export interface Share {
  readonly name: string;
  readonly text: string;
  readonly pct: number;
}

export interface AdminJobsPage {
  readonly summary: string;
  readonly error?: string;
  readonly offer: JobOffer;
  readonly rules: readonly { readonly id: string; readonly template: string; readonly fit: string; readonly since: string }[];
  readonly installs: readonly { readonly id: string; readonly template: string; readonly workspace: string; readonly lines: readonly string[]; readonly meter: JobMeter }[];
  /** Each template's moves for people, the most undone first (VAN-5022). */
  readonly acts: readonly (Share & { readonly line: string })[];
  readonly byWorkspace: readonly Share[];
  readonly models: string;
  readonly cap: number | null;
}

/** A kind of space, in words. */
const fitWords = (f: string): string => (f === 'personal' ? 'every personal workspace' : f === 'team' ? 'every team workspace' : f === 'program' ? "every program's workspace" : f.startsWith('program:') ? `program ${f.slice(8)}'s workspaces` : f.startsWith('scope:') ? `${f.slice(6)}'s workspaces` : `workspace ${f.slice(10)}`);

const pctOf = (n: number, of: number): number => Math.round((n / Math.max(1, of)) * 1000) / 10;

export function adminJobsPage(d: AdminJobsData, into?: string): AdminJobsPage {
  const scale = scaleOf(d);
  const total = d.installs.reduce((s, i) => s + (i.meter?.month ?? 0), 0);
  const t = d.templates;
  const byWorkspace = [...d.installs.reduce((acc, i) => acc.set(i.workspace, (acc.get(i.workspace) ?? 0) + (i.meter?.month ?? 0)), new Map<string, number>())].sort((a, b) => b[1] - a[1]);
  return {
    summary: d.catalog ? `${usd(total)} spent this month across ${plural(d.installs.length, 'install')}${d.settings.cap !== null ? ` of a ${usd(d.settings.cap)} cap` : ''}.` : 'No catalog to meter spend.',
    ...(d.error ? { error: d.error } : {}),
    offer: !t ? { kind: 'none' } : t.error ? { kind: 'error', error: t.error } : { kind: 'offer', templates: t.templates.filter((x) => x.mode !== 'live').map((x) => ({ name: x.name, title: x.title, mode: x.mode, fits: x.fits })), targets: d.targets, ...(into ? { into } : {}) },
    rules: d.rules.map((r) => ({ id: r.id, template: r.template, fit: fitWords(r.fit), since: r.madeAt.slice(0, 10) })),
    installs: d.installs.map((i) => {
      const status = i.mode === 'workspace' ? (i.on ? `On, by ${i.by ?? ''}` : 'Off') : `On for ${i.people.filter((x) => x.on).length} of the ${i.people.length} it serves: ${i.people.map((x) => `${x.address}${x.waits ? ' (on, starts after their next visit)' : x.on ? ' (on)' : ''}`).join(', ')}`;
      return {
        id: i.id,
        template: i.template,
        workspace: i.workspace,
        lines: [`${i.mode === 'workspace' ? 'Workspace' : 'Personal'} job in ${i.workspace}; ${triggerWords(i.trigger, false)}.`, `${status}${i.stopped ? '; its workspace stopped its jobs' : ''}.`, `Installed${i.rule ? ' by kind' : ''} by ${i.installedBy} on ${i.installedAt.slice(0, 10)}${i.request ? ` for ${i.request}` : ''}.`],
        meter: meterOf(i, d.catalog, scale),
      };
    }),
    acts: [...d.acts]
      .sort((a, b) => b[1].undone / Math.max(1, b[1].moved) - a[1].undone / Math.max(1, a[1].moved))
      .map(([template, c]) => ({ name: template, line: `${plural(c.moved, 'move')} for people: ${c.undone} undone (${Math.round(pctOf(c.undone, c.moved))}%), ${c.dismissed} dismissed, ${c.moved - c.undone - c.dismissed} left as they are.`, text: `${Math.round(pctOf(c.undone, c.moved))}%`, pct: pctOf(c.undone, c.moved) })),
    byWorkspace: byWorkspace.map(([slug, spent]) => ({ name: slug, text: usd(spent), pct: pctOf(spent, byWorkspace[0]![1]) })),
    models: d.settings.models.join(', '),
    cap: d.settings.cap,
  };
}
