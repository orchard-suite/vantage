/**
 * Sprout's surface, pinned (VAN-5042 point 21): its kernel of instructions,
 * the Claude Code tools it keeps, and the name, description, and schema of
 * every tool it holds. Sprout's own evals run when the pin moves, so a
 * change here fails until the pin is moved on purpose
 * (VANTAGE_SPROUT_PIN=1 bun run test surface), and the landing then runs
 * the cases in evals/cases.
 */
import { describe, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import { inProcess } from '@vantage/mcp';
import { hubTools, sproutDoor } from '../mcp/index.ts';
import { waitsAlone } from '../live/hub-tools.ts';
import { bare } from '../testing.ts';
import { SPROUT_TOOLS } from './engine.ts';
import { webDoor, WEB_TOOLS } from './web.ts';
import { CHIEF_OF_STAFF, NO_LAYERS, sandboxKernel, sproutInstructions } from './instructions.ts';
import { sproutServer } from './tool-asks.ts';

const PIN = join(import.meta.dir, 'evals', 'surface.json');

const hash = (v: unknown): string => createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0, 16);
const prints = (tools: readonly Tool[]): Record<string, string> => Object.fromEntries([...tools].sort((a, b) => a.name.localeCompare(b.name)).map((t) => [t.name, hash({ description: t.description ?? '', inputSchema: t.inputSchema })]));

/** What Sprout is told and holds, as fingerprints. */
async function surface(): Promise<Record<string, unknown>> {
  const t = await bare();
  const me = await t.bearer('ada', { admin: true });
  const door = sproutDoor(t.ctx, me.principal, waitsAlone(), async () => 'held');
  const front = inProcess(door.server);
  const hub = inProcess(hubTools(t.ctx, me.principal));
  const own = inProcess(sproutServer(true));
  const person = { name: 'Ada', email: 'ada@example.com', admin: false, standing: '', layers: NO_LAYERS };
  const out = {
    kernel: {
      member: hash(sproutInstructions(person)),
      admin: hash(sproutInstructions({ ...person, admin: true })),
      outside: hash(sproutInstructions(person, 'You also hold outside tools.')),
      standing: hash(sproutInstructions({ ...person, standing: 'Answer in French.' })),
      layers: hash(sproutInstructions({ ...person, standing: 'Answer in French.', layers: { estate: 'Answer in English.', workspaces: [{ slug: 'shop', name: 'Shop', text: 'Call orders tickets.' }] } })),
      // The day's conversation: the chief of staff skill that ships with Vantage (VAN-5042 point 17).
      chief: hash(sproutInstructions({ ...person, chief: CHIEF_OF_STAFF })),
      // A conversation in a sandbox reads the same kernel back, for the place it runs in (shared-back.ts).
      sandbox: hash(sandboxKernel(person)),
      sandboxWeb: hash(sandboxKernel({ ...person, web: true, chief: CHIEF_OF_STAFF })),
    },
    claudeCode: [...SPROUT_TOOLS],
    // The web, where an estate turns it on (VAN-5042 point 18): its tools and what Sprout is told of them.
    web: { tools: [...WEB_TOOLS], kernel: hash(sproutInstructions({ ...person, web: true })), note: hash(webDoor({ on: true, allow: ['example.com'], block: ['example.net'] })?.note ?? '') },
    front: prints(await front.listTools()),
    hub: prints(await hub.listTools()),
    sprout: prints(await own.listTools()),
  };
  await Promise.all([front.close(), hub.close(), own.close(), door.close()]);
  await t.ctx.db.close();
  return out;
}

describe("Sprout's surface (VAN-5042 point 21)", () => {
  test('matches its pin; a change moves the pin on purpose, and the landing runs the Sprout evals', async () => {
    const now = await surface();
    if (process.env['VANTAGE_SPROUT_PIN'] === '1') writeFileSync(PIN, `${JSON.stringify(now, null, 2)}\n`);
    expect(now).toEqual(JSON.parse(readFileSync(PIN, 'utf8')) as Record<string, unknown>);
  });
});
