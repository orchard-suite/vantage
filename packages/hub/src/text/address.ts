/**
 * An address names one thing in the hub: a workspace, a document, a page,
 * a registry, a decision record, a kind, an item, the scope tree, the
 * estate's standard settings, the favorite workspaces, one scope's built standard, the conflicts
 * between lines and one conflict, the exceptions to lines and one
 * exception, the standing delegations and one delegation, the routines and
 * one routine, the budgets, the job installs and one install, the caller's
 * own work, a scope's status editions, a program, agent runs, a set of items named by
 * a query (`?owner: me state: open`), the saved queries and one of them,
 * a workspace's journal and one of its days, a workspace's dashboards and one of them, the organization's time settings and a
 * person's timesheet (VAN-3095), the glossary as it reaches a workspace
 * (VAN-3099), the guide, Vantage's own help, or the schema; or any thing by its permanent id,
 * `x/<id>` (VAN-3045).
 * A part after `#` names a piece of it. Prefixes are upper case and
 * workspace slugs lower case, so an address needs no type beside it; a
 * prefix is a registry's or a kind's, never both, and placeAddress asks the
 * hub which.
 */
import { PREFIX_PATTERN, isUlid } from '@vantage/model';
import { badRequest } from '../http.ts';
import { chatOfLink } from '../sprout/chat-links.ts';
import { thingPath, type ThingRef } from '../tracking/thing-ref.ts';

/** The roots of the addresses Sprout's own text layer answers: its settings, its instruction layers, its skills, writing voices, a person's comments on pages, and their open chats (sprout/text.ts). */
const SPROUT_ROOTS = ['sprout', 'instructions', 'skills', 'voice', 'comments', 'chats'] as const;

/** Every first word of an address the hub claims for itself: no workspace takes one as its slug, or its address would mean the hub's thing. */
export const HUB_ROOTS: ReadonlySet<string> = new Set(['guide', 'help', 'schema', 'x', 'scopes', 'standard', 'policies', 'steering', 'analytics-grants', 'governance', 'favorites', 'conflicts', 'time', 'load', 'hub', 'playbook', 'wakes', 'friction', 'features', 'catalog', 'timesheet', 'admin', ...SPROUT_ROOTS, 'glossary', 'page-templates', 'queries', 'status', 'program', 'runs', 'analytics', 'utilization', 'exceptions', 'showcases', 'delegations', 'routines', 'installs', 'jobs', 'budgets', 'files', 'goals', 'people', 'request', 'reading', 'why', 'breaks', 'stale']);
const isSproutAddress = (head: string): boolean => SPROUT_ROOTS.some((root) => head === root || head.startsWith(`${root}/`));

/** The windows the load is read over, by the address's last step. */
export const LOAD_WINDOWS = { '24h': 24, '7d': 168, '30d': 720 } as const;
export type LoadHours = (typeof LOAD_WINDOWS)[keyof typeof LOAD_WINDOWS];
export const LOAD_BUDGETS = 'load/budgets';
/** The hub's own settings: approvals, keeping, and Sprout's caps (guide#hub-settings). */
export const HUB_SETTINGS = 'hub/settings';
export const loadAddress = (h: LoadHours | undefined): string => (h && h !== 24 ? `load/${Object.entries(LOAD_WINDOWS).find(([, n]) => n === h)![0]}` : 'load');
import { JOURNAL, requireDay } from '../journal/day.ts';
import { DASHBOARDS } from '../dashboards/model.ts';

