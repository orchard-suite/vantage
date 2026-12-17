import { describe, expect, test } from 'bun:test';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { silentLogger } from '../log.ts';
import { loadConfig } from '../config.ts';
import { TEST_ENV } from '../testing.ts';
import { providerFromConfig, wireFor, type ToolSpec } from './provider.ts';

const AI_ENV = { AI_BASE_URL: 'https://gateway.test/v1', AI_API_KEY: 'org-key', AI_MODEL: 'claude-test', AI_DAILY_USD: '5' };

/** A tool the model is made to call, as every caller of the provider names one. */
const TOOL: ToolSpec = { name: 'revise', description: 'Hand back the edits.', schema: { type: 'object', properties: { operations: { type: 'array' }, summary: { type: 'string' }, addressed: { type: 'array' } } } };

interface Call {
  readonly url: string;
  readonly headers: Record<string, string>;
  readonly body: Record<string, unknown>;
}

/** A model API that answers /models, and each POST with the next answer in line. */
function modelApi(answers: readonly ((body: Record<string, unknown>) => { status?: number; json: unknown })[]): { fetch: typeof fetch; calls: Call[] } {
  const calls: Call[] = [];
  let next = 0;
  const impl = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = String(input);
    const headers = Object.fromEntries(new Headers(init?.headers).entries());
    if (url.endsWith('/models')) return Response.json({ data: [{ id: 'gpt-test' }, { id: 'claude-test' }] });
    const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
    calls.push({ url, headers, body });
    const answer = answers[next++];
    if (!answer) return Response.json({ error: { message: 'no more answers' } }, { status: 500 });
    const out = answer(body);
    return Response.json(out.json, { status: out.status ?? 200 });
  };
  return { fetch: Object.assign(impl, { preconnect: () => undefined }), calls };
}

describe('the model provider', () => {
  test('Claude models speak Messages, the rest speak Responses, with the key in the configured header', async () => {
    expect(wireFor('claude-sonnet-5-5')).toBe('anthropic');
    expect(wireFor('gpt-5')).toBe('openai');
    const api = modelApi([() => ({ json: { status: 'completed', output: [{ type: 'function_call', name: 'revise', arguments: '{"operations":[],"summary":"x","addressed":[]}' }], usage: { input_tokens: 7, output_tokens: 3, input_tokens_details: { cached_tokens: 4 } } } })]);
    const ai = providerFromConfig(loadConfig({ ...TEST_ENV, ...AI_ENV, AI_KEY_HEADER: 'Authorization' }), api.fetch, silentLogger)!;
    const answer = await ai.ask({ model: 'gpt-test', system: 'sys', prompt: 'do it', tool: TOOL, maxTokens: 100 });
    expect(answer).toEqual({ input: { operations: [], summary: 'x', addressed: [] }, usage: { input: 3, output: 3, cacheRead: 4, cacheWrite: 0 } });
    const call = api.calls[0]!;
    expect(call.url).toBe('https://gateway.test/v1/responses');
    expect(call.headers['authorization']).toBe('Bearer org-key');
    expect(call.body).toMatchObject({ model: 'gpt-test', instructions: 'sys', input: 'do it', max_output_tokens: 100, tool_choice: { type: 'function', name: 'revise' } });
  });

  test('a Claude model that refuses a forced tool is asked again to pick it itself, and never forced again', async () => {
    const refused = () => ({ status: 400, json: { error: { message: 'tool_choice: type "tool" and "any" are not supported for this model.' } } });
    const used = () => ({ json: { content: [{ type: 'tool_use', name: 'revise', input: { operations: [], summary: 'x', addressed: [] } }], usage: { input_tokens: 1, output_tokens: 1 } } });
    const api = modelApi([refused, used, used]);
    const ai = providerFromConfig(loadConfig({ ...TEST_ENV, ...AI_ENV }), api.fetch, silentLogger)!;
    const ask = () => ai.ask({ model: 'claude-unforced', system: 's', prompt: 'p', tool: TOOL, maxTokens: 100 });
    expect((await ask()).input).toEqual({ operations: [], summary: 'x', addressed: [] });
    expect(await ask()).toBeTruthy();
    expect(api.calls.map((c) => (c.body['tool_choice'] as { type: string }).type)).toEqual(['tool', 'auto', 'auto']);
  });

  test('a cut-off answer is an error that still counts its tokens', async () => {
    const api = modelApi([() => ({ json: { stop_reason: 'max_tokens', content: [], usage: { input_tokens: 9, output_tokens: 100 } } })]);
    const ai = providerFromConfig(loadConfig({ ...TEST_ENV, ...AI_ENV }), api.fetch, silentLogger)!;
    const err = await ai.ask({ model: 'claude-test', system: 's', prompt: 'p', tool: TOOL, maxTokens: 100 }).catch((e: unknown) => e);
    expect(err).toMatchObject({ name: 'ModelError', usage: { input: 9, output: 100, cacheRead: 0, cacheWrite: 0 } });
  });

  test('a model API that cannot list its models offers the default alone', async () => {
    const ai = providerFromConfig(loadConfig({ ...TEST_ENV, ...AI_ENV }), Object.assign(async () => new Response('down', { status: 503 }), { preconnect: () => undefined }), silentLogger)!;
    expect(await ai.models()).toEqual(['claude-test']);
  });

  test('a key kept in a file is read on each call, so one that rotates is followed', async () => {
    const file = join(await mkdtemp(join(tmpdir(), 'ai-key-')), 'key');
    await writeFile(file, 'first-key\n');
    const answer = () => ({ json: { content: [{ type: 'tool_use', name: 'revise', input: { operations: [], summary: 'x', addressed: [] } }], usage: { input_tokens: 1, output_tokens: 1 } } });
    const api = modelApi([answer, answer]);
    const ai = providerFromConfig(loadConfig({ ...TEST_ENV, AI_BASE_URL: 'https://gateway.test/v1', AI_MODEL: 'claude-test', AI_KEY_FILE: file }), api.fetch, silentLogger)!;
    const ask = () => ai.ask({ model: 'claude-test', system: 's', prompt: 'p', tool: TOOL, maxTokens: 100 });
    await ask();
    await writeFile(file, JSON.stringify({ account: 'b', token: 'second-key' }));
    await ask();
    expect(api.calls.map((c) => c.headers['x-api-key'])).toEqual(['first-key', 'second-key']);
  });

  test("a Claude subscription's token serves Sprout alone: revisions stay off", () => {
    expect(providerFromConfig(loadConfig({ ...TEST_ENV, ...AI_ENV, AI_KEY_KIND: 'claude-subscription' }), Object.assign(async () => new Response('{}'), { preconnect: () => undefined }), silentLogger)).toBeUndefined();
  });

  test('the base URL needs a key or a key file, and a default model', () => {
    expect(() => loadConfig({ ...TEST_ENV, AI_BASE_URL: 'https://gateway.test/v1' })).toThrow(/AI_API_KEY or AI_KEY_FILE is required[\s\S]*AI_MODEL is required/);
  });
});
