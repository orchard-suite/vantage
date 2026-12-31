/**
 * One stack of instructions for every agent (ORC-0080 point 7), worked out
 * here and nowhere else, from three questions. A laptop, a conversation
 * the hub opens, a builder, and a job all ask it.
 *
 * - Who (stack-who.ts), the same for a whole conversation: the
 *   organization's layer, the persona, the layers the estate's shed hands
 *   out with the tools, broadest first, and a person's own words last.
 * - Where (stack-where.ts), the only part that changes: the space the work
 *   is in, then the area in it. In no space there is none.
 * - What for: the chief of staff's brief, in the conversation that is one.
 *
 * The runtime's own words come before all of it and are the runtime's:
 * Claude Code's with the agent template's, or Sprout's kernel. Each part
 * says its version, so a session can say which version of each it ran.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { memberWorkspaces } from '../authz.ts';
import { sha256 } from '../crypto.ts';
import { maybe } from '../db/db.ts';
import { BUDGET } from '@vantage/mcp';
import { STANDING_MAX } from '../prefs/model.ts';
import { entryHanded, personHanded, type Handed } from '../toolshed/handed.ts';
import { jobWho, ownWho } from './named-builders.ts';
import type { PersonaFell } from './contract.ts';
import { liveLayers } from './layers.ts';
import { isWhere, stackText, whereText, type StackPart } from './stack-text.ts';
import { whereParts, type WherePart } from './stack-where.ts';
import { builderWho, handedWho, hashed, personWho, type Who } from './stack-who.ts';
import type { Trial } from './watch/trials.ts';

export { stackText, type StackLayer, type StackPart } from './stack-text.ts';
export { factsText } from './stack-who.ts';

/** What the chief of staff's part is named. */
export const CHIEF = 'chief-of-staff';

/**
 * A stack: each part in order, the whole as one text, and a version that
 * moves when any part does. `shared` is all of Who and what the
 * conversation is for, the same wherever a session of theirs works;
 * `session` is Where alone. A laptop keeps the first in the memory file
 * every session loads, and hands each session the second as it starts, so
 * two sessions in two spaces never read each other's.
 */
export interface Stack {
  readonly parts: readonly StackPart[];
  readonly text: string;
  readonly version: string;
  readonly shared: string;
  readonly session: string;
  /** The entries of the shed it comes from, which the tools come from too. */
  readonly handed: Handed;
  /** Layers the shed hands out that hold no text here. */
  readonly missing: readonly string[];
  /** The parts of it that are where the work is, by the space or area each is. */
  readonly where: readonly WherePart[];
  readonly called?: string;
  readonly fell?: PersonaFell;
}

const SESSION = 'The instructions of where this session works.';

/** The stack of one conversation, in the one order every agent reads. */
async function compose(who: Who, where: readonly WherePart[], role: readonly StackPart[]): Promise<Stack> {
  const own = who.parts.filter((x) => x.layer === 'person');
  const parts: StackPart[] = [...who.parts.filter((x) => x.layer !== 'person'), ...where.map(({ layer, name, version, text }) => ({ layer, name, version, text })), ...own, ...role];
  const text = stackText(parts);
  return {
    parts,
    text,
    version: (await sha256(text)).slice(0, 16),
    shared: stackText(parts.filter((x) => !isWhere(x))),
    session: whereText(where, SESSION),
    handed: who.handed,
    missing: who.missing,
    where,
    ...(who.called ? { called: who.called } : {}),
    ...(who.fell ? { fell: who.fell } : {}),
  };
}

/** The space or area work is in, by its slug or its id; none is nowhere. */
export interface WorkAt {
  readonly space?: string | undefined;
  readonly workspaceId?: string | undefined;
}

const placeOf = async (ctx: AppContext, p: Principal, { space, workspaceId }: WorkAt): Promise<string | undefined> =>
  workspaceId ?? (space ? (await maybe<{ id: string }>(ctx.db, 'select id from workspaces where org_id = $1 and slug = $2 and disabled_at is null', [p.orgId, space]))?.id : undefined);

/** The layers of where the work is; none for nowhere, or a place the reader may not open. */
async function whereAt(ctx: AppContext, p: Principal, at: WorkAt): Promise<WherePart[]> {
  const id = await placeOf(ctx, p, at);
  return id ? whereParts(ctx, p.orgId, id, p) : [];
}

/** What a person's conversation reads. */
export interface PersonAsk extends WorkAt {
  /** The persona it names, when it names one. */
  readonly persona?: string | null;
  /** The trials a check answers under, in place of the person's own. */
  readonly trials?: readonly Trial[];
  /** The brief it is their chief of staff by. */
  readonly chief?: string | undefined;
}

