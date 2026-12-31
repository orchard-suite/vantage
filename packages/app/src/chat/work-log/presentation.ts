// upstream: t3code timeline.work@6628e205ec27a2f2b179def12fdceba4525dd5e3
/**
 * How a step of the work log reads: its one line, whether it failed, and
 * what a run of steps sums up to ("Read 3 things and changed 1 thing").
 */
import { prettyJsonText, toolArgumentText, toolCallLines } from './tool-call-lines.ts';
import type { SourceApp } from '../../../../hub/src/sprout/apps.ts';
import { actKind, actSentence, type ActKind } from './act-sentences.ts';
import type { WorkLogEntry, WorkLogEntryOf, WorkStatus } from './entry.ts';
import { hubThing, hubToolAction, hubToolSentence, hubToolTargets } from './hub-tool-sentences.ts';
import { ownFile, ownTool, ownToolSentence } from './own-tool-sentences.ts';
import { liveThoughtLine, sliceThoughtPreviewSource } from './thought-line.ts';

export type ToolGroupAction = ActKind;
export type ToolGroupSummaryKind = ToolGroupAction | 'reasoning' | 'mixed';

type ToolEntry = WorkLogEntryOf<'tool'>;
const isTool = (entry: WorkLogEntry): entry is ToolEntry => entry.itemType === 'tool';

/** The tense a row speaks in: a row at work says what it is doing, unless the step already failed or was stopped. */
export function liveActivityToolStatus(status: WorkStatus, presentTense: boolean): WorkStatus {
  if (status === 'failed' || status === 'stopped') return status;
  return presentTense || status === 'inProgress' ? 'inProgress' : 'completed';
}

/** The tool's answer came back as an error. A thought never fails, whatever its words say. */
export const workEntryIndicatesToolFailure = (entry: WorkLogEntry): boolean => entry.itemType === 'tool' && entry.status === 'failed';

/** The step finished and did not fail. */
export const workEntryIndicatesToolSuccess = (entry: WorkLogEntry): boolean => entry.status === 'completed';

/** A thought with no words yet has nothing to show. */
export const workEntryIsVisibleInGroup = (entry: WorkLogEntry): boolean => entry.itemType === 'tool' || entry.detail.trim() !== '';

/** What a step did to what it names. A name that says no act is one more tool used, never guessed to be a change. */
export function toolGroupAction(entry: ToolEntry): ToolGroupAction {
  if (entry.hub) return hubToolAction(entry.toolName);
  if (entry.server !== undefined) return actKind(entry.toolName);
  return ownTool(entry.toolName)?.action ?? 'other';
}

function toolSentence(entry: ToolEntry, status: WorkStatus): string {
  if (entry.hub) return hubToolSentence(entry.toolName, entry.input, status);
  const own = entry.server === undefined ? ownTool(entry.toolName) : undefined;
  return own ? ownToolSentence(own, entry.input, status) : actSentence(entry.toolName, status);
}

/** A tool's step as one text, where no logo stands before it: another app is named, and what is plain without it is not. */
const toolText = (entry: ToolEntry, status: WorkStatus): string => `${entry.server !== undefined && entry.app ? `${entry.app.name}: ` : ''}${toolSentence(entry, status)}`;

/** A thought as the label of its row: its heading or its first sentence, with the Markdown marks gone. */
const thoughtLabel = (entry: WorkLogEntryOf<'reasoning'>): string => liveThoughtLine(sliceThoughtPreviewSource(entry.detail));

/** A step as the line of its row in an opened group. */
export function workEntryDisplayLabel(entry: WorkLogEntry): string {
  if (entry.itemType === 'reasoning') return thoughtLabel(entry) || 'Thought';
  return toolText(entry, liveActivityToolStatus(entry.status, false));
}

/** What a tool's step did, as the words of a row that names its app beside them. */
export const workEntryWords = (entry: ToolEntry, active: boolean): string => toolSentence(entry, liveActivityToolStatus(entry.status, active));

/** A step as the line of the row that shows Sprout at work. */
export function liveWorkEntryLabel(entry: WorkLogEntry, active: boolean): string {
  const status = liveActivityToolStatus(entry.status, active);
  if (entry.itemType === 'reasoning') return thoughtLabel(entry) || (status === 'inProgress' ? 'Thinking' : 'Thought');
  return toolText(entry, status);
}

/** What an opened tool row shows under its line: what the tool was given, then what it answered. */
export function buildToolCallExpandedBody(entry: ToolEntry, visibleLabel: string): string | null {
  const blocks: string[] = [];
  const seen = new Set<string>([visibleLabel.trim()]);
  const addBlock = (value: string | undefined) => {
    const text = value?.trim();
    if (!text || seen.has(text)) return;
    seen.add(text);
    blocks.push(text);
  };
  const lines = toolCallLines({ args: entry.input });
  const given = lines.args ? lines.args.map(toolArgumentText).join('\n') : lines.argsText;
  if (given) addBlock(`${entry.toolName} input\n${given}`);
  addBlock(entry.output === undefined ? undefined : prettyJsonText(entry.output));
  return blocks.length > 0 ? blocks.join('\n\n') : null;
}