export type Address =
  | { readonly kind: 'root' }
  /** Any thing by its permanent id (VAN-3045): it reads as the address the thing has now. */
  | { readonly kind: 'permanent'; readonly id: string; readonly part?: string }
  | { readonly kind: 'guide' | 'schema'; readonly part?: string }
  /** Vantage's own guide, as this release ships it: `help` its contents, `help/<page>` one page. */
  | { readonly kind: 'help'; readonly page?: string; readonly part?: string }
  /** The organization's tree of owner scopes, and the workspace each one owns. */
  | { readonly kind: 'scopes'; readonly part?: string }
  /** One scope: its place in the tree and its profile. */
  | { readonly kind: 'scope'; readonly id: string; readonly part?: string }
  /** Favorite workspaces (VAN-5012): the organization's pins and the caller's own, the sidebar's Favorites. */
  | { readonly kind: 'favorites'; readonly part?: string }
  /** The estate's standard settings, and the root of every scope's standard. */
  | { readonly kind: 'standards'; readonly part?: string }
  /** Who reads numbers about people in each workspace and under each scope, and what each scope shares (VAN-3094). */
  | { readonly kind: 'analytics-grants'; readonly part?: string }
  /** Who rules records, per layer, and the deputies in force (VAN-2016). */
  | { readonly kind: 'policies'; readonly part?: string }
  /** How each scope steers work across the programs under it: caps, floors, shares, and its lineup (VAN-3086). */
  | { readonly kind: 'steering'; readonly part?: string }
  /** Who reaches what and every policy, with findings (VAN-2017); read only. */
  | { readonly kind: 'governance'; readonly part?: string }
  /** One scope's built standard, `estate` for the whole estate, with `@<n>` for one edition. */
  | { readonly kind: 'standard'; readonly scope: string; readonly part?: string }
  /** The conflicts between lines, open first; a write here flags one. */
  | { readonly kind: 'conflicts'; readonly part?: string }
  /** One conflict, by its number; a patch of its header rules on it. */
  | { readonly kind: 'conflict'; readonly number: number; readonly part?: string }
  /** The exceptions to lines, newest first; a write here asks for one. */
  | { readonly kind: 'exceptions'; readonly part?: string }
  /** One exception, by its number; a patch of its header grants, revokes, or renews it. */
  | { readonly kind: 'exception'; readonly number: number; readonly part?: string }
  /** The showcases the caller may open (VAN-3143), newest first: every workspace's, or one workspace's. */
  | { readonly kind: 'showcases'; readonly workspace?: string; readonly part?: string }
  /** The standing delegations the caller granted or their agents hold; a write here grants one. */
  | { readonly kind: 'delegations'; readonly part?: string }
  /** One standing delegation, by its number; a patch of its header revokes it. */
  | { readonly kind: 'delegation'; readonly number: number; readonly part?: string }
  /** The routines on delegations the caller granted or their agents hold (VAN-3054); a write here makes one. */
  | { readonly kind: 'routines'; readonly part?: string }
  /** One routine, by its number; a patch of its header changes, pauses, or ends it; `#runs` lists what it fired. */
  | { readonly kind: 'routine'; readonly number: number; readonly part?: string }
  /** The jobs Vantage ships, and one of them with its rubric (VAN-3216). */
  | { readonly kind: 'jobs'; readonly name?: string }
  /** The job installs the caller sees (VAN-3106), each with its meter. */
  | { readonly kind: 'installs'; readonly part?: string }
  /** One job install, by id: its settings, whom it serves, its meter, and its history. */
  | { readonly kind: 'install'; readonly id: string; readonly part?: string }
  /** The budgets on agents and routines the caller may read (VAN-3054); a write sets them. */
  | { readonly kind: 'budgets'; readonly part?: string }
  /** A scope's status update (VAN-3031): the draft or the next edition at `status/<scope>`, edition n at `status/<scope>@<n>`. */
  | { readonly kind: 'status'; readonly at: string; readonly part?: string }
  /** A program (VAN-0003): one scope's card at `program/<scope>`, with every scope under it rolled up; `#<part>` reads one part, `#since` the change since the caller last read it. */
  | { readonly kind: 'program'; readonly scope: string; readonly part?: string }
  /** Agent runs (VAN-3074, VAN-3081): `runs/<scope>` a scope's or workspace's runs in a window (`#day:YYYY-MM-DD`, `#week:YYYY-MM-DD`, `mine` for the reader's own), `runs/~` every workspace the reader may open, `runs/estate` the estate, `runs/<run>` one run whole (`#events@<position>` reads on). */
  | { readonly kind: 'runs'; readonly id: string; readonly part?: string }
  /** Analytics (VAN-3081): `analytics/<zoom>` a week of counted facts for a scope, a workspace, `~`, or `estate` (`#mine`, `#week:YYYY-MM-DD`, `#agents`). */
  | { readonly kind: 'analytics'; readonly id: string; readonly part?: string }
  /** The hub's load (VAN-3107): `load` the last day, `load/7d` and `load/30d` longer; admins only. */
  | { readonly kind: 'load'; readonly hours?: LoadHours; readonly part?: string }
  /** The load budgets (VAN-3107): calls, changes, and items, each by name with warn and limit. */
  | { readonly kind: 'load-budgets'; readonly part?: string }
  /** How a space's service desk works (VAN-3223): its answers and its lists of steps; the caller's own desk with no space. */
  | { readonly kind: 'playbook'; readonly space?: string; readonly part?: string }
  /** The Control room (VAN-5048): who has what, what it costs, what fails, and what needs an admin; every system role, and whoever looks after a team as that team. */
  | { readonly kind: 'hub'; readonly part?: string }
  /** Under it, for a system role: `hub/people/<id>` one person and what each agent of theirs starts with, `hub/people/<id>/words` their own words, `hub/sources/<id>` one source of instructions, `hub/names` the names only an issue tracker mentioned. */
  | { readonly kind: 'hub-under'; readonly address: string; readonly part?: string }
  /** The Sprout section of Admin (VAN-5021): `admin/sprout`, and `admin/sprout/<page>` for each page under it; every system role reads it. */
  | { readonly kind: 'sprout-console'; readonly address: string; readonly part?: string }
  | { readonly kind: 'wakes'; readonly part?: string }
  /** A person's own friction score (VAN-3196): cards, questions, steps, filing, finders, and runs by day. */
  | { readonly kind: 'friction'; readonly part?: string }
  /** The friction points (VAN-3196): `friction/points` lists them, `friction/points/<slug>` is one, which a write adds or changes. */
  | { readonly kind: 'friction-points' }
  | { readonly kind: 'friction-point'; readonly slug: string }
  /** What changed each feature (VAN-3201): `features` counts them, and a write there ties past commits; `features/<key>` is one, with its items and its changes. */
  | { readonly kind: 'features'; readonly part?: string }
  | { readonly kind: 'feature'; readonly key: string; readonly part?: string }
  /** One thing in the estate's catalog, `catalog/<kind>/<key>`, read as the caller each time (VAN-3222): its facts, its history, and every item about it. The key is written as its web address writes it, so a `#` in one is `%23`. */
  | { readonly kind: 'catalog-thing'; readonly thing: ThingRef; readonly part?: string }
  | { readonly kind: 'hub-settings'; readonly part?: string }
  /** The organization's time settings (VAN-3095): expected hours, categories, and each program's charge lines. */
  | { readonly kind: 'time'; readonly part?: string }
  /** A timesheet (VAN-3095): `timesheet` the caller's week now, `timesheet/<YYYY-MM-DD>` the week holding a day, `timesheet/<YYYY-MM>` a month; `/<person>` after it reads another person's, for whoever may. */
  | { readonly kind: 'timesheet'; readonly period?: string; readonly person?: string; readonly part?: string }
  /** Utilization (VAN-3097): `utilization/<zoom>` hours from the time system over capacity, a month or a week (`#month:YYYY-MM`, `#week:YYYY-MM-DD`, `#people`). */
  | { readonly kind: 'utilization'; readonly id: string; readonly part?: string }
  /** The glossary (VAN-3099): every term the reader sees at `glossary`, the terms that reach a workspace nearest first at `glossary/<workspace>`; `#<word>` reads one word. */
  | { readonly kind: 'glossary'; readonly workspace?: string; readonly part?: string }
  /** The templates pages are made from (VAN-3046): the ones the reader may use at `page-templates`, and one with how to fill it at `page-templates/<name>`. */
  | { readonly kind: 'page-templates'; readonly ref?: string; readonly part?: string }
  /** What shapes Sprout (VAN-5042): `sprout` its settings, `instructions[/<workspace>|/@me]` its instruction layers, `skills[/<space>/<name>]` the skills written here. `path` is the whole address. */
  | { readonly kind: 'sprout'; readonly path: string; readonly part?: string }
  /** The reader's own day (VAN-3157): `day` today, `day/<YYYY-MM-DD>` another; `#<HH:MM>` reads a chapter in full, `#transcript:<ref>` a meeting's transcript. */
  | { readonly kind: 'day'; readonly day?: string; readonly part?: string }
  /** A Word, Excel, or PowerPoint file in the reader's own store (VAN-5028): `files/<id>`, by the id the store gives it, read as text, and a Word or Excel file changed by it, through the runtime's gate. */
  | { readonly kind: 'file'; readonly id: string; readonly part?: string }
  /** The Goals place (VAN-5054): `goals` the cut it opens on for the caller, `goals/mine`, `goals/<scope>`, `goals/everyone`; `#<year>` names a year. */
  | { readonly kind: 'goals'; readonly cut?: string; readonly part?: string }
  /** A person's page (VAN-5102): `people/<address>`, or `people/@me` for the caller's own, with what is close and what to try. `people` lists everyone by team, and `people/<workspace>` who runs a space and who works in it. */
  | { readonly kind: 'person'; readonly who?: string; readonly part?: string }
  /** A space's front door (VAN-3155): `request/<space>`, or `request/<PREFIX>` for one kind of request. Its read says what it takes; a find in it says what already answers a draft. `request` alone lists every space that takes one from the reader. */
  | { readonly kind: 'request'; readonly at?: string }
  /** What to read before work on one thing (VAN-3047), bounded: `reading/<space>/<document>#<box>`, `reading/<host>/<owner>/<repository>`, or `reading/<KEY>`. Its `#` is part of what it is about. */
  | { readonly kind: 'reading'; readonly of: string }
  /** What one thing rests on, and what falls if it is false (VAN-3221): `why/SHOP-2001`, `breaks/shop/salt#claims.low-salt`. Its `#` is part of what it is about. */
  | { readonly kind: 'why' | 'breaks'; readonly of: string }
  /** Every claim whose reason moved, in every space the reader opens or in one, a page at a time. */
  | { readonly kind: 'stale'; readonly space?: string; readonly part?: string }
  /** The caller's own work across every workspace: what they own, what their agents work now, what waits on them, what they watch, and what is due. `#requests` is everything they asked for (VAN-3155), a page at a time. */
  | { readonly kind: 'mine'; readonly part?: string }
  /** A set of items named by the item query (VAN-3042): `?owner: me state: open`. Its `#` is part of the query. */
  | { readonly kind: 'ask'; readonly text: string }
  /** The saved queries, yours first; a write to `queries/<slug>` saves one. */
  | { readonly kind: 'queries' }
  /** One saved query, `queries/<slug>`: its read is its text, its outline its items. */
  | { readonly kind: 'query'; readonly slug: string }
  /** A workspace; its parts are its goals for a year (VAN-3085), `#goals` for this year or `#goals:2027`, its Orchestrate (VAN-3126, VAN-3180), `#orchestrate` or `#orchestrate:everything`, with `#map` its old name, and its unused setup (VAN-3179), `#unused` or `#unused:30`. */
  | { readonly kind: 'workspace'; readonly workspace: string; readonly part?: string }
  | { readonly kind: 'document'; readonly workspace: string; readonly document: string; readonly part?: string }
  | { readonly kind: 'page'; readonly workspace: string; readonly document: string; readonly page: string; readonly part?: string }
  /** A workspace's journal (VAN-3083): its days, newest first; `#2026-11` or `#2026-11-01..2026-11-30` narrows to a range of days. */
  | { readonly kind: 'journal'; readonly workspace: string; readonly part?: string }
  /** One day of a workspace's journal, `<workspace>/journal/YYYY-MM-DD`; a day with no page reads as empty. */
  | { readonly kind: 'journal-day'; readonly workspace: string; readonly day: string; readonly part?: string }
  /** A workspace's dashboards (VAN-5058): `<workspace>/dashboards` lists them; a write to `<workspace>/dashboards/<slug>` makes one. */
  | { readonly kind: 'dashboards'; readonly workspace: string }
  /** One dashboard, `<workspace>/dashboards/<slug>`: its name and widgets in order, as YAML. */
  | { readonly kind: 'dashboard'; readonly workspace: string; readonly slug: string }
  | { readonly kind: 'registry'; readonly prefix: string; readonly part?: string }
  | { readonly kind: 'record'; readonly ref: string; readonly part?: string }
  /** A kind's list of items (VAN-3144), `<workspace>/work/<kind>`: `prefix` is the kind's address, `<workspace>/<kind>`. A code that was once a kind's prefix reads the same list, once the hub knows it names a kind and not a registry. */
  | { readonly kind: 'kind'; readonly prefix: string; readonly part?: string }
  /** An item's key, once the hub knows its prefix names a kind. */
  | { readonly kind: 'item'; readonly key: string; readonly part?: string };

