import { afterAll, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// The released plugin's remote wiring: the static headers in mcp.remote.json
// and the headers helper Claude Code runs before it connects.
const ROOT = join(import.meta.dir, '..');
const scratch = mkdtempSync(join(tmpdir(), 'vantage-headers-'));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

let n = 0;
/** A config home, with a hub link file for the given hub when one is given. */
function home(hub?: string): string {
  const dir = join(scratch, `config-${n++}`);
  mkdirSync(join(dir, 'vantage'), { recursive: true });
  if (hub) writeFileSync(join(dir, 'vantage', 'hub.json'), JSON.stringify({ url: hub, token: 'vt_saved' }, null, 2));
  return dir;
}

function headers(env: Record<string, string>): Record<string, string> {
  const run = Bun.spawnSync(['sh', join(ROOT, 'scripts', 'mcp-headers.sh')], { env: { PATH: process.env['PATH'] ?? '', HOME: scratch, ...env } });
  expect(run.exitCode).toBe(0);
  return JSON.parse(run.stdout.toString()) as Record<string, string>;
}

const SERVER = 'https://hub.example.com/mcp';

describe('the remote plugin headers', () => {
  test('send no static Authorization, so a person with no token signs in through the hub', () => {
    const wiring = JSON.parse(readFileSync(join(ROOT, '.claude-plugin', 'mcp.remote.json'), 'utf8')) as { vantage: { headers?: Record<string, string> } };
    const names = Object.keys(wiring.vantage.headers ?? {}).map((h) => h.toLowerCase());
    expect(names).not.toContain('authorization');
    // VANTAGE_HUB_TOKEN, else the plugin's setting: Claude Code keeps both out of the helper.
    expect(wiring.vantage.headers?.['x-vantage-token']).toBe('${VANTAGE_HUB_TOKEN:-${user_config.hub_token}}');
  });

  test('with no token anywhere, the helper adds no Authorization', () => {
    expect(headers({ XDG_CONFIG_HOME: home(), CLAUDE_CODE_MCP_SERVER_URL: SERVER })).toEqual({});
  });

  test('the login file is sent to its own hub only', () => {
    expect(headers({ XDG_CONFIG_HOME: home('https://hub.example.com/'), CLAUDE_CODE_MCP_SERVER_URL: SERVER })).toEqual({ Authorization: 'Bearer vt_saved' });
    expect(headers({ XDG_CONFIG_HOME: home('https://other.example.org'), CLAUDE_CODE_MCP_SERVER_URL: SERVER })).toEqual({});
  });
});