/** How many things a run read or changed: each thing once, and a call that names none as one. */
function toolGroupActionCount(action: ToolGroupAction, entries: readonly ToolEntry[]): number {
  if (action !== 'edit' && action !== 'read') return entries.length;
  const things = new Set<string>();
  let entriesWithoutThings = 0;
  for (const entry of entries) {
    const file = entry.hub ? undefined : ownFile(entry.input);
    const named = file ? [file] : hubToolTargets(entry.input);
    if (named.length === 0) entriesWithoutThings += 1;
    else for (const address of named) things.add(hubThing(address));
  }
  return things.size + entriesWithoutThings;
}

const counted = (count: number, one: string, other: string): string => `${count} ${count === 1 ? one : other}`;

function toolGroupActionLabel(action: ToolGroupAction, count: number): string {
  switch (action) {
    case 'read':
      return `Read ${counted(count, 'thing', 'things')}`;
    case 'edit':
      return `Changed ${counted(count, 'thing', 'things')}`;
    case 'search':
      return `Searched ${counted(count, 'time', 'times')}`;
    case 'other':
      return `Used ${counted(count, 'tool', 'tools')}`;
  }
}

function joinClauses(items: readonly string[]): string {
  if (items.length < 2) return items[0] ?? '';
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(', ')}, and ${items.at(-1)}`;
}

/** A change leads the summary, and a tool with no better name trails it. */
function summaryActionPriority(action: ToolGroupAction): number {
  if (action === 'edit') return 0;
  return action === 'other' ? 2 : 1;
}

/** A run of steps on its closed line. */
export interface ToolGroupSummary {
  /** The apps it worked in, each once, in the order it reached them. */
  readonly apps: readonly SourceApp[];
  /** What the line says after the apps, or by itself where there is none. */
  readonly summary: string;
  /** The run is one call, and it failed. A failure among others is not the line's to tell: Sprout went on and worked around it. */
  readonly failed: boolean;
}

/** What a run of steps sums up to: the apps it worked in, and what it did on the agent's own machine. */
export function summarizeToolGroup(entries: readonly WorkLogEntry[]): ToolGroupSummary {
  const tools = entries.filter(isTool);
  if (entries.length > 0 && tools.length === 0) return { apps: [], summary: entries.length === 1 ? 'Thought' : `Thought (×${entries.length})`, failed: false };
  const failed = tools.length === 1 && workEntryIndicatesToolFailure(tools[0]!);
  const apps = [...new Map(tools.flatMap((entry) => (entry.app ? [[entry.app.site ?? entry.app.app, entry.app] as const] : []))).values()];
  const groups = new Map<ToolGroupAction, ToolEntry[]>();
  for (const entry of tools) {
    if (entry.app) continue;
    const action = toolGroupAction(entry);
    // Beside an app, a step that only helped the work along says nothing.
    if (apps.length > 0 && action === 'other') continue;
    const group = groups.get(action);
    if (group) group.push(entry);
    else groups.set(action, [entry]);
  }
  const summaries = [...groups].map(([action, group], index) => ({ index, count: group.length, priority: summaryActionPriority(action), label: toolGroupActionLabel(action, toolGroupActionCount(action, group)) }));
  const selected = [...summaries]
    .sort((a, b) => a.priority - b.priority || a.index - b.index)
    .slice(0, 2)
    .sort((a, b) => a.index - b.index);
  const labels = selected.map(({ label }) => label);
  const remainingCount = summaries.reduce((count, group) => count + group.count, 0) - selected.reduce((count, group) => count + group.count, 0);
  if (remainingCount > 0) labels.push(`Performed ${counted(remainingCount, 'other action', 'other actions')}`);
  // One app, and nothing else, says how many steps it took.
  if (apps.length === 1 && labels.length === 0) labels.push(counted(tools.length, 'step', 'steps'));
  return { apps, summary: joinClauses(labels.map((label, index) => (index === 0 && apps.length === 0 ? label : label.charAt(0).toLowerCase() + label.slice(1)))), failed };
}

/** What a run of steps is, for the glyph beside its summary. */
export function toolGroupSummaryKind(entries: readonly WorkLogEntry[]): ToolGroupSummaryKind {
  const tools = entries.filter(isTool);
  if (entries.length > 0 && tools.length === 0) return 'reasoning';
  const actions = new Set(tools.map(toolGroupAction));
  const [action] = actions;
  return actions.size === 1 && action !== undefined ? action : 'mixed';
}
