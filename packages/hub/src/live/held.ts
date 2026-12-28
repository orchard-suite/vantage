/**
 * A call that waits for its person's Send (ORC-0068 point 3), and what its
 * card says: what will go, and to whom. The card is made from the call's
 * own inputs when it is held, so the person reads exactly what Send will
 * send. A hub tool's card speaks of the hub's own things; a gate tool's
 * card shows the call as its product will get it, since the hub knows no
 * product's words.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { requireWorkspace } from '../authz.ts';
import { publicationById } from '../publishing/repo.ts';
import type { HeldAct } from '../sprout/contract.ts';
import type { GateTool } from './session.ts';

type Args = Readonly<Record<string, unknown>>;

/** A held call: the tool, its inputs exactly, and its card. */
export interface Holding {
  readonly via: 'hub' | 'gate' | 'host';
  readonly tool: string;
  readonly args: Record<string, unknown>;
  /** The runtime's own id for the act it holds. */
  readonly gateAct?: string;
  readonly body: HeldAct;
}

/** Keeps a held call for its person, and answers what the agent reads in place of the call's answer. */
export type Hold = (h: Holding) => Promise<string>;

/** What the agent reads when its call is held. */
export const HELD =
  "This reaches other people, so it waits for the person's own Send. A card in the conversation shows them what will go, with Send and Cancel. Nothing has gone yet. Do not call it again and do not try another way: when they press Send, exactly this call is made, and you are told with their next message. Say in one line what waits on them.";

/** The most a card shows of one call; a longer one says it was cut. */
const LINES = 40;
const LINE_CHARS = 300;
const PEOPLE = 50;

const AUDIENCE: Readonly<Record<string, string>> = { org: 'people in the organization', public: 'anyone on the internet', external: 'people outside the organization' };

const str = (a: Args, k: string): string => (typeof a[k] === 'string' ? a[k] : '');
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const clip = (s: string): string => (s.length > LINE_CHARS ? `${s.slice(0, LINE_CHARS - 1)}…` : s);

function capped(lines: readonly string[]): string[] {
  const out = lines.slice(0, LINES).map(clip);
  return lines.length > LINES ? [...out, `And ${lines.length - LINES} more lines.`] : out;
}

const card = (title: string, to: readonly string[], lines: readonly string[]): HeldAct => ({ title: clip(title), to: [...new Set(to)].slice(0, PEOPLE).map(clip), lines: capped(lines) });

/** A value as lines a person reads: each name with its value, and what is inside it set in under it. */
export function outline(v: unknown, depth = 0): string[] {
  const pad = '  '.repeat(depth);
  if (v === null || typeof v !== 'object') return [`${pad}${String(v)}`];
  const entries: [string, unknown][] = Array.isArray(v) ? v.map((x, i): [string, unknown] => [`${i + 1}.`, x]) : Object.entries(v).map(([k, x]): [string, unknown] => [`${k}:`, x]);
  return entries.flatMap(([k, x]) => (x !== null && typeof x === 'object' ? [`${pad}${k}`, ...outline(x, depth + 1)] : [`${pad}${k} ${String(x)}`]));
}

