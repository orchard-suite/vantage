// upstream: t3code timeline.subagents@83fdc346498f86cfb4ddbd74172da6e28effa0c9
// upstream: t3code apps/web/src/components/chat/TimelineV2EventRow.logic.ts@81067ae2c3be73c6986eb40c315527df1d700d67
// upstream: t3code packages/client-runtime/src/state/subagentDisplay.ts@04b3b6b2b9f200239a4b6a443add5031b71d4613
/**
 * A subagent Sprout handed part of its work to: Claude Code's Agent tool,
 * read from its call, the steps it took under that call, and the task the
 * hub saw start and end for it. Sprout's subagents run inside the turn on
 * the same model and tools; none is a conversation of its own, so a person
 * reads its work, never writes to it.
 */
import { graphemeCutIndex, trimCutPrefix } from '../lib/grapheme-cut.ts';
import type { Conversation, Entry, EntryOf, Task } from '../state/conversation.ts';
import { workEntryOf, type WorkLogEntry } from '../work-log/entry.ts';
import { workEntryDisplayLabel } from '../work-log/presentation.ts';

/** The Claude Code tool that starts a subagent. */
export const SUBAGENT_TOOL = 'Agent';

export type SubagentStatus = 'running' | 'completed' | 'failed' | 'stopped';

export interface Subagent {
  /** The call that started it. */
  readonly id: string;
  readonly title: string;
  /** The kind of subagent Sprout asked for, when it named one. */
  readonly kind: string | null;
  /** What Sprout told it to do. */
  readonly prompt: string;
  /** It runs on after the call answers, and the turn goes on without it. */
  readonly background: boolean;
  readonly status: SubagentStatus;
  readonly startedAt: string;
  readonly completedAt: string | null;
  /** What it answered, once it has. */
  readonly result: string | null;
  /** Its newest step, as one line. */
  readonly progress: string | null;
  readonly steps: readonly WorkLogEntry[];
}

/** A call that starts a subagent of Sprout's own; one a subagent makes is a step of that subagent. */
export const isSubagentCall = (entry: Entry | undefined): entry is EntryOf<'tool'> => entry?.kind === 'tool' && entry.name === SUBAGENT_TOOL && entry.parent === undefined;

/** A step a subagent took: it shows under its subagent, never in the conversation's own work. */
export const isSubagentStep = (entry: Entry): boolean => entry.kind === 'tool' && entry.parent !== undefined;

const text = (input: unknown, key: string): string | undefined => {
  const value = typeof input === 'object' && input !== null ? (input as Record<string, unknown>)[key] : undefined;
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
};

const ENDED: Readonly<Record<NonNullable<Task['ended']>['status'], SubagentStatus>> = { completed: 'completed', failed: 'failed', stopped: 'stopped' };

function statusOf(call: EntryOf<'tool'>, task: Task | undefined, background: boolean, turnOpen: boolean): SubagentStatus {
  if (task?.ended) return ENDED[task.ended.status];
  if (background) return task || turnOpen ? 'running' : 'stopped';
  if (call.ended) return call.ended.error ? 'failed' : 'completed';
  return turnOpen ? 'running' : 'stopped';
}

/** One subagent per call and reading, so one that did not change is the same value on every reading. */
const made = new WeakMap<EntryOf<'tool'>, { readonly key: string; readonly agent: Subagent }>();