/** The caller's own work across every workspace, in an address. */
export const MINE = '@me';
/** The one part of `@me`: everything the caller asked for (VAN-3155 point 14), `requests`, or `requests:2` for its next page. */
export const REQUESTS_PART = /^requests(?::([1-9]\d{0,3}))?$/;


/** A workspace's goals, for this year or a year it names. */
export const GOALS_PART = /^goals(?::(\d{4}))?$/;
/** A person's pack for a round of a checkpoint (VAN-3161), at their personal workspace: `#goals.mid-year`, or a round it names, a year or a week's Monday. */
export const PACK_PART = /^goals\.([a-z][a-z0-9-]*)(?::(\d{4}(?:-\d{2}-\d{2})?))?$/;

/** A page of a workspace's documents (VANW-912): from the nth, counted from 1, in the order its outline lists them. */
export const DOCUMENTS_PART = /^documents(?::(\d{1,6}))?$/;

/** A workspace's unused setup (VAN-3179 point 8), over 90 days or the days it names. */
export const UNUSED_PART = /^unused(?::(\d{1,4}))?$/;

/** How much of a workspace's estate is documented, fresh, and owned (VAN-0004), and what lacks what. */
export const COVERAGE_PART = /^coverage$/;

/** The rules a workspace's kinds hold (VAN-3176), with how each stands. */
export const RULES_PART = /^rules$/;

