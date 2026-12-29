/**
 * Sprout's tools, the tools tab of the Sprout room (ORC-0067, VAN-5048): the outside tools Sprout
 * holds for a person, which the runtime serves at its gate. A personal
 * template (a person's mail, calendar, files) has one switch for the
 * whole organization, at one version. A workspace template (a system a
 * team uses) is installed into a workspace, where its owner turns it on.
 * The hub calls no tool itself: it says who holds what, and the runtime
 * reads that back. Every tool is the runtime's, declared once on its
 * shelf (ORC-1023): the page shows each with its product and levels, and
 * under each template the tools it holds and what they can never do.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { liveInstalls } from '../jobs/install.ts';
import { jobRunner } from '../jobs/runner.ts';
import { jobTemplates, type JobTemplate } from '../jobs/templates.ts';
import { viewsOf, type InstallView } from '../jobs/view.ts';
import { personalTools, serves, type PersonalTool } from '../live/switches.ts';
import { agentShelf, heldRows, shelfRows, type Held, type HeldRow, type ShelfRow, type ShelfTool } from '../templates/shelf.ts';
import { agentTemplates, bySwitch, NONE_TOLD } from '../templates/store.ts';
import { toolRow, type ToolRow } from './job-card.ts';

export interface ToolsData {
  /** Whether the hub names the runtime's gate; without one no session holds an outside tool. */
  readonly gate: boolean;
  /** Whether the runtime has told the hub which templates it runs. */
  readonly told: boolean;
  /** The runtime's shelf, and none until it tells one. */
  readonly shelf: readonly ShelfTool[] | undefined;
  /** The shelf tools each template holds, in the copy an admin turns on or installs. */
  readonly holds: ReadonlyMap<string, readonly Held[]>;
  readonly personal: readonly PersonalTool[];
  /** The workspace live templates the runtime runs. */
  readonly templates: readonly JobTemplate[];
  readonly installs: readonly InstallView[];
  readonly targets: readonly { readonly slug: string; readonly name: string }[];
}

export async function toolsData(ctx: AppContext, p: Principal): Promise<ToolsData> {
  const [told, shelf, personal, templates, installs, targets] = await Promise.all([
    agentTemplates(ctx.db, p.orgId),
    agentShelf(ctx.db, p.orgId),
    personalTools(ctx, p),
    jobTemplates(ctx, p),
    liveInstalls(ctx.db, p.orgId).then((all) => viewsOf(ctx, all.filter((i) => i.mode === 'live'))),
    ctx.db.query<{ slug: string; name: string }>('select slug, name from workspaces where org_id = $1 and disabled_at is null order by kind desc, name', [p.orgId]),
  ]);
  return {
    gate: jobRunner(ctx.config)?.gate !== undefined,
    told: told.length > 0,
    shelf,
    holds: new Map(told.map((t) => [t.name, (bySwitch(t) ? t.now : (t.approved ?? t.now))?.facts.holds ?? []])),
    personal: personal.tools,
    templates: templates.filter((t) => t.mode === 'live' && t.covers === 'workspace'),
    installs,
    targets,
  };
}

/** One personal template as the admin sees it: what it is, where its switch stands, and what flipping it sends. */
export interface SwitchRow {
  readonly template: string;
  readonly title: string;
  readonly lines: readonly string[];
  readonly on: boolean;
  /** The version turning it on names: the one the runtime runs now. None when the runtime runs nothing to turn on. */
  readonly offers: number | null;
  /** It is on at an older version than the runtime runs: the newer one waits. */
  readonly behind: boolean;
  /** The tools turning it on gives, each at its level. */
  readonly holds: readonly HeldRow[];
}

function switchRow(t: PersonalTool, holds: readonly HeldRow[]): SwitchRow {
  const behind = t.on && t.offers !== null && t.version !== t.offers;
  const offer = t.offers === null ? 'The runtime runs no version of it now.' : `The runtime runs version ${t.offers}.`;
  const state = t.version === null ? 'Never turned on.' : `${t.on ? 'On' : 'Off'} for everyone at version ${t.version}, set by ${t.by ?? ''} on ${(t.at ?? '').slice(0, 10)}.`;
  const gap = behind && t.kept ? `Version ${t.offers} waits for your yes; version ${t.version} serves until then.` : behind ? `Version ${t.offers} serves nobody until you turn it on.` : t.on && !serves(t) ? 'It serves nobody while the runtime runs no version.' : '';
  return { template: t.template, title: t.title, lines: [offer, state, gap].filter(Boolean), on: t.on, offers: t.offers, behind, holds };
}

export interface ToolsPage {
  readonly summary: string;
  /** Why no session holds an outside tool yet, whatever is on here. */
  readonly notes: readonly string[];
  readonly personal: readonly SwitchRow[];
  readonly installs: readonly ToolRow[];
  /** The space templates the runtime runs, each with the tools an install of it gives. */
  readonly spaces: readonly { readonly name: string; readonly title: string; readonly holds: readonly HeldRow[] }[];
  /** Every tool on the runtime's shelf; none until it tells one. */
  readonly shelf?: readonly ShelfRow[];
  /** What the admin may install into a workspace; none with no template to offer. */
  readonly offer?: { readonly templates: readonly { readonly name: string; readonly title: string }[]; readonly targets: readonly { readonly slug: string; readonly name: string }[] };
}

export function toolsPage(d: ToolsData): ToolsPage {
  const holds = (template: string): HeldRow[] => heldRows(d.holds.get(template) ?? [], d.shelf);
  const on = d.personal.filter(serves).length;
  return {
    summary: `${on} of ${d.personal.length} personal ${d.personal.length === 1 ? 'template' : 'templates'} on for everyone; ${d.installs.filter((i) => i.on).length} of ${d.installs.length} space ${d.installs.length === 1 ? 'install' : 'installs'} on.`,
    notes: [
      d.gate ? '' : "This hub has no job runner set (JOB_RUNNER), so Sprout has no outside tools yet, whatever is on here.",
      d.told ? '' : `There is nothing to turn on or install yet: ${NONE_TOLD}.`,
    ].filter(Boolean),
    personal: d.personal.map((t) => switchRow(t, holds(t.template))),
    installs: d.installs.map((i) => toolRow(i, true)),
    spaces: d.templates.map((t) => ({ name: t.name, title: t.title, holds: holds(t.name) })),
    ...(d.shelf ? { shelf: shelfRows(d.shelf) } : {}),
    ...(d.templates.length ? { offer: { templates: d.templates.map((t) => ({ name: t.name, title: t.title })), targets: d.targets } } : {}),
  };
}
