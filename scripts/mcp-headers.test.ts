import { afterAll, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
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

/** The sign-in the helper sends, apart from the session's key, which it sends wherever it finds its process (session.test.ts), and the machine's listener key. */
function signIn(env: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(headers(env)).filter(([name]) => name !== 'x-vantage-run-key' && name !== 'x-vantage-listener-key'));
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
    expect(signIn({ XDG_CONFIG_HOME: home(), CLAUDE_CODE_MCP_SERVER_URL: SERVER })).toEqual({});
  });

  test('the login file is sent to its own hub only', () => {
    expect(signIn({ XDG_CONFIG_HOME: home('https://hub.example.com/'), CLAUDE_CODE_MCP_SERVER_URL: SERVER })).toEqual({ Authorization: 'Bearer vt_saved' });
    expect(signIn({ XDG_CONFIG_HOME: home('https://other.example.org'), CLAUDE_CODE_MCP_SERVER_URL: SERVER })).toEqual({});
  });

  test("Tender's token is sent to the hub the estate named, before the saved login, which answers when Tender has none", () => {
    const bin = join(scratch, `bin-${n++}`);
    mkdirSync(bin);
    writeFileSync(join(bin, 'tender'), '#!/bin/sh\n[ "$1 $2" = "token https://hub.example.com" ] || exit 1\necho eyJ.broker.sig\n', { mode: 0o755 });
    const PATH = `${bin}:${process.env['PATH'] ?? ''}`;
    expect(signIn({ PATH, XDG_CONFIG_HOME: home(), CLAUDE_CODE_MCP_SERVER_URL: SERVER })).toEqual({ Authorization: 'Bearer eyJ.broker.sig' });
    expect(signIn({ PATH, XDG_CONFIG_HOME: home(), CLAUDE_CODE_MCP_SERVER_URL: 'https://other.example.org/mcp' })).toEqual({});
    expect(signIn({ PATH, XDG_CONFIG_HOME: home('https://hub.example.com'), CLAUDE_CODE_MCP_SERVER_URL: SERVER })).toEqual({ Authorization: 'Bearer eyJ.broker.sig' });
    writeFileSync(join(bin, 'tender'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
    expect(signIn({ PATH, XDG_CONFIG_HOME: home('https://hub.example.com'), CLAUDE_CODE_MCP_SERVER_URL: SERVER })).toEqual({ Authorization: 'Bearer vt_saved' });
  });

  test('every connection to a hub sends that hub its one listener key, readable by the person alone', () => {
    const config = home();
    const env = { XDG_CONFIG_HOME: config, CLAUDE_CODE_MCP_SERVER_URL: SERVER };
    const key = headers(env)['x-vantage-listener-key'];
    expect(key).toMatch(/^[0-9a-f]{64}$/);
    expect(headers(env)['x-vantage-listener-key']).toBe(key);
    const kept = join(config, 'vantage', 'listener', 'hubs', 'hub.example.com');
    expect(readFileSync(join(kept, 'url'), 'utf8')).toBe('https://hub.example.com');
    expect(statSync(join(kept, 'key')).mode & 0o077).toBe(0);
    expect(headers({ ...env, CLAUDE_CODE_MCP_SERVER_URL: 'https://other.example.org/mcp' })['x-vantage-listener-key']).not.toBe(key);
  });
});
