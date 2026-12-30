/**
 * What a tool call was, for the counts the Sprout section of Admin shows:
 * the app it reached and what it did there. An agent reaches many apps
 * through a plain door (`call`, with a method, a path, and a body), so the
 * act is read from the call: the tool a body names, else the method and the
 * path with every name and id in it taken out. It answers names alone,
 * never a value. A call that stays on the agent's own machine (a shell, a
 * file, its own bookkeeping) reaches no app and is not counted.
 */
import { shippedShelf } from '../../jobs/shipped.ts';
import { WEB_TOOLS } from '../web.ts';

export interface Act {
  readonly app: string;
  readonly act: string;
}

/** The app of the hub itself, whatever name an agent's server gives it. */
export const HUB_APP = 'vantage';
export const WEB_APP = 'web';
/** The names a runtime gives the hub's own server: what a job lends it as is a shelf tool the hub ships. */
const HUB_SERVERS = new Set(['hub', 'hub-person', 'vantage', 'vantage-journal', 'journal', ...shippedShelf().map((t) => t.id)]);

const record = (v: unknown): Record<string, unknown> | undefined => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined);
/** The text verbs of the hub: a door that calls one by its route does what the tool of its name does. */
const TEXT_VERB = /^(?:GET|POST) \/text\/(outline|find|read|patch|write)$/;
/** One name for one act of the hub, whichever door a call came through: `GET /api/v1/text/read`, `GET /text/read`, and `vantage_read` are one. */
function hubAct(act: string): string {
  const verb = TEXT_VERB.exec(act)?.[1];
  return verb ? `vantage_${verb}` : act;
}

const NAME = /^[A-Za-z][\w.-]{0,63}$/;
const name = (v: unknown): string | undefined => (typeof v === 'string' && NAME.test(v) ? v : undefined);

/** Segments whose next segment names one of them. */
const HOLDERS = new Set(['users', 'groups', 'teams', 'sites', 'chats', 'channels', 'w', 'workspaces', 'spaces', 'people', 'members', 'drives', 'repos', 'projects', 'orgs']);

/** A path with every name and id in it taken out: `/v1/users/{}/messages`. */
export function plainPath(path: string): string {
  const parts = (path.split(/[?#]/)[0] ?? '').split('/').filter(Boolean);
  const out: string[] = [];
  for (const [i, part] of parts.entries()) {
    if (part.endsWith(':') || parts[i - 1]?.endsWith(':')) {
      out.push('{}');
      break;
    }
    out.push(!HOLDERS.has(parts[i - 1] ?? '') && /^(v\d+|[A-Za-z][a-zA-Z_-]{0,39})$/.test(part) ? part : '{}');
    if (out.length === 6) break;
  }
  return `/${out.join('/')}`;
}

/** What a call's input holds where the act's own fields are: the arguments of the tool it names, else its body or query, else the input itself. */
export function sentFields(input: unknown): Record<string, unknown> {
  const o = record(input) ?? {};
  const body = record(o['body']);
  const args = record(record(body?.['params'])?.['arguments']) ?? record(o['arguments']);
  if (args) return record(args['arguments']) ?? args;
  return 'path' in o && (body || record(o['query'])) ? { ...record(o['query']), ...body } : o;
}

/** The act a door's input names, or undefined when it names none. */
function through(input: unknown, hub: boolean): string | undefined {
  const o = record(input);
  if (!o) return undefined;
  const params = record(record(o['body'])?.['params']);
  const called = name(params?.['name']);
  if (called) return through({ tool: record(params?.['arguments'])?.['tool'] }, hub) ?? called;
  const tool = typeof o['tool'] === 'string' ? name(o['tool'].split('#')[0]) : undefined;
  if (tool) return tool;
  if (typeof o['path'] !== 'string') return undefined;
  return `${typeof o['method'] === 'string' && /^[A-Za-z]{3,7}$/.test(o['method']) ? o['method'].toUpperCase() : 'GET'} ${plainPath(hub ? o['path'].replace(/^\/api\/v1(?=\/)/, '') : o['path'])}`;
}

/** The app a call reached and what it did there; none for a call that stays on the agent's own machine. */
export function actOf(tool: string, input: unknown): Act | undefined {
  if ((WEB_TOOLS as readonly string[]).includes(tool)) return { app: WEB_APP, act: tool === 'WebSearch' ? 'search' : 'open_page' };
  const m = /^mcp__(.+?)__(.+)$/.exec(tool);
  if (!m) return undefined;
  // A plugin's server is `plugin_<plugin>_<server>`.
  const server = m[1]!.replace(/^plugin_/, '').split('_').at(-1)!;
  if (server === 't3-code') return undefined;
  const app = HUB_SERVERS.has(server) ? HUB_APP : server;
  const own = m[2]!;
  // The runtime's gate names a tool by its template: `mail_search`.
  if (server === 'gate' && own.includes('_')) return { app: own.slice(0, own.indexOf('_')), act: own.slice(own.indexOf('_') + 1) };
  // An agent's own server for the web is the web, as its built-in tool is.
  if (app === WEB_APP && own === 'fetch') return { app, act: 'open_page' };
  const act = (own === 'call' || own === 'vantage_tool' ? through(input, app === HUB_APP) : undefined) ?? own;
  return { app, act: app === HUB_APP ? hubAct(act) : act };
}

/** What people got from an act, for the counts of what Sprout did for them; none for one that only helps the work along. */
export type Did = 'found' | 'drafted' | 'looked' | 'wrote' | 'changed' | 'ran';
const DID: readonly (readonly [RegExp, Did])[] = [
  [/draft|reply|send|post_message|compose/, 'drafted'],
  [/run_query|report|metric|usage|cost|balance|huntingquery|ask$/, 'looked'],
  [/item|task|proposal|holds|notes/, 'changed'],
  [/write|patch|sync|publish|deck|upload|save/, 'wrote'],
  [/run_action|start|install|call_tool|settle/, 'ran'],
  [/search|find|read|get|list|open|outline|event|chat|entities/, 'found'],
];
export function didOf(act: string): Did | undefined {
  const said = act.toLowerCase();
  return DID.find(([is]) => is.test(said))?.[1];
}
