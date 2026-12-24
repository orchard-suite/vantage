/**
 * The facts a slow tool's call tells for its live card (ORC-0085): how the
 * card reads, each step its product tells as it works, and every row its
 * answer held, with the checks a conversation's event of them passes.
 */

/** How a call reads on its live card, from the tool's shelf entry and the call's input. */
export interface ToolCard {
  /** The shelf tool. */
  readonly tool: string;
  /** The tool as a person says it. */
  readonly label: string;
  /** The words the card leads with, read from the call's input. */
  readonly title?: string;
  /** The input the card shows as code, and its language. */
  readonly shows?: string;
  readonly as?: ToolCardLanguage;
  /** The product's own limit on one call, and the most the agent waits on it, in milliseconds. */
  readonly limit?: number;
  readonly cap?: number;
  /** The product, as a person says it. */
  readonly product?: string;
}

export const TOOL_CARD_LANGUAGES = ['sql', 'json', 'text'] as const;
export type ToolCardLanguage = (typeof TOOL_CARD_LANGUAGES)[number];
export const TOOL_STEP_TONES = ['ok', 'warn', 'fail'] as const;
export type ToolStepTone = (typeof TOOL_STEP_TONES)[number];

/** One cell of a step's preview. */
export type ToolCell = string | number | boolean | null;

/** One step a tool's product told while its call ran: a line of words, how far along it is, how it went, the rows so far, the columns it reads through a mask that blanks a restricted value, and its first rows. */
export interface ToolStep {
  readonly message: string;
  readonly progress?: number;
  readonly total?: number;
  readonly tone?: ToolStepTone;
  readonly rows?: number;
  readonly masked?: readonly string[];
  readonly preview?: { readonly columns: readonly string[]; readonly rows: readonly (readonly ToolCell[])[] };
}

/** Every row a call's answer held, as its tool's shelf entry names them: its columns, each row's cells in their order, and whether the product holds more. */
export interface ToolResult {
  readonly columns: readonly string[];
  readonly rows: readonly (readonly ToolCell[])[];
  readonly more: boolean;
}

type Fields = Readonly<Record<string, unknown>>;
const isObject = (v: unknown): v is Fields => typeof v === 'object' && v !== null && !Array.isArray(v);
const optStr = (o: Fields, k: string): boolean => o[k] === undefined || typeof o[k] === 'string';
const optNum = (o: Fields, k: string): boolean => o[k] === undefined || (typeof o[k] === 'number' && Number.isFinite(o[k]));
const strings = (v: unknown): boolean => Array.isArray(v) && v.every((s) => typeof s === 'string');
const isRows = (v: unknown): boolean => Array.isArray(v) && v.every((r: unknown) => Array.isArray(r) && r.every(isCell));
const isCell = (c: unknown): boolean => c === null || typeof c === 'string' || typeof c === 'boolean' || (typeof c === 'number' && Number.isFinite(c));
const oneOf = (list: readonly string[], v: unknown): boolean => v === undefined || (typeof v === 'string' && list.includes(v));

export function isToolCard(v: unknown): v is ToolCard {
  return isObject(v) && typeof v['tool'] === 'string' && typeof v['label'] === 'string' && optStr(v, 'title') && optStr(v, 'shows') && oneOf(TOOL_CARD_LANGUAGES, v['as']) && optNum(v, 'limit') && optNum(v, 'cap') && optStr(v, 'product');
}

export function isToolStep(v: unknown): v is ToolStep {
  if (!isObject(v) || typeof v['message'] !== 'string' || !optNum(v, 'progress') || !optNum(v, 'total') || !optNum(v, 'rows') || !oneOf(TOOL_STEP_TONES, v['tone'])) return false;
  if (v['masked'] !== undefined && !strings(v['masked'])) return false;
  const p = v['preview'];
  return p === undefined || (isObject(p) && strings(p['columns']) && isRows(p['rows']));
}

export function isToolResult(v: unknown): v is ToolResult {
  return isObject(v) && strings(v['columns']) && isRows(v['rows']) && typeof v['more'] === 'boolean';
}
