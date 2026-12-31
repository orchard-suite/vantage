/**
 * What the conversation shows for an event its host sent, where showing it
 * changes nothing of where the conversation stands on its host: what the
 * agent's tools did, its list of things to do, the tasks it set going, the
 * context it compacted, the suggestion for what to say next, the limits
 * of the credential it spends, and a turn that went on with a bigger budget. Each is written as the event
 * Sprout's chat has always drawn it from.
 *
 * A picture a tool handed the agent comes by its path at the hub, where
 * the host put it before the event (`POST /sprout/shared/{id}/pictures`):
 * the line never carries its bytes. One that names a path outside its own
 * conversation's files, or no picture, is left off.
 */
import type { HostEvent, HostFile } from '@vantage/host/contract';
import { servedAs } from './attachments.ts';
import { PAGE_DOOR, SHOW_TOOLS, type EventBody, type MadeThing } from './contract.ts';
import { sharedFilePath } from './hosted-words.ts';

export type Shows = Extract<HostEvent, { kind: 'tool.started' | 'tool.ended' | 'todos' | 'suggestion' | 'task.started' | 'task.ended' | 'compacted' | 'limits' | 'turn.grew' }>;

const SHOWS: ReadonlySet<string> = new Set<Shows['kind']>(['tool.started', 'tool.ended', 'todos', 'suggestion', 'task.started', 'task.ended', 'compacted', 'limits', 'turn.grew']);

/** Whether the conversation only shows the event. */
export const onlyShows = (e: HostEvent): e is Shows => SHOWS.has(e.kind);

/** The pictures of a conversation's own files a tool's end names, by the id the chat shows each by. */
export function picturesOf(conversationId: string, pictures: readonly HostFile[] | undefined): string[] {
  const own = sharedFilePath(conversationId, '');
  const ids = (pictures ?? []).flatMap((p) => {
    if (!p.path.startsWith(own)) return [];
    const id = decodeURIComponent(p.path.slice(own.length));
    return servedAs(id)?.kind === 'image' ? [id] : [];
  });
  return [...new Set(ids)];
}

/** The arguments of an act on the person's page taken by the hub's door; none for any other call. */
function actByDoor(input: unknown): unknown {
  if (typeof input !== 'object' || input === null || !('tool' in input) || input.tool !== PAGE_DOOR || !('arguments' in input)) return undefined;
  return input.arguments;
}

/** The step a call shows as. An act taken by the hub's door is the act Sprout's own tool takes, so the chat runs and draws the two alike. */
function stepOf(name: string, input: unknown): { readonly name: string; readonly input: unknown } {
  const act = /(^|[^a-z])vantage_tool$/.test(name) ? actByDoor(input) : undefined;
  return act === undefined ? { name, input } : { name: SHOW_TOOLS.act, input: act };
}

/** What the conversation shows for an event it only shows; a step's end carries what the hub noted it wrote while it ran. */
export function bodyOf(conversationId: string, e: Shows, made: readonly MadeThing[] = []): EventBody {
  switch (e.kind) {
    case 'tool.started':
      return { kind: 'tool.started', turn: e.turn, call: e.call, ...stepOf(e.name, e.input), ...(e.parent !== undefined ? { parent: e.parent } : {}) };
    case 'tool.ended': {
      const images = picturesOf(conversationId, e.pictures);
      return { kind: 'tool.ended', call: e.call, ...(e.input !== undefined ? { input: actByDoor(e.input) ?? e.input } : {}), output: e.output, error: e.error, ...(images.length ? { images } : {}), ...(made.length ? { made } : {}) };
    }
    case 'todos':
      return { kind: 'todos', turn: e.turn, todos: e.todos };
    case 'suggestion':
      return { kind: 'suggestion', turn: e.turn, text: e.text };
    case 'task.started':
      return { kind: 'task.started', task: e.task, description: e.description, ...(e.call !== undefined ? { call: e.call } : {}), background: e.background, ...(e.link !== undefined ? { link: e.link } : {}) };
    case 'task.ended':
      return { kind: 'task.ended', task: e.task, status: e.status, summary: e.summary };
    case 'compacted':
      return { kind: 'compacted', trigger: e.trigger, before: e.before, ...(e.after !== undefined ? { after: e.after } : {}) };
    case 'turn.grew':
      return { kind: 'turn.grew', turn: e.turn, usd: e.usd, steps: e.steps, ...(e.costUsd !== undefined ? { costUsd: e.costUsd } : {}) };
    case 'limits':
      return { kind: 'limits', status: e.status, ...(e.window !== undefined ? { window: e.window } : {}), ...(e.used !== undefined ? { used: e.used } : {}), ...(e.resetsAt !== undefined ? { resetsAt: e.resetsAt } : {}) };
  }
}
