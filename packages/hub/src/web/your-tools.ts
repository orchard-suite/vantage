/**
 * What a person's agent can do, on their own page (VAN-5096): each tool
 * they hold by its name, one plain line, and its app's logo, under where it
 * comes from, with how often they used it. It is the Control room's own
 * reading of what one person holds, so the two pages never disagree. A tool
 * that gives trouble says so in one line and no count: mending it is the
 * admins' work, and the page's one act is to tell them (VAN-3225).
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { reportsTo } from '../admin-desk/desk.ts';
import { toldBy } from '../admin-desk/report.ts';
import { signInLink } from '../live/gate.ts';
import type { Scope } from '../scopes/repo.ts';
import { people } from '../shared/facts.ts';
import { sproutSettings } from '../sprout/settings.ts';
import { HUB_APP, WEB_APP } from '../sprout/watch/act-name.ts';
import { faces } from '../toolshed/faces.ts';
import { shedEntries } from '../toolshed/handed.ts';
import type { Holdings, PersonHolds, ShedTool } from '../toolshed/holdings.ts';
import { heldBy } from './admin-pane/held.ts';
import { entriesOf, treeOf, type Entry } from './admin-pane/reads.ts';
import { namesOf, personOfEntry, rootOf, unitsOf } from './admin-pane/source-names.ts';
import { inTrouble } from './admin-pane/trend.ts';
import { appTitles } from './sprout-console/facts.ts';
import { OWN_TOOLS, wantSignIn } from './sprout-console/ready.ts';
import type { ViewTab } from './view-tabs.ts';

export const TOOLS_PATH = '/settings/sprout/tools';
export const READS_PATH = '/settings/sprout/reads';
/** What an agent can do, and what it reads, are two views of one page. */
export const agentTabs = (on: 'tools' | 'reads'): readonly ViewTab[] => [
  { label: 'Tools', href: TOOLS_PATH, current: on === 'tools' },
  { label: 'What it reads', href: READS_PATH, current: on === 'reads' },
];

export interface YourTool {
  readonly id: string;
  readonly name: string;
  readonly about?: string;
  /** The app whose logo it wears. */
  readonly app: string;
  /** Uses in the last 30 days; none where nothing counted them. */
  readonly uses?: number;
  /** `connect`: it waits for the person to sign in. `trouble`: it may have a problem. */
  readonly state?: 'connect' | 'trouble';
  /** Their own request about it that still waits. */
  readonly told?: string;
}

export interface ToolGroup {
  readonly id: string;
  readonly title: string;
  /** It comes to everyone in the organization. */
  readonly everyone?: true;
  readonly tools: readonly YourTool[];
}

export interface YourToolsModel {
  readonly tabs: readonly ViewTab[];
  readonly groups: readonly ToolGroup[];
  /** Where the person signs in for their own tools, where the hub has such a page. */
  readonly signIn?: string;
  /** The space that takes what people report, by name; none where no space does. */
  readonly tells?: string;
  /** What each person is given could not be read now, so only what the hub opens by itself, and what they used, is here. */
  readonly partly?: true;
}