/** An address, never the tail of a longer token: a Teams id such as `19:a1_b2@unq.gbl.spaces` names a chat, not a person. */
const EMAIL = /(?<![A-Za-z0-9._%+-]|\d:)[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g;

/** Every address a call names, wherever in its inputs: who it reaches. */
export function peopleIn(v: unknown): string[] {
  if (typeof v === 'string') return v.length <= 2000 ? (v.match(EMAIL) ?? []).map((e) => e.toLowerCase()) : [];
  if (v === null || typeof v !== 'object') return [];
  return (Array.isArray(v) ? v : Object.values(v)).flatMap(peopleIn);
}

/** The card of one of the hub's own tools, read as the person so it names nothing they may not see. */
export async function hubCard(ctx: Pick<AppContext, 'db'>, p: Principal, tool: string, args: Args): Promise<HeldAct> {
  if (tool === 'vantage_publish') {
    const workspace = str(args, 'workspace');
    const ws = await requireWorkspace(ctx.db, p, workspace, 'author').catch(() => undefined);
    const pub = ws ? await publicationById(ctx.db, str(args, 'publication')) : undefined;
    if (!ws || !pub || pub.workspace_id !== ws.id) return card(`Publish ${str(args, 'publication')} from ${workspace}`, [], []);
    return card(`Publish ${pub.name}`, [], [`It goes to ${pub.target}, for ${AUDIENCE[pub.audience] ?? pub.audience}.`, `From the space ${workspace}, as ${pub.formats.join(', ')}.`]);
  }
  if (tool === 'vantage_access') {
    const where = [str(args, 'address'), str(args, 'folder')].filter(Boolean).join(', folder ');
    switch (args['act']) {
      case 'mark':
        return card(`Mark ${where} as sensitive`, [], ['It is kept out of every bundle.']);
      case 'unmark':
        return card(`Clear the sensitive mark on ${where}`, [], ['Bundles that hold it show it to their readers again.']);
      case 'patterns':
        return card(`Set the save guard of ${where}`, [], strs(args['patterns']).length ? ['A save that adds a line matching one of these is held from bundle readers:', ...strs(args['patterns'])] : ['The guard is turned off: no save is held.']);
      case 'pass':
        return card(`Pass the held version ${str(args, 'version')} of ${where}`, [], ['Bundle readers then see that version.']);
    }
  }
  if (tool === 'vantage_workspaces') {
    const slug = str(args, 'slug');
    if (args['action'] === 'members') {
      const members = (Array.isArray(args['members']) ? args['members'] : []).flatMap((m: unknown) => (m !== null && typeof m === 'object' && 'who' in m && typeof m.who === 'string' ? [{ who: m.who, role: 'role' in m && typeof m.role === 'string' ? m.role : '' }] : []));
      return card(`Set who is in the space ${slug}`, members.map((m) => m.who), [...members.map((m) => `${m.who} as ${m.role}`), ...(args['replace'] === true ? ['Every other person, team, and waiting invite is removed.'] : [])]);
    }
    if (args['action'] === 'owner') return card(`Hand the space ${slug} to ${str(args, 'owner')}`, [str(args, 'owner')].filter(Boolean), ['They become its owner. You keep it as an author.']);
    if (args['action'] === 'unmark') return card(`Clear the restricted mark on ${slug}`, [], str(args, 'why') ? [`Why: ${str(args, 'why')}`] : []);
  }
  return card(tool, peopleIn(args), outline(args));
}

/** The card of a tool at the gate: what the tool says of itself, who the call names, and the call as its product gets it. */
export function gateCard(tool: Pick<GateTool, 'id' | 'description'>, args: Args): HeldAct {
  const said = tool.description?.trim().replace(/\s*Each act of it waits for the person's own Send\.$/, '') || tool.id;
  const rpc = toolsCall(args['body']);
  // An MCP server's act shows as the tool it calls and what it hands it, never as the JSON-RPC that carries them.
  // Its words past the first sentence tell an agent how to call it, and the person nothing of what goes.
  if (rpc) return card(said.split(/(?<=[.!?])\s/)[0]!, peopleIn(rpc.arguments), [`${rpc.name}:`, ...outline(rpc.arguments, 1)]);
  const { method, path, query, body, ...rest } = args;
  const call = typeof path === 'string' ? [`${typeof method === 'string' ? method.toUpperCase() : 'GET'} ${path}`] : [];
  const parts = [...(query !== undefined ? [['query:', query] as const] : []), ...(body !== undefined ? [['', body] as const] : []), ...(Object.keys(rest).length ? [['', rest] as const] : [])];
  return card(said, peopleIn(args), [...call, ...parts.flatMap(([name, v]) => [...(name ? [name] : []), ...outline(v, name ? 1 : 0)])]);
}

/** The tool a JSON-RPC tools/call names and the arguments it hands it, or nothing for any other body. */
export function toolsCall(body: unknown): { readonly name: string; readonly arguments: unknown } | undefined {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return undefined;
  const b = body as Record<string, unknown>;
  const params = b['params'];
  if (b['method'] !== 'tools/call' || params === null || typeof params !== 'object') return undefined;
  const p = params as Record<string, unknown>;
  return typeof p['name'] === 'string' ? { name: p['name'], arguments: p['arguments'] ?? {} } : undefined;
}
