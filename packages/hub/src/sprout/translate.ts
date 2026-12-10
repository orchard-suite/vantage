/**
 * Reads one turn of Claude Code's messages as the chat's events
 * (contract.ts). The answer's text and thinking come from the stream as
 * they grow; a tool call comes whole from the assistant's message, and its
 * end from the result Claude Code hands back. The tools a person answers
 * (a question, a plan) are told by the engine as asks, and a todo list as
 * its own event, so none of them shows as a plain tool call. A picture a
 * tool returns is named on its end and held for the run to keep.
 */
import type { SDKAssistantMessage, SDKMessage, SDKPartialAssistantMessage, SDKResultMessage, SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';
import { viewedPicture, type ViewedPicture } from './attachments.ts';
import type { EventBody, Todo, Tokens, TurnOutcome } from './contract.ts';

/** Tools the chat draws as something other than a call: asks and the todo list. */
/** What a turn that Claude Code ended at its most steps says. */
export const STEPS_SPENT = 'This turn took all the steps its budget allows, and ended there.';

export const ASK_TOOLS: ReadonlySet<string> = new Set(['AskUserQuestion', 'ExitPlanMode']);
const TODO_TOOL = 'TodoWrite';
/** A tool's output past this many characters is cut; the model still saw it whole. */
export const OUTPUT_LIMIT = 20_000;

type Block = SDKAssistantMessage['message']['content'][number];
type StreamEvent = SDKPartialAssistantMessage['event'];

export interface TurnTotals {
  readonly outcome: TurnOutcome;
  readonly tokens: Tokens;
  /** What the turn cost, from Claude Code's running total. */
  readonly costUsd: number;
  readonly error?: string;
}

export class TurnReader {
  /** The answer's parts so far, across every model call of the turn. */
  private blocks: number;
  /** This model call's content index to the turn's part. */
  private parts = new Map<number, { readonly block: number; readonly kind: 'text' | 'thinking' }>();
  /** Calls the chat draws apart, whose results it never shows as a tool's. */
  private hidden = new Set<string>();
  private stopped = false;
  /** The model's usage limits as last told, so the chat hears only a change. */
  private limits = '';
  /** The newest entry of the session's own chain this turn wrote: where a person may go back to. */
  private last: string | undefined;
  /** Pictures tools returned that the run has not kept yet. */
  private pictures: ViewedPicture[] = [];

  constructor(
    readonly turn: string,
    /** Claude Code's running cost before this turn. */
    private readonly costBefore: number,
    /** The parts the answer already has, for a turn another copy began: this one numbers on from there. */
    blocks = 0,
  ) {
    this.blocks = blocks;
  }

  /** The person stopped the turn; its end reads as stopped, not failed. */
  stop(): void {
    this.stopped = true;
  }

  /** The pictures tools returned since the last take, for the run to keep before it writes the events that name them. */
  takePictures(): ViewedPicture[] {
    const taken = this.pictures;
    this.pictures = [];
    return taken;
  }

  /** Where the session stood at the turn's newest entry, once the turn wrote one. */
  get point(): string | undefined {
    return this.last;
  }

  /** Whether the turn was stopped. */
  get halted(): boolean {
    return this.stopped;
  }

  read(m: SDKMessage): EventBody[] {
    if ((m.type === 'assistant' || m.type === 'user') && m.parent_tool_use_id === null && m.uuid && !('isReplay' in m && m.isReplay)) this.last = m.uuid;
    switch (m.type) {
      case 'stream_event':
        return m.parent_tool_use_id === null ? this.stream(m.event) : [];
      case 'assistant':
        return this.calls(m);
      case 'user':
        return this.results(m);
      case 'system':
        if (m.subtype === 'task_started') return [{ kind: 'task.started', task: m.task_id, description: m.description, ...(m.tool_use_id ? { call: m.tool_use_id } : {}), background: m.is_backgrounded ?? false }];
        if (m.subtype === 'task_notification') return [{ kind: 'task.ended', task: m.task_id, status: m.status, summary: m.summary }];
        if (m.subtype === 'compact_boundary') return [{ kind: 'compacted', trigger: m.compact_metadata.trigger, before: m.compact_metadata.pre_tokens, ...(m.compact_metadata.post_tokens !== undefined ? { after: m.compact_metadata.post_tokens } : {}) }];
        return [];
      case 'rate_limit_event':
        return this.usage(m.rate_limit_info);
      default:
        return [];
    }
  }

  /** The model's usage limits for the credential Sprout spends, when they changed. */
  private usage(i: Extract<SDKMessage, { type: 'rate_limit_event' }>['rate_limit_info']): EventBody[] {
    const e: EventBody = { kind: 'limits', status: i.status, ...(i.rateLimitType ? { window: i.rateLimitType } : {}), ...(i.utilization !== undefined ? { used: i.utilization } : {}), ...(i.resetsAt ? { resetsAt: new Date(i.resetsAt * 1000).toISOString() } : {}) };
    const said = JSON.stringify(e);
    if (said === this.limits) return [];
    this.limits = said;
    return [e];
  }

  /** The turn's totals from its result. */
  totals(r: SDKResultMessage): TurnTotals {
    const u = r.usage;
    const tokens: Tokens = { input: u.input_tokens, output: u.output_tokens, cacheRead: u.cache_read_input_tokens, cacheWrite: u.cache_creation_input_tokens };
    const costUsd = Math.max(0, r.total_cost_usd - this.costBefore);
    if (this.stopped) return { outcome: 'stopped', tokens, costUsd };
    if (r.subtype === 'success' && !r.is_error) return { outcome: 'done', tokens, costUsd };
    // Graft ended a background turn at the most steps its seat may take.
    if (r.subtype === 'error_max_turns') return { outcome: 'failed', tokens, costUsd, error: STEPS_SPENT };
    const error = r.subtype === 'success' ? r.result : r.errors.join('; ') || r.subtype;
    return { outcome: 'failed', tokens, costUsd, error };
  }

  private stream(e: StreamEvent): EventBody[] {
    if (e.type === 'message_start') {
      this.parts = new Map();
      return [];
    }
    if (e.type === 'content_block_start') {
      const kind = e.content_block.type === 'text' ? 'text' : e.content_block.type === 'thinking' ? 'thinking' : undefined;
      if (kind) this.parts.set(e.index, { block: this.blocks++, kind });
      return [];
    }
    if (e.type !== 'content_block_delta') return [];
    const part = this.parts.get(e.index);
    if (!part) return [];
    // A thinking part may arrive with nothing in it when its text is not shown; nothing is written for it.
    if ((e.delta.type === 'text_delta' && !e.delta.text) || (e.delta.type === 'thinking_delta' && !e.delta.thinking)) return [];
    if (e.delta.type === 'text_delta' && part.kind === 'text') return [{ kind: 'text', turn: this.turn, block: part.block, delta: e.delta.text }];
    if (e.delta.type === 'thinking_delta' && part.kind === 'thinking') return [{ kind: 'thinking', turn: this.turn, block: part.block, delta: e.delta.thinking }];
    return [];
  }

  private calls(m: SDKAssistantMessage): EventBody[] {
    const out: EventBody[] = [];
    for (const b of m.message.content) {
      const call = toolUse(b);
      if (!call) continue;
      if (ASK_TOOLS.has(call.name)) this.hidden.add(call.id);
      else if (call.name === TODO_TOOL) {
        this.hidden.add(call.id);
        // A subagent's own list is its own: the conversation's list is Sprout's.
        if (!m.parent_tool_use_id) out.push({ kind: 'todos', turn: this.turn, todos: todosOf(call.input) });
      } else out.push({ kind: 'tool.started', turn: this.turn, call: call.id, name: call.name, input: call.input, ...(m.parent_tool_use_id ? { parent: m.parent_tool_use_id } : {}) });
    }
    return out;
  }

  private results(m: SDKUserMessage): EventBody[] {
    const content = m.message.content;
    if (typeof content === 'string') return [];
    const out: EventBody[] = [];
    for (const b of content) {
      if (b.type !== 'tool_result' || this.hidden.has(b.tool_use_id)) continue;
      const pictures = picturesOf(b.content);
      this.pictures.push(...pictures);
      const images = [...new Set(pictures.map((p) => p.id))];
      out.push({ kind: 'tool.ended', call: b.tool_use_id, output: outputText(b.content), error: b.is_error ?? false, ...(images.length ? { images } : {}) });
    }
    return out;
  }
}

function toolUse(b: Block): { id: string; name: string; input: unknown } | undefined {
  if (b.type === 'tool_use' || b.type === 'server_tool_use' || b.type === 'mcp_tool_use') return { id: b.id, name: b.name, input: b.input };
  return undefined;
}

type ResultContent = Extract<Exclude<SDKUserMessage['message']['content'], string>[number], { type: 'tool_result' }>['content'];

/** A tool's output as text: its text parts joined, a picture named, cut at OUTPUT_LIMIT. */
export function outputText(c: ResultContent): string {
  const text = c === undefined ? '' : typeof c === 'string' ? c : c.map((p) => (p.type === 'text' ? p.text : `[${p.type}]`)).join('\n');
  return text.length > OUTPUT_LIMIT ? `${text.slice(0, OUTPUT_LIMIT)}\n[cut at ${OUTPUT_LIMIT} characters]` : text;
}

function picturesOf(c: ResultContent): ViewedPicture[] {
  if (!Array.isArray(c)) return [];
  return c.flatMap((p) => (p.type === 'image' && p.source?.type === 'base64' ? (viewedPicture(p.source.media_type, p.source.data) ?? []) : []));
}

function todosOf(input: unknown): Todo[] {
  if (typeof input !== 'object' || input === null || !('todos' in input) || !Array.isArray(input.todos)) return [];
  return input.todos.flatMap((t: unknown): Todo[] => {
    if (typeof t !== 'object' || t === null) return [];
    const content = 'content' in t && typeof t.content === 'string' ? t.content : undefined;
    const status = 'status' in t && (t.status === 'pending' || t.status === 'in_progress' || t.status === 'completed') ? t.status : undefined;
    const activeForm = 'activeForm' in t && typeof t.activeForm === 'string' ? t.activeForm : content;
    return content && status && activeForm ? [{ content, status, activeForm }] : [];
  });
}

/** Text that grew in one batch is one event: each run of pieces of the same part, joined. */
export function joinText(events: readonly EventBody[]): EventBody[] {
  const out: EventBody[] = [];
  for (const e of events) {
    const last = out.at(-1);
    if ((e.kind === 'text' || e.kind === 'thinking') && last?.kind === e.kind && last.turn === e.turn && last.block === e.block) out[out.length - 1] = { ...last, delta: last.delta + e.delta };
    else out.push(e);
  }
  return out;
}