/** Which tools are worth a line: one an agent calls or runs, and any other the shed has words for. */
const shown = (t: ShedTool | undefined, holds: Holdings | undefined, id: string): boolean => !t || t.shelf || !!holds?.words.get(id)?.title || t.parts.some((x) => !/^(?:skill|app|image)\//.test(x));

interface Sources {
  readonly entries: readonly Entry[];
  readonly root: Entry | undefined;
  readonly names: ReadonlyMap<string, string>;
  readonly kindOf: (unit: string) => Scope['kind'] | undefined;
  readonly organization: string;
}

const EVERYONE = 'everyone';
const OWN = 'own';

/** Where a tool comes to this person from: the broadest source that gives it them, and their own where only a hand did. */
function sourceOf(id: string, has: PersonHolds | undefined, holds: Holdings | undefined, s: Sources): string {
  const packs = new Set([...(has?.from ?? []), ...(has?.laptop ?? [])].map((f) => f.pack));
  const from = s.entries.find((e) => packs.has(e.name) && (e.pack?.tools.includes(id) || e.pack?.skills.includes(id)));
  if (!from) return holds && has?.tools.has(id) ? OWN : EVERYONE;
  if (personOfEntry(from)) return OWN;
  return from === s.root || from.pack!.rings.every((r) => !r.people && !r.groups) ? EVERYONE : from.name;
}

export async function yourTools(ctx: AppContext, p: Principal): Promise<YourToolsModel> {
  const db = ctx.dbRead;
  const [settings, folk, titles, outline, scopes, want, told, reports] = await Promise.all([
    sproutSettings(db, p.orgId),
    people(db, p.orgId),
    appTitles(db, p.orgId),
    shedEntries(ctx, p.orgId),
    treeOf(db, p.orgId),
    wantSignIn(db, p.orgId).then((m) => m.get(p.userId)),
    toldBy(db, p.orgId, p.userId),
    reportsTo(db, p.orgId),
  ]);
  const held = await heldBy(ctx, p.orgId, settings, true, p.userId);
  const holds = held.shed.state === 'read' ? held.shed.holds : undefined;
  const has = holds?.people.get(held.as.get(p.userId) ?? '');
  const face = faces(holds, titles);
  const unit = unitsOf(scopes);
  const entries = entriesOf(outline, holds, new Set());
  const organization = scopes.find((x) => x.kind === 'organization')?.name ?? '';
  const sources: Sources = { entries, root: rootOf(entries, unit), names: namesOf(entries, unit, folk, organization), kindOf: (name) => scopes.find((x) => x.id === unit(name)?.id)?.kind, organization };
  const theirs = new Set(held.own.filter((id) => id !== HUB_APP && id !== WEB_APP));
  const trends = held.trends.get(p.userId) ?? {};
  const by = new Map<string, YourTool[]>();
  for (const [id, [uses]] of held.people.get(p.userId) ?? []) {
    if (!shown(holds?.tools.get(id), holds, id)) continue;
    const connect = want?.has(id) || (theirs.has(id) && want?.has(OWN_TOOLS));
    const sent = told.find((t) => t.tool === id);
    const at = sourceOf(id, has, holds, sources);
    by.set(at, [...(by.get(at) ?? []), { id, ...face(id), ...(uses === null ? {} : { uses }), ...(connect ? { state: 'connect' as const } : inTrouble(trends[id]) ? { state: 'trouble' as const } : {}), ...(sent ? { told: sent.href } : {}) }]);
  }
  const titleOf = (at: string): string => {
    if (at === EVERYONE) return organization ? `Everyone at ${organization}` : 'Everyone';
    if (at === OWN) return 'Yours alone';
    return `Your ${sources.kindOf(entries.find((e) => e.name === at)!.unit) === 'department' ? 'department' : 'team'}, ${sources.names.get(at) ?? at}`;
  };
  const order = [EVERYONE, ...entries.map((e) => e.name), OWN];
  const groups = [...by].sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0])).map(([at, tools]): ToolGroup => ({ id: at, title: titleOf(at), ...(at === EVERYONE ? { everyone: true as const } : {}), tools: [...tools].sort((a, b) => (b.uses ?? 0) - (a.uses ?? 0) || a.name.localeCompare(b.name)) }));
  const email = folk.everyone.find((u) => u.id === p.userId)?.email;
  const signIn = email && !p.viewAs ? signInLink(ctx, email) : undefined;
  return { tabs: agentTabs('tools'), groups, ...(signIn ? { signIn } : {}), ...(reports.to && !p.viewAs ? { tells: reports.to.name } : {}), ...(held.shed.state === 'failed' ? { partly: true as const } : {}) };
}
