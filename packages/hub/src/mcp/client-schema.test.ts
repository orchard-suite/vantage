/**
 * Every tool the hub's MCP endpoint serves fits the strictest client
 * (VAN-5016): plain input schemas, honest read-only hints, and write tools
 * that change only on purpose. A write tool's name, description, and
 * schema are pinned in write-tools.pin.json; a change fails here until the
 * pin is moved on purpose (VANTAGE_WRITE_PIN=1 bun test client-schema),
 * and the release says that approvals of that tool reset.
 */
import { describe, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import { READS, TOOL_READERS } from '@vantage/mcp';
import { bare } from '../testing.ts';
import { agent } from './testing.ts';

const PIN = join(import.meta.dir, 'write-tools.pin.json');

type Schema = Record<string, unknown>;

/** What the strictest client's schema reader cannot take, by path. */
function schemaProblems(schema: unknown, at = '$'): string[] {
  if (!schema || typeof schema !== 'object') return [];
  if (Array.isArray(schema)) return schema.flatMap((s, i) => schemaProblems(s, `${at}[${i}]`));
  const s = schema as Schema;
  const out: string[] = [];
  if (Array.isArray(s['type'])) out.push(`${at}: type lists several types (${(s['type'] as unknown[]).join(', ')})`);
  if ('$ref' in s) out.push(`${at}: $ref`);
  if (typeof s['exclusiveMinimum'] === 'number') out.push(`${at}: a numeric exclusiveMinimum`);
  if (typeof s['exclusiveMaximum'] === 'number') out.push(`${at}: a numeric exclusiveMaximum`);
  const props = s['properties'];
  if (props && typeof props === 'object') {
    const required = new Set(Array.isArray(s['required']) ? (s['required'] as string[]) : []);
    for (const [name, p] of Object.entries(props as Record<string, unknown>)) {
      if (!required.has(name) && nullTyped(p)) out.push(`${at}.${name}: an optional typed as null`);
    }
  }
  for (const [k, v] of Object.entries(s)) if (k !== 'enum' && k !== 'const' && k !== 'default' && k !== 'examples') out.push(...schemaProblems(v, k === 'properties' ? at : `${at}.${k}`));
  return out;
}

function nullTyped(p: unknown): boolean {
  if (!p || typeof p !== 'object') return false;
  const s = p as Schema;
  if (s['type'] === 'null' || (Array.isArray(s['type']) && (s['type'] as unknown[]).includes('null'))) return true;
  return ['anyOf', 'oneOf'].some((k) => Array.isArray(s[k]) && (s[k] as unknown[]).some(nullTyped));
}

/** A write tool's fingerprint: what a client's approval of it is bound to. */
function fingerprint(t: Tool): string {
  return createHash('sha256').update(JSON.stringify({ name: t.name, description: t.description ?? '', inputSchema: t.inputSchema })).digest('hex').slice(0, 16);
}

async function served(): Promise<{ tools: Tool[]; close: () => Promise<void> }> {
  const t = await bare();
  const me = await t.bearer('ada');
  const core = (await (await agent(t, me.headers)).client.listTools()).tools;
  const all = (await (await agent(t, me.headers, '?tools=all')).client.listTools()).tools;
  const byName = new Map([...core, ...all].map((x) => [x.name, x]));
  return { tools: [...byName.values()].sort((a, b) => a.name.localeCompare(b.name)), close: () => t.ctx.db.close() };
}

describe('the strictest client reads every tool (VAN-5016)', () => {
  test('the check catches each shape it forbids', () => {
    expect(schemaProblems({ type: 'object', properties: { a: { type: ['string', 'number'] } } })).toEqual(['$.a: type lists several types (string, number)']);
    expect(schemaProblems({ type: 'object', properties: { a: { $ref: '#/x' } } })).toEqual(['$.a: $ref']);
    expect(schemaProblems({ type: 'object', properties: { a: { type: 'integer', exclusiveMinimum: 0 } } })).toEqual(['$.a: a numeric exclusiveMinimum']);
    expect(schemaProblems({ type: 'object', properties: { a: { anyOf: [{ type: 'string' }, { type: 'null' }] } } })).toEqual(['$.a: an optional typed as null']);
    expect(schemaProblems({ type: 'object', properties: { a: { type: 'string' } } })).toEqual([]);
  });

  test('every tool the endpoint lists passes the schema check', async () => {
    const { tools, close } = await served();
    expect(tools.length).toBeGreaterThan(40);
    expect(tools.flatMap((t) => schemaProblems(t.inputSchema).map((p) => `${t.name} ${p}`))).toEqual([]);
    await close();
  });

  test('every read tool says readOnlyHint, and no write tool does', async () => {
    const { tools, close } = await served();
    const names = new Set(tools.map((t) => t.name));
    expect([...READS].filter((n) => !names.has(n))).toEqual([]);
    expect(tools.filter((t) => READS.has(t.name) && t.annotations?.readOnlyHint !== true).map((t) => t.name)).toEqual([]);
    expect(tools.filter((t) => !READS.has(t.name) && t.annotations?.readOnlyHint === true).map((t) => t.name)).toEqual([]);
    await close();
  });

  test('every write tool says how its words reach a person, so a new one cannot ship unread (VAN-0014 point 5)', async () => {
    const { tools, close } = await served();
    const writes = tools.filter((t) => !READS.has(t.name)).map((t) => t.name);
    expect(writes.filter((n) => !(n in TOOL_READERS)).map((n) => `${n}: say how its words reach a person in tool-readers.ts`)).toEqual([]);
    expect(Object.keys(TOOL_READERS).filter((n) => !writes.includes(n))).toEqual([]);
    await close();
  });

  test('every list over dates takes a range of days, and a long one names the call for its next page', async () => {
    const { tools, close } = await served();
    for (const name of ['vantage_history', 'vantage_mentions']) {
      const props = (tools.find((t) => t.name === name)!.inputSchema.properties ?? {}) as Record<string, unknown>;
      expect([name, 'from' in props, 'to' in props, 'skip' in props]).toEqual([name, true, true, true]);
    }
    await close();
    const t = await bare();
    const me = await t.bearer('ada');
    const a = await agent(t, me.headers);
    for (let i = 0; i < 3; i++) await a.call('vantage_write', { writes: [{ address: '~/journal/2026-11-30', text: `take ${i}` }] });
    const first = await a.call('vantage_history', { address: '~/journal/2026-11-30', limit: 2 });
    expect(first.split('\n').filter((l) => l.includes('revision')).length).toBe(2);
    const next = JSON.parse(/more: vantage_history (\{.*\})/.exec(first)![1]!) as Record<string, unknown>;
    expect(next).toMatchObject({ skip: 2, limit: 2 });
    const rest = await a.call('vantage_history', next);
    expect(rest.split('\n').filter((l) => l.includes('revision')).length).toBe(1);
    expect(rest).not.toContain('more:');
    expect(await a.call('vantage_history', { address: '~/journal/2026-11-30', from: '2000-01-01', to: '2000-01-31' })).toBe('no versions');
  });

  test('a write tool changes only on purpose: its name, description, and schema are pinned', async () => {
    const { tools, close } = await served();
    const pins = Object.fromEntries(tools.filter((t) => !READS.has(t.name)).map((t) => [t.name, fingerprint(t)]));
    if (process.env['VANTAGE_WRITE_PIN'] === '1') writeFileSync(PIN, `${JSON.stringify(pins, null, 2)}\n`);
    expect(pins).toEqual(JSON.parse(readFileSync(PIN, 'utf8')));
    await close();
  });
});