/** The subagent a call started, as the conversation tells it now; `turnOpen` says the call's turn still works. */
export function subagentOf(call: EntryOf<'tool'>, conversation: Pick<Conversation, 'entries' | 'tasks'>, turnOpen: boolean): Subagent {
  const task = conversation.tasks.findLast((candidate) => candidate.call === call.id);
  const children = conversation.entries.filter((entry): entry is EntryOf<'tool'> => entry.kind === 'tool' && entry.parent === call.id);
  const key = [turnOpen, task?.ended?.at, task?.startedAt, ...children.map((child) => `${child.id}:${child.ended?.at ?? ''}`)].join('|');
  const cached = made.get(call);
  if (cached?.key === key) return cached.agent;
  const background = task?.background ?? (typeof call.input === 'object' && call.input !== null && (call.input as Record<string, unknown>)['run_in_background'] === true);
  const steps = children.map((child, index) => workEntryOf(child, turnOpen, index === children.length - 1));
  const newest = steps[steps.length - 1];
  const status = statusOf(call, task, background, turnOpen);
  const answered = background ? undefined : call.ended;
  const agent: Subagent = {
    id: call.id,
    title: formatSubagentDisplayTitle(text(call.input, 'description') ?? task?.description ?? 'Subagent'),
    kind: text(call.input, 'subagent_type') ?? null,
    prompt: text(call.input, 'prompt') ?? '',
    background,
    status,
    startedAt: task?.startedAt ?? call.at,
    completedAt: task?.ended?.at ?? answered?.at ?? null,
    result: task?.ended?.summary || answered?.output || null,
    progress: newest ? workEntryDisplayLabel(newest) : null,
    steps,
  };
  made.set(call, { key, agent });
  return agent;
}

export const isSubagentActive = (status: SubagentStatus): boolean => status === 'running';

export const SUBAGENT_STATUS_LABEL: Readonly<Record<SubagentStatus, string>> = { running: 'Running', completed: 'Completed', failed: 'Failed', stopped: 'Stopped' };

/** When a set of subagents began, and when the last ended once none still runs. */
export function subagentGroupTiming(agents: readonly Pick<Subagent, 'status' | 'startedAt' | 'completedAt'>[]): Pick<Subagent, 'status' | 'startedAt' | 'completedAt'> {
  let startMs: number | null = null;
  let endMs: number | null = null;
  let endUnknown = false;
  for (const agent of agents) {
    const started = Date.parse(agent.startedAt);
    if (!Number.isNaN(started)) startMs = startMs === null ? started : Math.min(startMs, started);
    if (agent.completedAt) {
      const ms = Date.parse(agent.completedAt);
      endMs = endMs === null ? ms : Math.max(endMs, ms);
    } else {
      endUnknown = true;
    }
  }
  const live = agents.some(({ status }) => isSubagentActive(status));
  return {
    status: live ? 'running' : 'completed',
    startedAt: startMs === null ? '' : new Date(startMs).toISOString(),
    completedAt: live || endUnknown || endMs === null ? null : new Date(endMs).toISOString(),
  };
}

export function subagentGroupSummary(members: readonly Pick<Subagent, 'status'>[]): { readonly label: string; readonly active: boolean; readonly failed: boolean } {
  const active = members.some(({ status }) => isSubagentActive(status));
  const count = members.length;
  const noun = count === 1 ? 'subagent' : 'subagents';
  return { label: active ? `Kicked off ${count} ${noun}` : `Ran ${count} ${noun}`, active, failed: members.some(({ status }) => status === 'failed') };
}

export function summarizeSubagentStatuses(statuses: readonly SubagentStatus[]): string {
  const counts = { working: 0, done: 0, failed: 0, stopped: 0 };
  for (const status of statuses) {
    if (status === 'running') counts.working += 1;
    else if (status === 'completed') counts.done += 1;
    else if (status === 'failed') counts.failed += 1;
    else counts.stopped += 1;
  }
  return (Object.keys(counts) as (keyof typeof counts)[])
    .filter((key) => counts[key] > 0)
    .map((key) => `${counts[key]} ${key}`)
    .join(' · ');
}

export function formatSubagentDisplayTitle(title: string): string {
  const displayTitle = title.replace(/^Subagent:\s*/i, '');
  const path = /^\/root\/(?:[^/]+\/)*([^/]+)\/?$/u.exec(displayTitle);
  if (path === null) return displayTitle;
  const name = (path[1] ?? '').replace(/[_\s]+/gu, ' ').trim();
  return name.replace(/(^|\s)\S/gu, (letter) => letter.toUpperCase()) || displayTitle;
}

