/** Anthropic's Messages API: one user turn, the tool forced, its input read back. */
import { ModelError, type ModelHttp, type ToolAnswer, type ToolRequest } from './provider.ts';

interface Content {
  readonly type: string;
  readonly name?: string;
  readonly input?: unknown;
}

/** Models that refuse a forced tool, learned from their refusal: they are asked to call the tool, and pick it themselves. */
const unforced = new Set<string>();

export async function askAnthropic(http: ModelHttp, req: ToolRequest): Promise<ToolAnswer> {
  const call = (forced: boolean) =>
    http(
      '/messages',
      {
        model: req.model,
        max_tokens: req.maxTokens,
        system: forced ? req.system : `${req.system}\n\nAnswer only by calling the tool ${req.tool.name}.`,
        messages: [{ role: 'user', content: req.prompt }],
        tools: [{ name: req.tool.name, description: req.tool.description, input_schema: req.tool.schema }],
        tool_choice: forced ? { type: 'tool', name: req.tool.name } : { type: 'auto' },
      },
      { 'anthropic-version': '2023-06-01' },
    );
  let json: Record<string, unknown>;
  try {
    json = await call(!unforced.has(req.model));
  } catch (err) {
    if (!(err instanceof ModelError && err.status === 400 && /tool_choice/.test(err.message))) throw err;
    unforced.add(req.model);
    json = await call(false);
  }
  const u = (json['usage'] ?? {}) as { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number; cache_creation_input_tokens?: number };
  const usage = { input: u.input_tokens ?? 0, output: u.output_tokens ?? 0, cacheRead: u.cache_read_input_tokens ?? 0, cacheWrite: u.cache_creation_input_tokens ?? 0 };
  if (json['stop_reason'] === 'max_tokens') throw new ModelError('the answer was cut off before it finished; ask for fewer changes at once', undefined, usage);
  const used = ((json['content'] ?? []) as Content[]).find((c) => c.type === 'tool_use' && c.name === req.tool.name);
  if (!used) throw new ModelError('the model answered without the tool call', undefined, usage);
  return { input: used.input, usage };
}
