/** Where the Control room is, and what its address says of what is shown (VAN-5048): whom and what it is narrowed to, what the columns are, the sheet that is open. Imports nothing, so the app reads it too. */
export const HUB = '/hub';

/** The team, and the department, of someone in none, so the page narrows to them too. */
export const NO_TEAM = 'none';
export const NO_DEPARTMENT = 'none';

export const ACROSS = ['tools', 'spaces', 'days'] as const;
export type Across = (typeof ACROSS)[number];

/** What the rows may stand under. */
export const GROUPS = { department: 'Department', team: 'Team' } as const;
export type GroupBy = keyof typeof GROUPS;

/** The lists an admin asks for most, each a name and one test of a person. */
export const LISTS = {
  left: 'Left, still holds tools',
  gap: 'Missing a tool',
  idle: 'Holds tools, uses none',
  mute: 'Uses AI, reports nothing',
  near: 'Near their limit',
  none: 'No department',
  new: 'Never signed in',
} as const;
export type ListId = keyof typeof LISTS;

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
  /** `person:<id>`, `tool:<id>`, or `part:<id>`. */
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
export const personSheetHref = (id: string): string => paneHref({ sheet: `person:${id}` });

/** What an address asks for; a word it does not know is left out. */
export function scopeOf(q: URLSearchParams): Scope {
  const at = (k: keyof Scope): string | undefined => q.get(k) || undefined;
  const [list, across, by] = [at('list'), at('across'), at('by')];
  const kept = { dept: at('dept'), team: at('team'), person: at('person'), tool: at('tool'), space: at('space'), sort: at('sort'), sheet: at('sheet'), month: at('month'), list: list && list in LISTS ? (list as ListId) : undefined, across: ACROSS.find((x) => x === across), by: by && by in GROUPS ? (by as GroupBy) : undefined };
  return Object.fromEntries(Object.entries(kept).filter(([, v]) => v !== undefined));
}

/** The page the hub answers for an address: only its month asks for another model, so a page narrows without a read. */
export const paneAddress = (path: string, q: URLSearchParams): string | undefined => (path === HUB ? paneHref({ month: q.get('month') ?? undefined }) : undefined);