/** What the subagent says now, in a line or a few: its result once it ended, else its newest step. */
export function subagentDetailPreview(input: { readonly status: SubagentStatus; readonly result?: string | null | undefined; readonly progress?: string | null | undefined }): string | null {
  const terminal = !isSubagentActive(input.status);
  const preferred = terminal ? input.result : input.progress;
  const fallback = terminal ? input.progress : input.result;
  const detail = preferred?.trimStart() || fallback?.trimStart() || '';
  if (detail.length <= 280) return detail.trimEnd().replace(/\s+/gu, ' ') || null;
  const whitespace = /\s+/uy;
  const characters: string[] = [];
  let units = 0;
  for (let index = 0; index < detail.length; ) {
    whitespace.lastIndex = index;
    const gap = whitespace.exec(detail);
    if (gap) {
      index += gap[0].length;
      if (index === detail.length) break;
      if (characters.length > 0) {
        if (units + 1 > 280) return `${trimCutPrefix(characters.join(''), ' ')}…`;
        characters.push(' ');
        units += 1;
      }
    }
    const character = String.fromCodePoint(detail.codePointAt(index) ?? 0);
    index += character.length;
    if (units + character.length > 280) {
      const end = characters.length;
      characters.push(character);
      const cut = graphemeCutIndex(characters, end);
      return `${trimCutPrefix(characters.slice(0, cut).join(''), characters[cut] ?? '')}…`;
    }
    characters.push(character);
    units += character.length;
  }
  return characters.join('') || null;
}

/** A subagent's line on its card: Markdown links and list marks dropped, on one line. */
const CHILD_TASK_ENDED = /^Child task ended with status\b/i;

/**
 * Markdown as the text it stands for, lines kept. Headings and bullets are read per line, so this
 * runs before anything joins the lines: after that a `#` in a sentence looks like a heading.
 */
function markdownText(markdown: string): string {
  return (
    markdown
      .replace(/!?\[([^\]]+)\]\((?:\\.|[^\\()]|\((?:\\.|[^\\()])*\))*\)/g, '$1')
      .replace(/^[ \t]*[-*][ \t]+/gm, '')
      .replace(/^[ \t]{0,3}#{1,6}[ \t]+(?=\S)/gm, '')
      // Odd parts are code spans, where `*` and `_` are literal.
      .split(/(`[^`\n]+`)/)
      .map((part, index) =>
        index % 2 === 1
          ? part.slice(1, -1)
          : part
              .replace(/`/g, '')
              // Delimiters must hug words, which leaves globs, products, and snake_case alone.
              .replace(/(?<![\w*\\/])(\*{2,3})(?=[^\s*/])([^\n]+?)(?<=[^\s*/])\1(?![\w*/])/g, '$2')
              .replace(/(?<![\w*\\/])([*_])(?=[\p{L}\p{N}"'(])([^*_\n]+?)(?<=[^\s*_/])\1(?![\w*/])/gu, '$2'),
      )
      .join('')
  );
}

export function subagentCardDetail(detail: string | null | undefined): string | null {
  if (!detail || CHILD_TASK_ENDED.test(detail)) return null;
  return markdownText(detail).replace(/\s+/g, ' ').trim() || null;
}

/** The one-line preview of a subagent's progress or result, as plain text. */
export function subagentCardPreview(input: { readonly status: SubagentStatus; readonly result?: string | null | undefined; readonly progress?: string | null | undefined }): string | null {
  const preview = subagentDetailPreview({ status: input.status, result: input.result && markdownText(input.result), progress: input.progress && markdownText(input.progress) });
  return preview === null || CHILD_TASK_ENDED.test(preview) ? null : preview;
}

/** How long a subagent ran, or has run so far: `42s`, `3m 05s`, `1h 07m`. Null before it has a start. */
export function formatSubagentElapsed(agent: Pick<Subagent, 'status' | 'startedAt' | 'completedAt'>, nowMs: number): string | null {
  const started = Date.parse(agent.startedAt);
  if (Number.isNaN(started)) return null;
  const ended = agent.completedAt ? Date.parse(agent.completedAt) : isSubagentActive(agent.status) ? nowMs : Number.NaN;
  if (Number.isNaN(ended)) return null;
  const seconds = Math.max(0, Math.floor((ended - started) / 1000));
  const minutes = Math.floor(seconds / 60);
  if (minutes === 0) return `${seconds}s`;
  const hours = Math.floor(minutes / 60);
  if (hours === 0) return `${minutes}m ${String(seconds % 60).padStart(2, '0')}s`;
  return `${hours}h ${String(minutes % 60).padStart(2, '0')}m`;
}