/** A workspace's map (VAN-3126): Mine or Ours, or Everything, and a lane to open. */
export const MAP_PART = /^(?:orchestrate|map)(?::(mine|ours|everything))?(?::(.+))?$/;

/** A thing's permanent address: x/ and its id. */
const PERMANENT = /^x\/[A-Za-z0-9_-]{8,64}$/;

/** A record's citation or an item's key: they share one namespace of prefixes, and the hub tells them apart by the prefix. */
export const RECORD = /^[A-Z][A-Z0-9]{1,11}-\d{1,9}$/;

/** A key as its web address writes it, read back; one written plainly reads as it stands. */
function unwritten(key: string): string {
  try {
    return decodeURIComponent(key);
  } catch {
    return key;
  }
}

export function parseAddress(text: string | undefined): Address {
  const raw = (text ?? '').trim();
  if (raw === '' || raw === '/') return { kind: 'root' };
  if (raw.startsWith('?')) return { kind: 'ask', text: raw.slice(1).trim() };
  // A person pastes a chat's web address; it is read where every chat is.
  const chat = chatOfLink(raw);
  if (chat) return { kind: 'sprout', path: `chats/${chat}` };
  const hash = raw.indexOf('#');
  const head = (hash < 0 ? raw : raw.slice(0, hash)).replace(/^\/+|\/+$/g, '');
  const part = hash < 0 ? undefined : raw.slice(hash + 1).trim() || undefined;
  const withPart = part === undefined ? {} : { part };
  if (head === 'guide' || head === 'schema') return { kind: head, ...withPart };
  if (head === 'help') return { kind: 'help', ...withPart };
  if (head.startsWith('help/')) return { kind: 'help', page: head.slice('help/'.length), ...withPart };
  if (PERMANENT.test(head)) return { kind: 'permanent', id: head.slice(2), ...withPart };
  if (head === 'scopes') return { kind: 'scopes', ...withPart };
  if (head.startsWith('scopes/')) return { kind: 'scope', id: head.slice('scopes/'.length), ...withPart };
  if (head === 'standard') return { kind: 'standards', ...withPart };
  if (head === 'policies') return { kind: 'policies', ...withPart };
  if (head === 'steering') return { kind: 'steering', ...withPart };
  if (head === 'analytics-grants') return { kind: 'analytics-grants', ...withPart };
  if (head === 'governance') return { kind: 'governance', ...withPart };
  if (head === 'favorites') return { kind: 'favorites', ...withPart };
  if (head.startsWith('standard/')) return { kind: 'standard', scope: head.slice('standard/'.length), ...withPart };
  if (head === 'conflicts') return { kind: 'conflicts', ...withPart };
  if (head === 'time') return { kind: 'time', ...withPart };
  if (head === 'load') return { kind: 'load', ...withPart };
  if (head === HUB_SETTINGS) return { kind: 'hub-settings', ...withPart };
  if (head === 'hub') return { kind: 'hub', ...withPart };
  if (head.startsWith('hub/people/') || head.startsWith('hub/sources/') || head === 'hub/names') return { kind: 'hub-under', address: head, ...withPart };
  if (head === 'admin/sprout' || head.startsWith('admin/sprout/')) return { kind: 'sprout-console', address: head, ...withPart };
  if (head === 'wakes') return { kind: 'wakes', ...withPart };
  if (head === 'friction') return { kind: 'friction', ...withPart };
  if (head === 'features') return { kind: 'features', ...withPart };
  if (head.startsWith('features/')) return { kind: 'feature', key: head.slice('features/'.length), ...withPart };
  const thing = /^catalog\/([a-z][a-z0-9_]*)\/(.+)$/.exec(head);
  if (thing) return { kind: 'catalog-thing', thing: { kind: thing[1]!, key: unwritten(thing[2]!) }, ...withPart };
  if (head === 'friction/points') return { kind: 'friction-points' };
  if (head.startsWith('friction/points/') && head.length > 'friction/points/'.length) return { kind: 'friction-point', slug: head.slice('friction/points/'.length) };
  if (head === 'playbook') return { kind: 'playbook', ...withPart };
  const book = /^playbook\/([a-z0-9][a-z0-9-]*)$/.exec(head);
  if (book) return { kind: 'playbook', space: book[1]!, ...withPart };
  if (head === LOAD_BUDGETS) return { kind: 'load-budgets', ...withPart };
  if (head.startsWith('load/')) {
    const hours = LOAD_WINDOWS[head.slice('load/'.length) as keyof typeof LOAD_WINDOWS];
    if (!hours) throw badRequest(`${raw} is not an address; the load is load, load/7d, or load/30d, and its budgets load/budgets`);
    return { kind: 'load', ...(hours === 24 ? {} : { hours }), ...withPart };
  }
  if (head === 'timesheet' || head.startsWith('timesheet/')) {
    const [period, person, ...more] = head.split('/').slice(1);
    if (more.length) throw badRequest(`${raw} is not an address; a timesheet is timesheet/<period> or timesheet/<period>/<person>`);
    return { kind: 'timesheet', ...(period ? { period } : {}), ...(person ? { person } : {}), ...withPart };
  }
  if (head === 'day') return { kind: 'day', ...withPart };
  if (head.startsWith('day/') && head.length > 'day/'.length) return { kind: 'day', day: head.slice('day/'.length), ...withPart };
  if (head === 'people') return { kind: 'person', ...withPart };
  if (head.startsWith('people/') && head.length > 'people/'.length) return { kind: 'person', who: head.slice('people/'.length), ...withPart };
  if (isSproutAddress(head)) return { kind: 'sprout', path: head.replace(/\/+$/, ''), ...withPart };
  if (head.startsWith('files/') && head.length > 'files/'.length) return { kind: 'file', id: head.slice('files/'.length), ...withPart };
  if (head === 'glossary') return { kind: 'glossary', ...withPart };
  if (head === 'page-templates') return { kind: 'page-templates', ...withPart };
  if (head.startsWith('page-templates/') && head.length > 'page-templates/'.length) return { kind: 'page-templates', ref: head.slice('page-templates/'.length), ...withPart };
  if (head.startsWith('glossary/') && head.length > 'glossary/'.length) return { kind: 'glossary', workspace: head.slice('glossary/'.length), ...withPart };
  if (head === 'goals') return { kind: 'goals', ...withPart };
  if (head.startsWith('goals/') && head.length > 'goals/'.length) return { kind: 'goals', cut: head.slice('goals/'.length), ...withPart };
  if (head === 'request') return { kind: 'request' };
  if (head.startsWith('request/') && head.length > 'request/'.length) return { kind: 'request', at: head.slice('request/'.length) };
  if (head === 'reading' || head.startsWith('reading/')) return { kind: 'reading', of: `${head.slice('reading/'.length)}${part === undefined ? '' : `#${part}`}` };
  const about = /^(why|breaks)(?:\/|$)/.exec(head);
  if (about) return { kind: about[1] as 'why' | 'breaks', of: `${head.slice(about[0].length)}${part === undefined ? '' : `#${part}`}` };
  if (head === 'stale') return { kind: 'stale', ...withPart };
  if (head.startsWith('stale/') && head.length > 'stale/'.length) return { kind: 'stale', space: head.slice('stale/'.length), ...withPart };
  if (head === 'queries') return { kind: 'queries' };
  if (head.startsWith('queries/') && head.length > 'queries/'.length) return { kind: 'query', slug: head.slice('queries/'.length) };
  if (head.startsWith('status/') && head.length > 'status/'.length) return { kind: 'status', at: head.slice('status/'.length), ...withPart };
  if (head.startsWith('program/') && head.length > 'program/'.length) return { kind: 'program', scope: head.slice('program/'.length), ...withPart };
  if (head.startsWith('runs/') && head.length > 'runs/'.length) return { kind: 'runs', id: head.slice('runs/'.length), ...withPart };
  if (head.startsWith('analytics/') && head.length > 'analytics/'.length) return { kind: 'analytics', id: head.slice('analytics/'.length), ...withPart };
  if (head.startsWith('utilization/') && head.length > 'utilization/'.length) return { kind: 'utilization', id: head.slice('utilization/'.length), ...withPart };
  // No workspace slug starts with @, so the caller's own work never shadows one.
  if (head === MINE) {
    if (part !== undefined && !REQUESTS_PART.test(part)) throw badRequest(`${MINE} has one part, ${MINE}#requests: every request you asked or joined, a page at a time (${MINE}#requests:2); vantage_outline ${MINE} lists your work`);
    return { kind: 'mine', ...withPart };
  }
  if (head === 'exceptions') return { kind: 'exceptions', ...withPart };
  if (head.startsWith('exceptions/')) {
    const n = Number(head.slice('exceptions/'.length));
    if (!Number.isInteger(n) || n < 1) throw badRequest(`${raw} is not an address; an exception is exceptions/<number>`);
    return { kind: 'exception', number: n, ...withPart };
  }
  if (head === 'showcases') return { kind: 'showcases', ...withPart };
  if (head.startsWith('showcases/')) {
    const workspace = head.slice('showcases/'.length);
    if (!workspace || workspace.includes('/')) throw badRequest(`${raw} is not an address; a space's showcases are showcases/<space>`);
    return { kind: 'showcases', workspace, ...withPart };
  }
  if (head === 'delegations') return { kind: 'delegations', ...withPart };
  if (head.startsWith('delegations/')) {
    const n = Number(head.slice('delegations/'.length));
    if (!Number.isInteger(n) || n < 1) throw badRequest(`${raw} is not an address; a standing delegation is delegations/<number>`);
    return { kind: 'delegation', number: n, ...withPart };
  }
  if (head === 'routines') return { kind: 'routines', ...withPart };
  if (head.startsWith('routines/')) {
    const n = Number(head.slice('routines/'.length));
    if (!Number.isInteger(n) || n < 1) throw badRequest(`${raw} is not an address; a delegation job is routines/<number>`);
    return { kind: 'routine', number: n, ...withPart };
  }
  if (head === 'jobs') return { kind: 'jobs' };
  if (head.startsWith('jobs/')) return { kind: 'jobs', name: head.slice('jobs/'.length) };
  if (head === 'installs') return { kind: 'installs', ...withPart };
  if (head.startsWith('installs/')) {
    const id = head.slice('installs/'.length);
    if (!/^ins_[0-9a-z]+$/.test(id)) throw badRequest(`${raw} is not an address; a job install is installs/<id>, such as installs/ins_01h...`);
    return { kind: 'install', id, ...withPart };
  }
  if (head === 'budgets') return { kind: 'budgets', ...withPart };
  if (head.startsWith('conflicts/')) {
    const n = Number(head.slice('conflicts/'.length));
    if (!Number.isInteger(n) || n < 1) throw badRequest(`${raw} is not an address; a conflict is conflicts/<number>`);
    return { kind: 'conflict', number: n, ...withPart };
  }
  if (head.startsWith('adr:') && isUlid(head.slice(4))) return { kind: 'record', ref: head, ...withPart };
  if (RECORD.test(head)) return { kind: 'record', ref: head, ...withPart };
  if (PREFIX_PATTERN.test(head)) return { kind: 'registry', prefix: head, ...withPart };
  const [workspace, document, ...rest] = head.split('/');
  if (!workspace) throw badRequest(`${raw} is not an address`);
  if (document === undefined) {
    if (part !== undefined && !GOALS_PART.test(part) && !PACK_PART.test(part) && !MAP_PART.test(part) && !DOCUMENTS_PART.test(part) && !UNUSED_PART.test(part) && !RULES_PART.test(part) && !COVERAGE_PART.test(part)) throw badRequest(`a space has six parts: its goals for a year (${workspace}#goals:${new Date().getUTCFullYear()}, and a checkpoint's pack at ${workspace}#goals.<checkpoint>, guide#goals), its Orchestrate (${workspace}#orchestrate or ${workspace}#orchestrate:everything, guide#orchestrate), its documents from the nth (${workspace}#documents:61), its setup nobody used (${workspace}#unused, or #unused:30 for 30 days, guide#unused-setup), how much of it is documented, fresh, and owned (${workspace}#coverage, guide#dark-spots), and the rules its kinds hold (${workspace}#rules, guide#rules); for anything else name a document: ${workspace}/<document>#${part}`);
    return { kind: 'workspace', workspace, ...withPart };
  }
  if (!document) throw badRequest(`${raw} is not an address`);
  if (document === JOURNAL) {
    if (!rest.length) return { kind: 'journal', workspace, ...withPart };
    if (rest.length === 1) return { kind: 'journal-day', workspace, day: requireDay(rest[0]!), ...withPart };
    throw badRequest(`${raw} is not an address; a journal day is ${workspace}/${JOURNAL}/YYYY-MM-DD`);
  }
  if (document === DASHBOARDS) {
    if (part !== undefined) throw badRequest(`a dashboard has no parts; read ${head} whole, or vantage_outline it`);
    if (!rest.length) return { kind: 'dashboards', workspace };
    if (rest.length === 1 && rest[0]) return { kind: 'dashboard', workspace, slug: rest[0] };
    throw badRequest(`${raw} is not an address; a dashboard is ${workspace}/${DASHBOARDS}/<slug>`);
  }
  if (document === WORK && rest.length === 1 && rest[0]) return { kind: 'kind', prefix: `${workspace}/${rest[0]}`, ...withPart };
  if (rest.length) return { kind: 'page', workspace, document, page: rest.join('/'), ...withPart };
  return { kind: 'document', workspace, document, ...withPart };
}

/** The word that names a space's work in an address: `<workspace>/work/<kind>` is a kind's list. */
export const WORK = 'work';

/** The address of a kind's list, from the kind's own address; a code that was a kind's prefix stands as it is. */
export const listAddress = (kind: string): string => (kind.includes('/') ? `${kind.slice(0, kind.indexOf('/'))}/${WORK}/${kind.slice(kind.indexOf('/') + 1)}` : kind);

/** An address as text, without its part. */
export function thingAddress(a: Address): string {
  switch (a.kind) {
    case 'root':
      return '';
    case 'permanent':
      return `x/${a.id}`;
    case 'guide':
    case 'schema':
    case 'scopes':
      return a.kind;
    case 'help':
      return a.page ? `help/${a.page}` : 'help';
    case 'scope':
      return `scopes/${a.id}`;
    case 'standards':
      return 'standard';
    case 'policies':
    case 'steering':
    case 'analytics-grants':
    case 'governance':
      return a.kind;
    case 'favorites':
      return 'favorites';
    case 'standard':
      return `standard/${a.scope}`;
    case 'conflicts':
      return 'conflicts';
    case 'conflict':
      return `conflicts/${a.number}`;
    case 'exceptions':
      return 'exceptions';
    case 'exception':
      return `exceptions/${a.number}`;
    case 'showcases':
      return a.workspace ? `showcases/${a.workspace}` : 'showcases';
    case 'delegations':
      return 'delegations';
    case 'delegation':
      return `delegations/${a.number}`;
    case 'routines':
    case 'budgets':
    case 'installs':
      return a.kind;
    case 'jobs':
      return a.name ? `jobs/${a.name}` : 'jobs';
    case 'install':
      return `installs/${a.id}`;
    case 'routine':
      return `routines/${a.number}`;
    case 'time':
      return 'time';
    case 'load':
      return loadAddress(a.hours);
    case 'load-budgets':
      return LOAD_BUDGETS;
    case 'playbook':
      return a.space ? `playbook/${a.space}` : 'playbook';
    case 'hub':
      return 'hub';
    case 'hub-under':
    case 'sprout-console':
      return a.address;
    case 'wakes':
      return 'wakes';
    case 'friction':
      return 'friction';
    case 'features':
      return 'features';
    case 'feature':
      return `features/${a.key}`;
    case 'catalog-thing':
      return thingPath(a.thing);
    case 'friction-points':
      return 'friction/points';
    case 'friction-point':
      return `friction/points/${a.slug}`;
    case 'hub-settings':
      return HUB_SETTINGS;
    case 'timesheet':
      return ['timesheet', a.period, a.person].filter(Boolean).join('/');
    case 'page-templates':
      return a.ref ? `page-templates/${a.ref}` : 'page-templates';
    case 'glossary':
      return a.workspace ? `glossary/${a.workspace}` : 'glossary';
    case 'sprout':
      return a.path;
    case 'file':
      return `files/${a.id}`;
    case 'person':
      return a.who ? `people/${a.who}` : 'people';
    case 'day':
      return a.day ? `day/${a.day}` : 'day';
    case 'goals':
      return a.cut ? `goals/${a.cut}` : 'goals';
    case 'request':
      return a.at ? `request/${a.at}` : 'request';
    case 'reading':
      return `reading/${a.of}`;
    case 'why':
    case 'breaks':
      return `${a.kind}/${a.of}`;
    case 'stale':
      return a.space ? `stale/${a.space}` : 'stale';
    case 'mine':
      return MINE;
    case 'ask':
      return `?${a.text}`;
    case 'queries':
      return 'queries';
    case 'query':
      return `queries/${a.slug}`;
    case 'status':
      return `status/${a.at}`;
    case 'program':
      return `program/${a.scope}`;
    case 'runs':
      return `runs/${a.id}`;
    case 'analytics':
      return `analytics/${a.id}`;
    case 'utilization':
      return `utilization/${a.id}`;
    case 'workspace':
      return a.workspace;
    case 'document':
      return `${a.workspace}/${a.document}`;
    case 'page':
      return `${a.workspace}/${a.document}/${a.page}`;
    case 'journal':
      return `${a.workspace}/${JOURNAL}`;
    case 'journal-day':
      return `${a.workspace}/${JOURNAL}/${a.day}`;
    case 'dashboards':
      return `${a.workspace}/${DASHBOARDS}`;
    case 'dashboard':
      return `${a.workspace}/${DASHBOARDS}/${a.slug}`;
    case 'registry':
      return a.prefix;
    case 'record':
      return a.ref;
    case 'kind':
      return listAddress(a.prefix);
    case 'item':
      return a.key;
  }
}

export function partOf(a: Address): string | undefined {
  return 'part' in a ? a.part : undefined;
}
