/**
 * A space's instructions, as an agent's work first goes there (ORC-0080
 * point 7). The hub's own tool answer carries them, whichever door the
 * call came through, so a laptop, a hosted conversation, a builder, and an
 * agent with no plugin all hear them alike, before their next step. Only a
 * thing in one space counts: a hub-wide search, a list of every space, and
 * the caller's own work bring none.
 */
import type { AppContext } from '../context.ts';
import { hostedConversation, isAgent, type Principal } from '../auth/principal.ts';
import { maybe } from '../db/db.ts';
import { placedByRef } from '../decisions/repo.ts';
import { whereText, type StackPart } from '../sprout/stack-text.ts';
import { layerRun, nowHolds, whereParts, type WherePart } from '../sprout/stack-where.ts';
import { parseAddress, type Address } from '../text/address.ts';
import { placeAddress } from '../text/items.ts';
import { PERSONAL } from '../text/workspace-at.ts';
import { itemByKeyRead } from '../tracking/keys.ts';
import { kindNamed } from '../tracking/kinds.ts';

/** The arguments that name a thing or a space, in every tool; the rest are words. */
const NAMES: ReadonlySet<string> = new Set(['address', 'addresses', 'in', 'workspace', 'space', 'item', 'record', 'registry', 'slug']);
/** Arguments that hold entries with names of their own. */
const LISTS: ReadonlySet<string> = new Set(['edits', 'writes', 'actions', 'reads']);
/** The most things of one call looked up: a call reads few spaces, however many things it names. */
const MOST = 40;

/** Every name a call's arguments give. */
export function namedIn(tool: string, args: Readonly<Record<string, unknown>>): string[] {
  const out = new Set<string>();
  const take = (v: unknown): void => {
    if (typeof v === 'string' && v.trim()) out.add(v.trim());
    else if (Array.isArray(v)) v.forEach(take);
  };
  const walk = (o: Readonly<Record<string, unknown>>): void => {
    for (const [k, v] of Object.entries(o)) {
      if (LISTS.has(k) && Array.isArray(v)) v.forEach((e) => e && typeof e === 'object' && walk(e as Record<string, unknown>));
      // A slug names a space only to the tool that works on spaces.
      else if (NAMES.has(k) && (k !== 'slug' || tool === 'vantage_workspaces')) take(v);
    }
  };
  walk(args);
  return [...out].slice(0, MOST);
}

/** The space a placed address is in, by id; none for the hub's own things, and the caller's personal space, which has no layer. */
async function workspaceIn(ctx: AppContext, p: Principal, a: Address): Promise<string | undefined> {
  const bySlug = async (slug: string | undefined): Promise<string | undefined> => (slug && slug !== PERSONAL ? (await maybe<{ id: string }>(ctx.db, 'select id from workspaces where org_id = $1 and slug = $2', [p.orgId, slug]))?.id : undefined);
  switch (a.kind) {
    case 'item': {
      const id = await itemByKeyRead(ctx.db, p.orgId, a.key);
      return id ? (await maybe<{ workspace_id: string }>(ctx.db, 'select workspace_id from item_rows where id = $1', [id]))?.workspace_id : undefined;
    }
    case 'record':
      return (await placedByRef(ctx.db, p.orgId, a.ref))?.workspace_id;
    case 'registry':
      return (await maybe<{ workspace_id: string }>(ctx.db, 'select workspace_id from decision_registries where org_id = $1 and prefix = $2', [p.orgId, a.prefix]))?.workspace_id;
    case 'kind':
      return (await kindNamed(ctx.db, p.orgId, a.prefix))?.workspace_id;
    case 'request':
      return a.at ? ((await bySlug(a.at)) ?? (await kindNamed(ctx.db, p.orgId, a.at))?.workspace_id) : undefined;
    default:
      return 'workspace' in a ? bySlug(a.workspace) : undefined;
  }
}

/** The spaces and areas a call's names are in, by id, each once. A name that means nothing here is passed over: the tool itself says so. */
export async function spacesNamed(ctx: AppContext, p: Principal, names: readonly string[]): Promise<string[]> {
  const out = new Set<string>();
  for (const name of names) {
    try {
      const id = await workspaceIn(ctx, p, await placeAddress(ctx, p, parseAddress(name)));
      if (id) out.add(id);
    } catch {
      // No such place, or not theirs to open.
    }
  }
  return [...out];
}

/** Whether a caller is an agent in a conversation, which hears a layer once: never a person's browser, a script's token, a connector, or a module. */
const hears = (p: Principal): boolean => isAgent(p) && !p.connector && !p.module && !p.grader && (p.token?.kind !== 'automation' || hostedConversation(p.run) !== undefined);

/** The layers of these spaces the conversation does not hold yet, which it holds from now on. */
export async function newlyIn(ctx: AppContext, p: Principal, run: string, workspaces: readonly string[]): Promise<WherePart[]> {
  const parts = new Map<string, WherePart>();
  for (const id of workspaces) for (const x of await whereParts(ctx, p.orgId, id, p)) parts.set(x.workspaceId, x);
  return nowHolds(ctx.db, p.orgId, run, [...parts.values()]);
}

/** The words a conversation hears as its work goes somewhere new. */
export function arrived(parts: readonly StackPart[]): string {
  const names = parts.map((x) => x.name);
  const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : (names[0] ?? '');
  return whereText(parts, `Your work reached ${list}. These are the instructions there, and they hold for what you do there.`);
}

/** What a call's answer brings beside itself: the layers of the spaces it touched that the conversation had not heard. */
export function whereTouched(ctx: AppContext, p: Principal): (tool: string, args: Readonly<Record<string, unknown>>) => Promise<string | undefined> {
  return async (tool, args) => {
    const run = hears(p) ? layerRun(p) : undefined;
    const names = run ? namedIn(tool, args) : [];
    if (!run || !names.length) return undefined;
    try {
      const fresh = await newlyIn(ctx, p, run, await spacesNamed(ctx, p, names));
      if (!fresh.length) return undefined;
      ctx.log.info('instructions.where', { run, tool, spaces: fresh.map((x) => x.name) });
      return arrived(fresh);
    } catch (err) {
      // The answer stands without them: the next touch brings them.
      ctx.log.warn('instructions.where.failed', { run, tool, error: err instanceof Error ? err.message : String(err) });
      return undefined;
    }
  };
}
