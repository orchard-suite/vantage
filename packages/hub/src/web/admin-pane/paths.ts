/** Where the Control room is, and what its address says of what is shown (VAN-5048): whom and what it is narrowed to, what the columns are, the sheet that is open. Imports nothing, so the app reads it too. */
export const HUB = '/hub';
const PEOPLE = `${HUB}/people/`;

/** The sheet of the names an issue tracker's import left, and where they are read and joined. */
export const NAMES = 'names';
export const NAMES_URL = '/api/v1/admin/pane/names';

/** The team, and the department, of someone in none, so the page narrows to them too. */
export const NO_TEAM = 'none';
export const NO_DEPARTMENT = 'none';

export const ACROSS = ['tools', 'reads', 'spaces', 'days'] as const;
export type Across = (typeof ACROSS)[number];

/** What the rows may stand under. */
export const GROUPS = { department: 'Department', team: 'Team' } as const;
export type GroupBy = keyof typeof GROUPS;

/** The lists an admin asks for most, each a name and one test of a person. */
export const LISTS = {
  words: 'Missing instructions',
  full: 'Near the limit',
  old: 'Old copy',
  left: 'Left, still holds tools',
  gap: 'Missing a tool',
  idle: 'Holds tools, uses none',
  mute: 'Uses AI, reports nothing',
  near: 'Near their limit',
  none: 'No department',
  new: 'Never signed in',
} as const;
export type ListId = keyof typeof LISTS;
/** The lists that are about instructions: the ones beside the Instructions columns, and nowhere else but the last two. */
export const READS_LISTS: ReadonlySet<ListId> = new Set(['words', 'full', 'old', 'none', 'new']);
export const ONLY_READS: ReadonlySet<ListId> = new Set(['words', 'full', 'old']);

export interface Scope {
  /** A department, with every one under it. */
  readonly dept?: string;
  readonly team?: string;
  readonly person?: string;
  readonly tool?: string;
  readonly space?: string;
  readonly list?: ListId;
  /** Tools where none is said. */
  readonly across?: Across;
  /** What the rows stand under; nothing where none is said. */
  readonly by?: GroupBy;
  /** The column the rows stand by, `-` before it for the most first; the most spent where none is said. */
  readonly sort?: string;
  /** `person:<id>` for a team's reader, `tool:<id>`, `source:<id>`, `part:<id>`, `names`, or `names:<id>` for one of them. */
  readonly sheet?: string;
  readonly month?: string;
}

/** What narrows the page, in the order its chips stand. */
export const NARROWS = ['list', 'dept', 'team', 'person', 'tool', 'space'] as const satisfies readonly (keyof Scope)[];
const KEYS = [...NARROWS, 'across', 'by', 'sort', 'sheet', 'month'] as const satisfies readonly (keyof Scope)[];

export function paneHref(o: { readonly [K in keyof Scope]?: Scope[K] | undefined } = {}): string {
  const q = KEYS.flatMap((k) => (o[k] && !(k === 'across' && o[k] === 'tools') ? [`${k}=${encodeURIComponent(o[k])}`] : [])).join('&');
  return `${HUB}${q ? `?${q}` : ''}`;
}

/** How a person's page shows what their agent starts with: by where it comes from, tool by tool, or the words themselves. */
export const SEES = { source: 'By source', tools: 'Tools', words: 'Words' } as const;
export type See = keyof typeof SEES;

/** What a person's page shows. */
export interface One {
  /** By source where none is said. */
  readonly see?: See;
  /** `chief`, or `builder:<name>`; a chat where none is said. */
  readonly agent?: string;
  /** The space the agent works in, by its slug; none where none is said. */
  readonly at?: string;
  /** `source:<id>` or `tool:<id>`, open over the page. */
  readonly sheet?: string;
  readonly month?: string;
}

export const CHIEF = 'chief';
export const BUILDER = 'builder:';

/** A person's own page: how their agent is set up, and what it starts with. */
export function adminPersonHref(id: string, o: { readonly [K in keyof One]?: One[K] | undefined } = {}): string {
  const q = (['see', 'agent', 'at', 'sheet', 'month'] as const).flatMap((k) => (o[k] && !(k === 'see' && o[k] === 'source') ? [`${k}=${encodeURIComponent(o[k])}`] : [])).join('&');
  return `${PEOPLE}${encodeURIComponent(id)}${q ? `?${q}` : ''}`;
}
/** Whose page an address is; none where it is another. */
export const personAtPath = (path: string): string | undefined => (path.startsWith(PEOPLE) && path.length > PEOPLE.length ? decodeURIComponent(path.slice(PEOPLE.length)) : undefined);
export function oneOf(q: URLSearchParams): One {
  const see = q.get('see');
  const [agent, at, sheet, month] = [q.get('agent'), q.get('at'), q.get('sheet'), q.get('month')];
  return { ...(see && see in SEES && see !== 'source' ? { see: see as See } : {}), ...(agent && (agent === CHIEF || agent.startsWith(BUILDER)) ? { agent } : {}), ...(at ? { at } : {}), ...(sheet ? { sheet } : {}), ...(month ? { month } : {}) };
}

/** What an address asks for; a word it does not know is left out. */
export function scopeOf(q: URLSearchParams): Scope {
  const at = (k: keyof Scope): string | undefined => q.get(k) || undefined;
  const [list, across, by] = [at('list'), at('across'), at('by')];
  const kept = { dept: at('dept'), team: at('team'), person: at('person'), tool: at('tool'), space: at('space'), sort: at('sort'), sheet: at('sheet'), month: at('month'), list: list && list in LISTS ? (list as ListId) : undefined, across: ACROSS.find((x) => x === across), by: by && by in GROUPS ? (by as GroupBy) : undefined };
  return Object.fromEntries(Object.entries(kept).filter(([, v]) => v !== undefined));
}

/** The page the hub answers for an address: only its month asks for another model, so a page narrows, and a person opens, without a read. */
export const paneAddress = (path: string, q: URLSearchParams): string | undefined => (path === HUB || personAtPath(path) !== undefined ? paneHref({ month: q.get('month') ?? undefined }) : undefined);
