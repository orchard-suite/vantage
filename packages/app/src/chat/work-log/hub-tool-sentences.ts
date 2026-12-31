// upstream: t3code timeline.work@6628e205ec27a2f2b179def12fdceba4525dd5e3
/**
 * What a call to one of the hub's tools reads as: "Reading shop/till",
 * "Changed shop/till", "Failed to search till tax". A tool this file does
 * not name still reads as a sentence, made from its name and from whether
 * the catalog says it only reads.
 */
import { READS } from '../../../../mcp/src/catalog.ts';
import { actKind, actSentence, inTense, type ActKind } from './act-sentences.ts';
import type { WorkStatus } from './entry.ts';

/** How a group counts the call: something read, something looked for, something changed, or a tool that says none of them. */
export type HubToolAction = ActKind;

/** The verb as an order, at work, and done: read, Reading, Read. */
type Verb = readonly [base: string, running: string, done: string];

interface HubTool {
  readonly action: HubToolAction;
  readonly verb: Verb;
  /** What the sentence names when the call names nothing. */
  readonly object: string;
}

const READ: Verb = ['read', 'Reading', 'Read'];
const WRITE: Verb = ['write', 'Writing', 'Wrote'];

const KNOWN: Readonly<Record<string, HubTool>> = {
  vantage_outline: { action: 'read', verb: ['outline', 'Outlining', 'Outlined'], object: 'your spaces' },
  vantage_find: { action: 'search', verb: ['search', 'Searching', 'Searched'], object: 'the hub' },
  vantage_read: { action: 'read', verb: READ, object: 'the hub' },
  vantage_patch: { action: 'edit', verb: ['change', 'Changing', 'Changed'], object: 'a thing' },
  vantage_write: { action: 'edit', verb: WRITE, object: 'a thing' },
  vantage_render: { action: 'read', verb: ['draw', 'Drawing', 'Drew'], object: 'a picture' },
  vantage_validate: { action: 'read', verb: ['check', 'Checking', 'Checked'], object: 'a document' },
  vantage_item: { action: 'edit', verb: ['update', 'Updating', 'Updated'], object: 'tracked items' },
  estate: { action: 'read', verb: READ, object: 'the estate' },
  read_journal: { action: 'read', verb: READ, object: 'the journal' },
  write_journal: { action: 'edit', verb: WRITE, object: 'the journal' },
  list_pages: { action: 'read', verb: ['list', 'Listing', 'Listed'], object: 'the journal pages' },
  read_page: { action: 'read', verb: READ, object: 'a journal page' },
  write_page: { action: 'edit', verb: WRITE, object: 'a journal page' },
};

/** A tool's name as words: `vantage_decision_supersede` is "decision supersede". */
const wordsOf = (toolName: string): string => toolName.replace(/^vantage_/, '').replace(/_+/g, ' ').trim();

function hubTool(toolName: string): HubTool {
  const known = KNOWN[toolName];
  if (known) return known;
  const object = wordsOf(toolName) || 'a tool';
  // The catalog says which tools only read; every other tool changes something.
  return READS.has(toolName) ? { action: 'read', verb: READ, object } : { action: 'edit', verb: ['use', 'Using', 'Used'], object };
}

/** A call by its method and path, through the hub's plain door. */
const isPath = (toolName: string): boolean => /^[A-Z]+ \//.test(toolName);
/** The item a path names by its key. */
const ITEM_PATH = /\/items\/([A-Za-z]+-\d+)(?=[/?#]|$)/;

export const hubToolAction = (toolName: string): HubToolAction => (isPath(toolName) ? actKind(toolName) : hubTool(toolName).action);

const asRecord = (value: unknown): Record<string, unknown> | undefined => (typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined);
const text = (value: unknown): string | undefined => (typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined);

/** The lists a call names things in, and the field of each row that names one. */
const LISTS = [
  ['edits', 'address'],
  ['writes', 'address'],
  ['actions', 'item'],
] as const;

/** Every thing a call names, in the order it names them, once each. */
export function hubToolTargets(input: unknown): string[] {
  const call = asRecord(input);
  if (!call) return [];
  const named: (string | undefined)[] = [text(call['address']), text(call['item'])];
  if (Array.isArray(call['addresses'])) named.push(...call['addresses'].map(text));
  for (const [list, field] of LISTS) if (Array.isArray(call[list])) named.push(...call[list].map((row) => text(asRecord(row)?.[field])));
  return [...new Set(named.filter((name) => name !== undefined))];
}

/** The thing an address is in: a part of a thing is that thing. */
export const hubThing = (address: string): string => address.replace(/#.*$/, '');

function objectOf(tool: HubTool, input: unknown): string {
  const call = asRecord(input);
  if (tool.action === 'search') {
    const query = text(call?.['query']);
    const target = text(call?.['in']);
    if (query && target) return `${query} in ${target}`;
    return query ?? target ?? tool.object;
  }
  const [first, ...more] = hubToolTargets(input);
  if (first === undefined) return tool.object;
  return more.length > 0 ? `${first} +${more.length} more` : first;
}

/** A hub tool's call as one line, in the words of where it stands. */
export function hubToolSentence(toolName: string, input: unknown, status: WorkStatus): string {
  if (isPath(toolName)) {
    const key = toolName.startsWith('GET ') ? ITEM_PATH.exec(text(asRecord(input)?.['path']) ?? '')?.[1] : undefined;
    return key ? inTense(READ, key, status) : actSentence(toolName, status);
  }
  const tool = hubTool(toolName);
  return inTense(tool.verb, objectOf(tool, input), status);
}
