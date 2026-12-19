/**
 * How to call a tool, as the door answers it (VAN-0002): its arguments as
 * lines an agent reads, never the raw JSON schema. Each argument is one
 * line: its name, whether it is needed, what it takes, and its own words,
 * and the fields of an object or of a list's entries sit indented under
 * it. A tool whose whole form runs past the answer's limit answers its
 * outline instead: each argument with what it takes and its first
 * sentence, and the call that reads one argument whole (`tool#name`).
 */

type Schema = {
  readonly type?: string | readonly string[];
  readonly description?: string;
  readonly properties?: Readonly<Record<string, Schema>>;
  readonly required?: readonly string[];
  readonly items?: Schema;
  readonly enum?: readonly unknown[];
  readonly const?: unknown;
  readonly anyOf?: readonly Schema[];
  readonly oneOf?: readonly Schema[];
  readonly minItems?: number;
  readonly maxItems?: number;
  readonly maxLength?: number;
};

const NAMES: Readonly<Record<string, string>> = { string: 'text', number: 'a number', integer: 'a whole number', boolean: 'true or false', object: 'an object', null: 'nothing' };

const fields = (s: Schema): Readonly<Record<string, Schema>> | undefined => (s.properties && Object.keys(s.properties).length ? s.properties : undefined);

/** What a value takes, in a few words: its kind, its choices, its bounds. */
function takes(s: Schema): string {
  if (s.const !== undefined) return JSON.stringify(s.const);
  if (s.enum) return `one of ${s.enum.map((v) => JSON.stringify(v)).join(' | ')}`;
  const alts = s.anyOf ?? s.oneOf;
  if (alts) return alts.map(takes).join(', or ');
  if (s.type === 'array') {
    const n = s.minItems !== undefined && s.maxItems !== undefined ? ` of ${s.minItems} to ${s.maxItems}` : s.maxItems !== undefined ? ` of at most ${s.maxItems}` : '';
    const each = s.items ? (fields(s.items) ? 'each an object' : `each ${takes(s.items)}`) : 'anything';
    return `a list${n}, ${each}`;
  }
  const type = Array.isArray(s.type) ? s.type.map((t) => NAMES[t] ?? t).join(' or ') : s.type ? (NAMES[s.type as string] ?? (s.type as string)) : 'anything';
  return s.maxLength !== undefined && s.type === 'string' ? `${type}, at most ${s.maxLength} characters` : type;
}

const firstSentence = (s: string): string => (/^.*?\.(?=\s|$)/.exec(s)?.[0] ?? s).trim();

/** The object under a value, whose fields go under its line: its own, or its list's entries'. */
const under = (s: Schema): Schema | undefined => (fields(s) ? s : s.items && fields(s.items) ? s.items : undefined);

/** One argument and what sits under it, as lines; `brief` keeps a line to its first sentence and names the fields under it. */
function lines(name: string, s: Schema, needed: boolean, depth: number, brief: boolean): string[] {
  const words = s.description ? (brief ? firstSentence(s.description) : s.description) : '';
  const obj = under(s);
  const head = `${'  '.repeat(depth)}- ${name}${needed ? ' (needed)' : ''}: ${takes(s)}${words ? `. ${words}` : ''}`;
  if (!obj) return [head];
  if (brief && depth > 0) return [`${head}${head.endsWith('.') ? '' : '.'} Fields: ${Object.keys(fields(obj)!).join(', ')}`];
  const req = new Set(obj.required ?? []);
  return [head, ...Object.entries(fields(obj)!).flatMap(([k, v]) => lines(k, v, req.has(k), depth + 1, brief))];
}

function argumentLines(s: Schema, brief: boolean): string[] {
  const props = fields(s);
  if (!props) return ['- none'];
  const req = new Set(s.required ?? []);
  return Object.entries(props).flatMap(([k, v]) => lines(k, v, req.has(k), 0, brief));
}

/** An argument by its name, at any depth, or by a path of names (finish.move). */
export function argumentOf(schema: unknown, path: string): { name: string; schema: Schema; needed: boolean } | undefined {
  let at: Schema | undefined = schema as Schema;
  let found: { name: string; schema: Schema; needed: boolean } | undefined;
  for (const name of path.split('.')) {
    found = at ? find(at, name) : undefined;
    if (!found) return undefined;
    at = found.schema;
  }
  return found;
}

/** The nearest field of that name under a value, through lists and choices. */
function find(s: Schema, name: string): { name: string; schema: Schema; needed: boolean } | undefined {
  const queue: Schema[] = [s];
  for (let next = queue.shift(); next; next = queue.shift()) {
    const props = fields(next);
    if (props?.[name]) return { name, schema: props[name]!, needed: (next.required ?? []).includes(name) };
    for (const v of [...Object.values(props ?? {}), ...(next.items ? [next.items] : []), ...(next.anyOf ?? []), ...(next.oneOf ?? [])]) queue.push(v);
  }
  return undefined;
}

/**
 * How to call a tool, within `limit` characters: whole when it fits, else
 * its outline with the call that reads one argument whole.
 */
export function howToCall(tool: { readonly name: string; readonly description?: string | undefined; readonly inputSchema: unknown }, limit: number): string {
  const head = `${tool.name}: ${tool.description ?? ''}`;
  const whole = [head, 'arguments:', ...argumentLines(tool.inputSchema as Schema, false)].join('\n');
  if (whole.length <= limit) return whole;
  const some = argumentLines(tool.inputSchema as Schema, true);
  // The example names an argument with fields under it, the kind an agent most needs whole.
  const example = some.map((l) => /^\s*- (\w+).*\. Fields: /.exec(l)?.[1]).find(Boolean) ?? Object.keys(fields(tool.inputSchema as Schema) ?? {})[0] ?? 'name';
  return [head, `arguments, each in brief; one whole, with every field under it: vantage_tool {"tool":"${tool.name}#${example}"}`, ...some].join('\n');
}

/** One argument of a tool, whole, with every field under it. */
export function argumentText(toolName: string, schema: unknown, path: string): string | undefined {
  const a = argumentOf(schema, path);
  if (!a) return undefined;
  return [`${toolName}#${path}:`, ...lines(a.name, a.schema, a.needed, 0, false)].join('\n');
}
