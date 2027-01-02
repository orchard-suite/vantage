/**
 * The Organization room (VAN-5048 points 4 and 7), as a model the app
 * draws. The scope tree leads, each row with its steward, spaces, spend
 * this month, and health; a picked scope opens beside it: who may open
 * each of its spaces as a grid of people and teams by spaces, with View
 * as on each person, then its jobs and spend and what needs a look there.
 * Its tabs hold the rest of what Access and Governance held: who sets the
 * rules, with a preview and Undo (VAN-3091); moving things between spaces
 * and registries, with a preview of what it reaches and Undo (VAN-3045);
 * and the teams. Who rules records lives in Records and standards. A steward reads the scopes they may change.
 */
import type { Scope } from '../scopes/repo.ts';
import { depthFirst } from '../scopes/repo.ts';
import { subtree } from '../scopes/homes.ts';
import type { OrgFacts } from './organization-data.ts';
import type { GovModel } from './governance-page.ts';
import type { OrgTeams } from './org-teams.ts';
import { usd } from '../revise/prices.ts';
import { plural } from './library.ts';
import { orgHref, ORG_GUIDE_ROOM, ORG_TABS, type OrgShow, type OrgTab } from './organization-paths.ts';

export type OrgTone = 'ok' | 'warn' | 'idle';

export interface OrgRow {
  readonly id: string;
  readonly name: string;
  readonly kind: string;
  readonly depth: number;
  readonly steward?: string;
  readonly spaces: number;
  readonly spend: string;
  readonly tone: OrgTone;
  readonly href: string;
  readonly current: boolean;
}

/** One who holds a grant in the scope's spaces: their role in each, in the grid's order. */
export interface GridRow {
  readonly who: string;
  readonly what: string;
  /** A person an admin may look through. */
  readonly viewAs?: { readonly id: string; readonly name: string };
  readonly roles: readonly ('author' | 'viewer' | '')[];
}

export interface OrgNode {
  readonly id: string;
  readonly name: string;
  readonly kind: string;
  readonly crumbs: readonly { readonly name: string; readonly href?: string }[];
  readonly steward: string;
  readonly counts: string;
  readonly looks: number;
  readonly say: string;
  readonly home?: { readonly name: string; readonly href: string };
  readonly grid: { readonly spaces: readonly { readonly slug: string; readonly name: string }[]; readonly rows: readonly GridRow[]; readonly more: string };
  readonly spend: { readonly total: string; readonly lines: readonly { readonly name: string; readonly amount: string; readonly pct: number; readonly line: string }[] };
  readonly findings: readonly { readonly title: string; readonly detail: string; readonly href: string; readonly tone: 'bad' | 'warn' | '' }[];
}

export interface OrgCore {
  readonly tab: OrgTab;
  readonly tabs: readonly { readonly id: OrgTab | 'guide'; readonly label: string; readonly href: string; readonly current: boolean }[];
  readonly show: OrgShow;
  readonly filters: readonly { readonly id: OrgShow; readonly label: string; readonly n?: number; readonly href: string; readonly on: boolean }[];
  readonly tree: readonly OrgRow[];
  readonly treeNone: string;
  /** For a steward: the room shows the scopes they may change. */
  readonly narrowed?: string;
  readonly node?: OrgNode;
}

/** The most spaces and grantees a scope's grid draws. */
const GRID_SPACES = 40;
const GRID_ROWS = 60;
const SEVERITY = { high: 'bad', medium: 'warn', low: '' } as const;

