/** What a run hands Claude Code, and reads from what Claude Code asks: its stream of messages, and a question's shape. */
import type { SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';
import type { ContentBlockParam } from './attachments.ts';
import type { Question } from './contract.ts';

/** Messages for Claude Code, handed over as they come. */
export class Inbox implements AsyncIterable<SDKUserMessage> {
  private readonly items: SDKUserMessage[] = [];
  private waiting: ((r: IteratorResult<SDKUserMessage>) => void) | undefined;
  private ended = false;

  push(m: SDKUserMessage): void {
    const w = this.waiting;
    this.waiting = undefined;
    if (w) w({ value: m, done: false });
    else this.items.push(m);
  }

  end(): void {
    this.ended = true;
    this.waiting?.({ value: undefined, done: true });
    this.waiting = undefined;
  }

  [Symbol.asyncIterator](): AsyncIterator<SDKUserMessage> {
    return {
      next: () => {
        const m = this.items.shift();
        if (m) return Promise.resolve({ value: m, done: false });
        if (this.ended) return Promise.resolve({ value: undefined, done: true });
        return new Promise((resolve) => (this.waiting = resolve));
      },
    };
  }
}

/** A person's words, after the files they sent with them. */
export function userMessage(text: string, files: readonly ContentBlockParam[] = []): SDKUserMessage {
  const content = files.length ? [...files, ...(text ? [{ type: 'text' as const, text }] : [])] : text;
  return { type: 'user', message: { role: 'user', content }, parent_tool_use_id: null, origin: { kind: 'human' } };
}

/** The questions an AskUserQuestion call asks, as the chat shows them. */
export function questionsOf(input: Record<string, unknown>): Question[] {
  const qs = input['questions'];
  if (!Array.isArray(qs)) return [];
  return qs.flatMap((q: unknown): Question[] => {
    if (typeof q !== 'object' || q === null) return [];
    const question = 'question' in q && typeof q.question === 'string' ? q.question : '';
    const header = 'header' in q && typeof q.header === 'string' ? q.header : '';
    const options = 'options' in q && Array.isArray(q.options) ? q.options.flatMap((o: unknown) => (typeof o === 'object' && o !== null && 'label' in o && typeof o.label === 'string' ? [{ label: o.label, description: 'description' in o && typeof o.description === 'string' ? o.description : '' }] : [])) : [];
    return question ? [{ question, header, options, multiSelect: 'multiSelect' in q && q.multiSelect === true }] : [];
  });
}