export async function personStack(ctx: AppContext, p: Principal, o: PersonAsk = {}): Promise<Stack> {
  const [who, where] = await Promise.all([personWho(ctx, p, o), whereAt(ctx, p, o)]);
  return compose(who, where, o.chief ? await hashed('role', CHIEF, o.chief) : []);
}

/** What a builder reads as it works for p: its own entry's layers, and where its work is. None of p's own words. One the shed does not declare, or no name at all, reads in a person's own space the layers that person is handed, which its tools come from too, and anywhere else the organization's layer and where it works. */
export async function builderStack(ctx: AppContext, p: Principal, builder: string | undefined, at: WorkAt = {}): Promise<Stack> {
  const workspaceId = await placeOf(ctx, p, at);
  const [named, where] = await Promise.all([builder ? builderWho(ctx, p.orgId, builder) : undefined, whereAt(ctx, p, { workspaceId })]);
  const who = named ?? (workspaceId ? await ownWho(ctx, p.orgId, workspaceId) : undefined) ?? (await handedWho(ctx, p.orgId, { entries: [], layers: [] }));
  return compose(who, where, []);
}

/** What a job reads: nobody's own words, and the layer of the space or area it is installed in. A run it makes for one person is in no space, and reads the layers that person is handed. */
export async function jobStack(ctx: AppContext, orgId: string, workspaceId: string, person?: string): Promise<Stack> {
  if (person) return compose(await handedWho(ctx, orgId, await personHanded(ctx, orgId, person)), [], []);
  const [who, where] = await Promise.all([jobWho(ctx, orgId, workspaceId), whereParts(ctx, orgId, workspaceId, undefined)]);
  return compose(who, where, []);
}

/** What anyone an entry of the shed names is handed, with nobody's own words: how an admin sees a role. Undefined for no such entry. */
export async function entryStack(ctx: AppContext, p: Principal, entry: string, at: WorkAt = {}): Promise<Stack | undefined> {
  const has = await entryHanded(ctx, p.orgId, entry);
  return has ? compose(await handedWho(ctx, p.orgId, has), await whereAt(ctx, p, at), []) : undefined;
}

/** The room a person's own standing instructions have (VAN-0027): what the stack's budget leaves after every other layer, in the widest space they belong to, and never more than a person's layer holds. */
export interface StandingRoom {
  /** The characters every layer but the person's own words takes. */
  readonly above: number;
  /** The stack's budget, in characters of layer text. */
  readonly budget: number;
  /** The most the person's own layer may hold to save. */
  readonly room: number;
}

/** The most any space a person belongs to adds to their stack: its layer, and the longest of its areas'. */
async function widestWhere(ctx: AppContext, p: Principal): Promise<number> {
  const mine = (await memberWorkspaces(ctx.db, p)).filter((w) => w.kind !== 'personal' && !(w.area_of && w.owner_user_id));
  const size = new Map((await liveLayers(ctx.db, p.orgId, mine.map((w) => w.id))).map((l) => [l.id, l.text.trim().length]));
  return Math.max(0, ...mine.map((w) => (size.get(w.id) ?? 0) + (w.area_of ? (size.get(w.area_of) ?? 0) : 0)));
}

export async function standingRoom(ctx: AppContext, p: Principal): Promise<StandingRoom> {
  const [{ parts }, where] = await Promise.all([personWho(ctx, p), widestWhere(ctx, p)]);
  const above = where + parts.filter((x) => !(x.layer === 'person' && x.name === 'standing')).reduce((n, x) => n + x.text.length, 0);
  const budget = BUDGET.standing.stack;
  return { above, budget, room: Math.max(0, Math.min(STANDING_MAX, budget - above)) };
}

/**
 * Why a save of the person's own layer at `size` characters is refused, or nothing when it fits.
 * `held` is what it holds now: a layer above can grow and leave less room than that, and then the
 * person may still mend theirs, as long as it does not grow (VAN-0027).
 */
export function overRoom(r: StandingRoom, size: number, held = 0): string | undefined {
  if (size <= r.room || (held <= STANDING_MAX && size <= held)) return undefined;
  return r.room < STANDING_MAX
    ? `your agents read at most ${r.budget} characters of instructions in all (VAN-0027); the layers beside yours take ${r.above}, so yours may hold ${r.room}, and these have ${size}. Cut ${size - r.room} first`
    : `standing instructions hold at most ${STANDING_MAX} characters to save; these have ${size}. Trim them first`;
}