/** The space a finding names, by the address it fixes at. */
const findingSpace = (href: string): string | undefined => /\/(?:settings\/spaces|w)\/([^/?#]+)/.exec(href)?.[1];

const money = (n: number): string => (n >= 1 ? `$${Math.round(n).toLocaleString('en-US')}` : n > 0 ? usd(n) : '');

export function orgCore(f: OrgFacts, o: { readonly tab: OrgTab; readonly show: OrgShow; readonly scope?: string | undefined; readonly me: string; readonly admin: boolean; readonly room: boolean }): OrgCore {
  const tree = depthFirst(f.view.scopes.filter((s) => f.visible.has(s.id)));
  const byId = new Map(f.view.scopes.map((s) => [s.id, s]));
  const depth = new Map<string, number>();
  for (const s of tree) depth.set(s.id, s.parent !== undefined && depth.has(s.parent) ? depth.get(s.parent)! + 1 : 0);
  const spacesOf = new Map<string, typeof f.spaces>();
  for (const w of f.spaces) for (const s of w.scopes) spacesOf.set(s, [...(spacesOf.get(s) ?? []), w]);
  const below = (id: string): Scope[] => subtree(tree, id);
  const spacesBelow = (id: string): typeof f.spaces => [...new Map(below(id).flatMap((s) => spacesOf.get(s.id) ?? []).map((w) => [w.slug, w])).values()];
  const spendOf = (slugs: readonly string[]): number => slugs.reduce((n, slug) => n + (f.agents.get(slug) ?? 0) + f.jobs.filter((j) => j.workspace === slug).reduce((m, j) => m + j.usd, 0), 0);
  const findingsAt = (slugs: ReadonlySet<string>): OrgFacts['governance']['findings'] => f.governance.findings.filter((x) => {
    const at = findingSpace(x.href);
    return at !== undefined && slugs.has(at);
  });
  const rows = tree.map((s): OrgRow & { readonly look: boolean; readonly noSpace: boolean } => {
    const spaces = spacesBelow(s.id);
    const slugs = new Set(spaces.map((w) => w.slug));
    const look = findingsAt(slugs).length > 0;
    const steward = s.stewardName ?? s.steward;
    return {
      id: s.id,
      name: s.name,
      kind: s.kind,
      depth: depth.get(s.id) ?? 0,
      ...(steward ? { steward } : {}),
      spaces: spaces.length,
      spend: money(spendOf([...slugs])),
      tone: look ? 'warn' : spaces.length ? 'ok' : 'idle',
      href: orgHref({ scope: s.id, show: o.show }),
      current: false,
      look,
      noSpace: s.kind === 'program' && !(spacesOf.get(s.id) ?? []).length,
    };
  });
  const shown = rows.filter((r) => (o.show === 'look' ? r.look : o.show === 'nospace' ? r.noSpace : o.show === 'nosteward' ? !r.steward : true));
  const pick = o.scope && byId.has(o.scope) && f.visible.has(o.scope) ? o.scope : (shown[0]?.id ?? tree[0]?.id);
  const narrowed = !o.admin && f.view.leads.length && f.visible.size < f.view.scopes.length ? `You read the ${plural(f.visible.size, 'area')} you lead.` : undefined;
  const filters: OrgCore['filters'] = [
    { id: 'all', label: 'All', href: orgHref({ ...(pick ? { scope: pick } : {}), tab: o.tab }), on: o.show === 'all' },
    { id: 'look', label: 'Needs a look', n: rows.filter((r) => r.look).length, href: orgHref({ ...(pick ? { scope: pick } : {}), tab: o.tab, show: 'look' }), on: o.show === 'look' },
    { id: 'nospace', label: 'Programs with no space', n: rows.filter((r) => r.noSpace).length, href: orgHref({ ...(pick ? { scope: pick } : {}), tab: o.tab, show: 'nospace' }), on: o.show === 'nospace' },
    { id: 'nosteward', label: 'No steward', n: rows.filter((r) => !r.steward).length, href: orgHref({ ...(pick ? { scope: pick } : {}), tab: o.tab, show: 'nosteward' }), on: o.show === 'nosteward' },
  ];
  const TAB_WORDS: Readonly<Record<OrgTab, string>> = { scope: 'This area', rules: 'Who sets the rules', move: 'Move things', teams: 'Teams' };
  const tabs = ORG_TABS.filter((t) => o.room || t !== 'teams').map((t) => ({ id: t, label: TAB_WORDS[t], href: orgHref({ ...(pick ? { scope: pick } : {}), tab: t, show: o.show }), current: t === o.tab }));
  const guide = o.admin ? [{ id: 'guide' as const, label: 'Guide', href: ORG_GUIDE_ROOM, current: false }] : [];
  return {
    tab: o.tab,
    tabs: [...tabs, ...guide],
    show: o.show,
    filters,
    tree: shown.map(({ look: _l, noSpace: _n, ...r }) => ({ ...r, current: r.id === pick })),
    treeNone: tree.length ? 'No area here matches.' : 'No org chart yet. An admin sets one up in the hub settings.',
    ...(narrowed ? { narrowed } : {}),
    ...(o.tab === 'scope' && pick ? { node: nodeOf(f, byId.get(pick)!, { byId, below, spacesOf, spacesBelow, findingsAt, visible: f.visible, me: o.me, admin: o.admin }) } : {}),
  };
}

interface Reads {
  readonly byId: ReadonlyMap<string, Scope>;
  readonly below: (id: string) => Scope[];
  readonly spacesOf: ReadonlyMap<string, OrgFacts['spaces']>;
  readonly spacesBelow: (id: string) => OrgFacts['spaces'];
  readonly findingsAt: (slugs: ReadonlySet<string>) => OrgFacts['governance']['findings'];
  readonly visible: ReadonlySet<string>;
  readonly me: string;
  readonly admin: boolean;
}

function nodeOf(f: OrgFacts, s: Scope, r: Reads): OrgNode {
  const crumbs: OrgNode['crumbs'][number][] = [];
  for (let at = s.parent !== undefined ? r.byId.get(s.parent) : undefined, seen = new Set<string>(); at && !seen.has(at.id); at = at.parent !== undefined ? r.byId.get(at.parent) : undefined) {
    seen.add(at.id);
    crumbs.unshift({ name: at.name, ...(r.visible.has(at.id) ? { href: orgHref({ scope: at.id }) } : {}) });
  }
  const under = r.below(s.id).filter((x) => x.id !== s.id);
  const spaces = r.spacesBelow(s.id);
  const slugs = new Set(spaces.map((w) => w.slug));
  const teams = under.filter((x) => x.kind === 'team').length;
  const programs = under.filter((x) => x.kind === 'program');
  const homeless = programs.filter((x) => !(r.spacesOf.get(x.id) ?? []).length);
  const findings = r.findingsAt(slugs);
  const grid = gridOf(f, spaces, r);
  const jobs = f.jobs.filter((j) => slugs.has(j.workspace)).map((j) => ({ name: `${j.template} · ${j.workspace}`, usd: j.usd, line: `${plural(j.runs, 'run')}${j.failed ? `, ${j.failed} failed` : ', none failed'}` }));
  const agents = spaces.filter((w) => (f.agents.get(w.slug) ?? 0) > 0).map((w) => ({ name: w.name, usd: f.agents.get(w.slug) ?? 0, line: "Agents' priced work on items in this space" }));
  const lines = [...jobs, ...agents].sort((a, b) => b.usd - a.usd);
  const top = Math.max(0, ...lines.map((l) => l.usd));
  const total = lines.reduce((n, l) => n + l.usd, 0);
  const authors = grid.rows.filter((g) => g.roles.includes('author')).length;
  const readers = grid.rows.length - authors;
  const steward = s.stewardName ?? s.steward;
  return {
    id: s.id,
    name: s.name,
    kind: s.kind,
    crumbs,
    steward: steward ? `Steward ${steward}` : 'No steward',
    counts: [plural(spaces.length, 'space'), ...(teams ? [plural(teams, 'team')] : []), ...(programs.length ? [plural(programs.length, 'program')] : [])].join(' · '),
    looks: findings.length + (homeless.length ? 1 : 0),
    say: spaces.length
      ? `${plural(authors, 'person or team', 'people or teams')} author${authors === 1 ? 's' : ''} its ${plural(spaces.length, 'space')}${readers ? `, and ${readers} more only read` : ''}.${homeless.length ? ` ${plural(homeless.length, 'program')} under it ${homeless.length === 1 ? 'has' : 'have'} no space of ${homeless.length === 1 ? 'its' : 'their'} own.` : ''}`
      : `No space serves ${s.name} or any area under it yet.`,
    ...(s.home !== undefined ? { home: { name: s.home, href: `/scopes/${encodeURIComponent(s.id)}` } } : {}),
    grid,
    spend: { total: total ? usd(total) : 'None', lines: lines.slice(0, 8).map((l) => ({ name: l.name, amount: usd(l.usd), pct: top ? Math.round((l.usd / top) * 1000) / 10 : 0, line: l.line })) },
    findings: [
      ...findings.map((x) => ({ title: x.title, detail: x.detail, href: x.href, tone: SEVERITY[x.severity] })),
      ...(homeless.length ? [{ title: `${plural(homeless.length, 'program')} ${homeless.length === 1 ? 'has' : 'have'} no space`, detail: homeless.slice(0, 5).map((x) => x.name).join(', ') + (homeless.length > 5 ? `, and ${homeless.length - 5} more` : ''), href: orgHref({ scope: s.id, show: 'nospace' }), tone: 'warn' as const }] : []),
    ],
  };
}

function gridOf(f: OrgFacts, spaces: OrgFacts['spaces'], r: Reads): OrgNode['grid'] {
  const cols = spaces.slice(0, GRID_SPACES);
  const at = new Map(cols.map((w, i) => [w.slug, i]));
  const person = new Map(f.access.people.filter((x) => !x.disabled).map((x) => [x.label, x]));
  const team = new Set(f.access.teams.map((t) => t.name));
  const rows = new Map<string, { who: string; to: string; roles: ('author' | 'viewer' | '')[] }>();
  for (const g of f.access.grants) {
    const i = at.get(g.workspace);
    // The grid shows who opens a space; a stakeholder opens none.
    if (i === undefined || (g.role !== 'viewer' && g.role !== 'author')) continue;
    const key = `${g.to}:${g.who}`;
    const row = rows.get(key) ?? rows.set(key, { who: g.who, to: g.to, roles: cols.map(() => '') }).get(key)!;
    if (row.roles[i] !== 'author') row.roles[i] = g.role;
  }
  const sorted = [...rows.values()].sort((a, b) => b.roles.filter((x) => x === 'author').length - a.roles.filter((x) => x === 'author').length || b.roles.filter(Boolean).length - a.roles.filter(Boolean).length || a.who.localeCompare(b.who));
  return {
    spaces: cols.map((w) => ({ slug: w.slug, name: w.name })),
    rows: sorted.slice(0, GRID_ROWS).map((x) => {
      const p = x.to === 'user' ? person.get(x.who) : undefined;
      return {
        who: x.to === 'org' ? 'Everyone in the organization' : x.who,
        what: x.to === 'team' ? (team.has(x.who) ? 'team' : 'team, not on the hub') : x.to === 'org' ? 'the whole organization' : p?.system === 'platform' ? 'person, Platform admin' : 'person',
        ...(p && r.admin && p.id !== r.me ? { viewAs: { id: p.id, name: p.name } } : {}),
        roles: x.roles,
      };
    }),
    more: [spaces.length > GRID_SPACES ? `${spaces.length - GRID_SPACES} more spaces` : '', sorted.length > GRID_ROWS ? `${sorted.length - GRID_ROWS} more people and teams` : ''].filter(Boolean).join(' and '),
  };
}

/** Moving things between spaces and registries (VAN-3045): where a document may go, and the recent moves, each with its Undo. */
export interface OrgMove {
  readonly spaces: readonly { readonly slug: string; readonly name: string }[];
  readonly recent: readonly { readonly id: string; readonly message: string; readonly by: string; readonly at: string; readonly undone: boolean; readonly moves: string }[];
}

/** An undo's message names the act it undid by id; say it in words, by that act's own message. */
function undoWords(message: string, moved: OrgFacts['moved']): string {
  const m = /^undo (\S+): (.*)$/s.exec(message);
  return m ? `Undid: ${moved.find((x) => x.id === m[1])?.message ?? m[2]}` : message;
}

export function orgMove(f: OrgFacts): OrgMove {
  return {
    spaces: f.spaces.map((w) => ({ slug: w.slug, name: w.name })),
    recent: f.moved.map((m) => ({ id: m.id, message: undoWords(m.message, f.moved) || 'No message', by: m.by ?? 'Someone who left', at: m.at.toISOString(), undone: m.undone, moves: plural(m.moves, 'thing') })),
  };
}

/** The room: its tree and the open tab's part. */
export interface OrgModel {
  readonly org: OrgCore;
  readonly rules?: GovModel;
  readonly move?: OrgMove;
  readonly teams?: OrgTeams;
}
