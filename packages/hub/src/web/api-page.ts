/**
 * The API page at /api, as the app draws it: every route of the REST API,
 * grouped and readable, built from the same registry that writes
 * /api/v1/openapi.json. It reads like a reference, not a console: nothing
 * on it sends a request. The raw document's address sits at the top, ready
 * to copy for an agent.
 */
import type { RouteDoc } from '../api/openapi.ts';

type Role = NonNullable<RouteDoc['auth']>;

/** What each role means to a reader, and the family its pill wears. */
const ROLES: Record<Role, { readonly label: string; readonly hint: string; readonly fam: string }> = {
  none: { label: 'Open', hint: 'No sign in needed', fam: 'slate' },
  user: { label: 'Signed in', hint: 'Anyone signed in to this hub', fam: 'slate' },
  viewer: { label: 'Viewer', hint: 'Can see the workspace', fam: 'blue' },
  author: { label: 'Author', hint: 'Can change the workspace', fam: 'emerald' },
  admin: { label: 'Admin', hint: 'Runs this hub', fam: 'amber' },
  source: { label: 'Connector', hint: "A connector's own client credentials", fam: 'violet' },
  pool: { label: 'Connector pool', hint: "The shared runner pool's own app, with the pool role", fam: 'violet' },
};

const METHODS: Record<RouteDoc['method'], string> = { get: 'blue', post: 'emerald', put: 'amber', patch: 'violet', delete: 'red' };

/** Groups in reading order: the everyday work first, running the hub last. Tags not listed follow, by name. */
const GROUPS: readonly (readonly [tag: string, title: string, blurb: string])[] = [
  ['auth', 'You', 'Who the caller is and what they may do.'],
  ['workspaces', 'Workspaces', 'The spaces diagrams live in, who may use them, and what they report.'],
  ['documents', 'Diagrams', 'Create, read, save, and delete diagrams, and preview YAML without saving it.'],
  ['versions', 'Versions', 'Every save is a version: history, diffs, and restoring an older one.'],
  ['artifacts', 'Pictures', 'The SVG, PNG, and HTML drawn from each version.'],
  ['export', 'Export', 'Download a diagram as a picture, a PDF, or a file another tool opens.'],
  ['steer', 'Steering', 'Nudge the layout of a view, the way the viewer does.'],
  ['comments', 'Comments', 'Talk about a view or a box, mention the people who should see it, and resolve it when done.'],
  ['reactions', 'Reactions', 'Thumbs up, looks wrong, and questions on boxes, for review sessions.'],
  ['recordings', 'Voice walkthroughs', 'Audio an author recorded over a walkthrough or a path, with the moment each step was shown.'],
  ['guest-links', 'Sharing', 'Links that let someone without an account see a diagram.'],
  ['library', 'Library', 'Folders and stars that keep a workspace tidy.'],
  ['search', 'Search', 'Find diagrams by what is written in them.'],
  ['icons', 'Icons', 'Pictures a workspace adds for its own boxes.'],
  ['transfer', 'Import and export', 'Bring drawings in from other tools, or take a whole workspace out.'],
  ['connectors', 'Connectors', 'Sources of truth that keep diagrams in step with what really runs.'],
  ['mappings', 'Mappings', 'How what a connector sees turns into boxes on a diagram.'],
  ['push', 'Connector push', 'What a connector calls to send what it observed.'],
  ['pool', 'Connector pool', 'What the shared runner pool calls to lease the connector runs the hub queued.'],
  ['drift', 'Drift', 'Where a diagram and its sources disagree.'],
  ['publications', 'Publications', 'Send diagrams on to the places people already read, every time they change.'],
  ['secrets', 'Secrets', 'Credentials connectors and publications use, kept by name.'],
  ['tokens', 'Tokens', 'Personal and automation tokens for calling this API.'],
  ['audit', 'Audit', 'Who changed what, and when.'],
  ['admin', 'Admin', 'Users, teams, approvals, and retention for the whole hub.'],
  ['meta', 'About the API', 'The machine readable description of everything on this page.'],
];

interface Group {
  readonly tag: string;
  readonly title: string;
  readonly blurb: string;
  readonly routes: readonly RouteDoc[];
}

/** The routes by group, in reading order; inside a group, by path and then method. */
export function apiGroups(routes: readonly RouteDoc[]): Group[] {
  const known = new Map(GROUPS.map(([tag, title, blurb], i) => [tag, { title, blurb, i }]));
  const order = Object.keys(METHODS);
  const byTag = new Map<string, RouteDoc[]>();
  for (const r of routes) byTag.set(r.tag, [...(byTag.get(r.tag) ?? []), r]);
  return [...byTag.entries()]
    .map(([tag, rs]) => {
      const k = known.get(tag);
      return {
        tag,
        title: k?.title ?? tag.charAt(0).toUpperCase() + tag.slice(1).replace(/-/g, ' '),
        blurb: k?.blurb ?? '',
        rank: k?.i ?? GROUPS.length,
        routes: [...rs].sort((a, b) => a.path.localeCompare(b.path) || order.indexOf(a.method) - order.indexOf(b.method)),
      };
    })
    .sort((a, b) => a.rank - b.rank || a.title.localeCompare(b.title))
    .map(({ rank: _rank, ...g }) => g);
}

/** One route as the page draws it: its anchor, its method's and role's families, and the words a filter matches. */
export interface ApiOp {
  readonly id: string;
  readonly method: RouteDoc['method'];
  readonly fam: string;
  readonly path: string;
  readonly summary: string;
  readonly role: { readonly label: string; readonly hint: string; readonly fam: string };
  readonly words: string;
  /** Labelled field lists: path, query, body, and answers, each only when it has rows. */
  readonly fields: readonly { readonly title: string; readonly rows: readonly (readonly [string, string])[] }[];
}

export interface ApiView {
  readonly base: string;
  readonly doc: string;
  readonly version: string;
  readonly count: number;
  readonly groups: readonly { readonly tag: string; readonly title: string; readonly blurb: string; readonly ops: readonly ApiOp[] }[];
}

/** The anchor a route answers to: put /workspaces/:workspace reads put-workspaces-workspace. */
export function anchor(r: RouteDoc): string {
  return `${r.method}-${r.path.replace(/[:/]+/g, '-').replace(/^-|-$/g, '')}`;
}

function op(r: RouteDoc): ApiOp {
  const role = ROLES[r.auth ?? 'user'];
  const fields = [
    { title: 'Path', rows: (r.params ?? []).map((p) => [p, 'Required'] as const) },
    { title: 'Query', rows: (r.query ?? []).map((q) => [q, 'Optional'] as const) },
    { title: 'Body (JSON)', rows: Object.entries(r.body ?? {}) },
    { title: 'Answers', rows: Object.entries(r.responses ?? { '200': 'ok' }) },
  ].filter((f) => f.rows.length);
  const words = [r.method, r.path, r.summary, role.label, ...(r.params ?? []), ...(r.query ?? []), ...Object.keys(r.body ?? {})].join(' ').toLowerCase();
  return { id: anchor(r), method: r.method, fam: METHODS[r.method], path: r.path, summary: r.summary, role, words, fields };
}

export function apiView(publicUrl: string, version: string, routes: readonly RouteDoc[]): ApiView {
  const base = `${publicUrl}/api/v1`;
  return { base, doc: `${base}/openapi.json`, version, count: routes.length, groups: apiGroups(routes).map((g) => ({ tag: g.tag, title: g.title, blurb: g.blurb, ops: g.routes.map(op) })) };
}
