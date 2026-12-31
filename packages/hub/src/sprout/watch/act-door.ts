/**
 * What a call through a plain door did (`call`, with a method, a path, and a
 * body): the tool a body names, else the method and the path with every
 * name and id in it taken out. The counts of Admin and the chat's own steps
 * read a call the same way. Pure, for the app and the hub both.
 */
const record = (v: unknown): Record<string, unknown> | undefined => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined);
/** The text verbs of the hub: a door that calls one by its route does what the tool of its name does. */
const TEXT_VERB = /^(?:GET|POST) \/text\/(outline|find|read|patch|write)$/;
/** One name for one act of the hub, whichever door a call came through: `GET /api/v1/text/read`, `GET /text/read`, and `vantage_read` are one. */
export function hubAct(act: string): string {
  const verb = TEXT_VERB.exec(act)?.[1];
  return verb ? `vantage_${verb}` : act;
}

const NAME = /^[A-Za-z][\w.-]{0,63}$/;
const name = (v: unknown): string | undefined => (typeof v === 'string' && NAME.test(v) ? v : undefined);

/** Segments whose next segment names one of them. */
const HOLDERS = new Set(['users', 'groups', 'teams', 'sites', 'chats', 'channels', 'w', 'workspaces', 'spaces', 'people', 'members', 'drives', 'repos', 'projects', 'orgs']);

/** A path with every name and id in it taken out: `/v1/users/{}/messages`. */
export function plainPath(path: string, most = 6): string {
  const parts = (path.split(/[?#]/)[0] ?? '').split('/').filter(Boolean);
  const out: string[] = [];
  for (const [i, part] of parts.entries()) {
    if (part.endsWith(':') || parts[i - 1]?.endsWith(':')) {
      out.push('{}');
      break;
    }
    out.push(!HOLDERS.has(parts[i - 1] ?? '') && /^(v\d+|[A-Za-z][a-zA-Z_-]{0,39})$/.test(part) ? part : '{}');
    if (out.length === most) break;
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

/** The act a door's input names, or undefined when it names none; a path keeps its first `most` parts. */
export function through(input: unknown, hub: boolean, most?: number): string | undefined {
  const o = record(input);
  if (!o) return undefined;
  const params = record(record(o['body'])?.['params']);
  const called = name(params?.['name']);
  if (called) return through({ tool: record(params?.['arguments'])?.['tool'] }, hub, most) ?? called;
  const tool = typeof o['tool'] === 'string' ? name(o['tool'].split('#')[0]) : undefined;
  if (tool) return tool;
  if (typeof o['path'] !== 'string') return undefined;
  return `${typeof o['method'] === 'string' && /^[A-Za-z]{3,7}$/.test(o['method']) ? o['method'].toUpperCase() : 'GET'} ${plainPath(hub ? o['path'].replace(/^\/api\/v1(?=\/)/, '') : o['path'], most)}`;
}
