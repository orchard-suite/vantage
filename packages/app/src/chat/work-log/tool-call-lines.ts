// upstream: t3code timeline.work@7c6d78336c9655ac43953bbe0d82c0fa165269a2
/**
 * What a tool was given and what it answered, as an opened row shows them:
 * each argument on its own line, a scalar marked as JSON so it reads as a
 * value, structured JSON kept in a block, and JSON output pretty printed
 * only where printing it again loses nothing.
 */

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/** Whether a tool's text is JSON: one document, documents split by blank lines, or one per line. */
export function isJsonToolText(text: string): boolean {
  if (parseJson(text) !== undefined) return true;
  const trimmed = text.trim();
  const documents = trimmed.split(/\n\s*\n/);
  if (documents.length > 1 && documents.every((document) => parseJson(document) !== undefined)) return true;
  return trimmed.split(/\n\s*/).every((line) => /^[[{]/.test(line) && parseJson(line) !== undefined);
}

export interface ToolArgument {
  readonly key: string;
  readonly text: string;
  readonly inlineJson: boolean;
}

/** The language an argument reads in, or none for plain text. */
export function toolArgumentLanguage(argument: ToolArgument): 'html' | 'json' | null {
  if (argument.inlineJson) return 'json';
  if (argument.key === 'html') return 'html';
  const text = argument.text.trim();
  return (/^[[{]/.test(text) || text.includes('\n')) && isJsonToolText(text) ? 'json' : null;
}

// Strings match whole so numbers inside them are skipped. Scan only parsed JSON: every string closes.
const JSON_TOKEN = /("(?:[^"\\]|\\.)*")(\s*:)?|[{}[\]]|(-?\d+(?:\.\d+)?)(?:[eE][+-]?\d+)?/g;

/** Normalizes a decimal to `<sign><digits>e<exponent>` so `1.50` and `15e-1` compare equal. */
function decimalKey(number: string): string {
  const [, sign = '', whole = '', fraction = '', exponent = '0'] = /^(-?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(number) ?? [];
  const digits = (whole + fraction).replace(/^0+/, '');
  let end = digits.length;
  while (end > 0 && digits[end - 1] === '0') end--;
  if (end === 0) return '0';
  return `${sign}${digits.slice(0, end)}e${Number(exponent) - fraction.length + digits.length - end}`;
}

/**
 * Keep raw JSON when parsing would drop a repeated key or change a number's value, or when
 * stringifying would move a key: array-index keys always come first, in ascending order.
 */
function hasLossyJson(json: string): boolean {
  const objectKeys: Array<{ keys: Set<unknown>; lastIndex: number } | null> = [];
  for (const [token, string, colon, mantissa] of json.matchAll(JSON_TOKEN)) {
    if (token === '{' || token === '[') objectKeys.push(token === '{' ? { keys: new Set(), lastIndex: -1 } : null);
    else if (token === '}' || token === ']') objectKeys.pop();
    else if (string !== undefined && colon !== undefined) {
      const object = objectKeys.at(-1);
      if (object) {
        const key = parseJson(string);
        if (object.keys.has(key)) return true;
        object.keys.add(key);
        const index = typeof key === 'string' && /^(?:0|[1-9]\d*)$/.test(key) && Number(key) < 2 ** 32 - 1 ? Number(key) : Infinity;
        if (index < object.lastIndex) return true;
        object.lastIndex = index;
      }
    }
    if (mantissa === undefined) continue;
    const value = Number(token);
    if (!Number.isFinite(value) || Object.is(value, -0) || (Number.isInteger(value) && !Number.isSafeInteger(value)) || decimalKey(token) !== decimalKey(String(value))) return true;
  }
  return false;
}

/** JSON text printed again with indents, unless printing it again would change it. */
export function prettyJsonText(text: string): string {
  const trimmed = text.trim();
  if (!/^[[{]/.test(trimmed)) return text;
  const whole = parseJson(trimmed);
  if (whole !== undefined) return hasLossyJson(trimmed) ? text : JSON.stringify(whole, null, 2);
  const lines = trimmed.split('\n').filter((line) => line.trim());
  const documents = lines.map((line) => parseJson(line.trim()));
  if (documents.some((document) => document === undefined) || hasLossyJson(trimmed)) return text;
  return documents.map((document) => JSON.stringify(document, null, 2)).join('\n\n');
}

/** A tool's input as lines: one per argument when it is an object, else the value as text. */
export function toolCallLines(input: { readonly args?: unknown }): { readonly args: readonly ToolArgument[] | null; readonly argsText: string | null } {
  const args = input.args;
  if (isRecord(args)) {
    const entries = Object.entries(args).flatMap(([key, value]): ToolArgument[] => {
      if (value === undefined) return [];
      // An empty string or null can be the point of a call (a clear or reset), so show it.
      const text = typeof value === 'string' && value !== '' ? value : (JSON.stringify(value) ?? String(value));
      return [{ key, text, inlineJson: value === null || typeof value === 'boolean' || typeof value === 'number' }];
    });
    return { args: entries.length > 0 ? entries : null, argsText: null };
  }
  if (args === undefined || args === null) return { args: null, argsText: null };
  const text = typeof args === 'string' ? args : (JSON.stringify(args, null, 2) ?? null);
  return { args: null, argsText: text?.trim() ? prettyJsonText(text) : null };
}

/** One argument as its line: a value in a JSON block when it is structured, else on the key's line. */
export function toolArgumentText(argument: ToolArgument): string {
  const language = toolArgumentLanguage(argument);
  if (language === 'json' && !argument.inlineJson) return `${argument.key}:\n${prettyJsonText(argument.text)}`;
  return `${argument.key}: ${argument.text}`;
}
