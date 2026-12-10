/** Sprout's seats in Graft (ORC-0071): the seat the runtime reads back, and the pipe its Claude Code crosses. */
import { describe, expect, test } from 'bun:test';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import type { SpawnedProcess } from '@anthropic-ai/claude-agent-sdk';
import { seeded } from '../jobs/fixture.ts';
import { SEAT_VERSION, seatLaunch, seatSpawner, type SeatLaunch } from './seat-spawn.ts';
import { GRACE_STEPS, HARD_COST } from './meter.ts';
import { closeSeat, seatHome, startSeat } from './seats.ts';
import { createConversation } from './store.ts';

const quiet = { level: 'error' as const, debug: () => {}, info: () => {}, warn: () => {}, error: () => {}, child: () => quiet };

describe("a Sprout seat's read-back", () => {
  test('the runtime reads a seat back while it runs, held to what its person has left; nobody else does', async () => {
    const { t, ada, bob } = await seeded();
    const minted = await t.json('/api/v1/tokens', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'runtime reader', kind: 'automation', workspace: 'shop-floor', role: 'viewer', agent: 'Graft' }) });
    const reader = { authorization: `Bearer ${minted.body['token'] as string}` };
    const row = await createConversation(t.ctx.db, { orgId: bob.principal.orgId, userId: bob.principal.userId }, '');
    const seat = await startSeat(t.ctx, row);
    expect(seat.home).toBe(seatHome(seat.id));
    expect((await t.json(`/api/v1/sprout/seats/${seat.id}`, { headers: reader })).body).toEqual({ id: seat.id, person: 'bob@example.com', running: true, budget_usd: t.ctx.config.AI_DAILY_USD });
    expect((await t.json(`/api/v1/sprout/seats/${seat.id}`, { headers: bob.headers })).status).toBe(403);
    expect((await t.json('/api/v1/sprout/seats/none-such', { headers: reader })).status).toBe(404);
    await closeSeat(t.ctx.db, seat.id);
    expect((await t.json(`/api/v1/sprout/seats/${seat.id}`, { headers: reader })).body).toMatchObject({ running: false });
    // A turn sent to the background opens a seat held to its card, Graft's hard stops a little past where the turn's meter asks Sprout to stop.
    const away = await startSeat(t.ctx, row, { usd: 2, steps: 50 });
    expect((await t.json(`/api/v1/sprout/seats/${away.id}`, { headers: reader })).body).toEqual({ id: away.id, person: 'bob@example.com', running: true, budget_usd: Math.min(t.ctx.config.AI_DAILY_USD, 2 * HARD_COST), steps: 50 + GRACE_STEPS });
    await t.ctx.db.close();
  });
});

describe("a seat's pipe", () => {
  test("the launch carries the seat's files, its flags, and no credential, path, or telemetry of the hub's", async () => {
    const home = seatHome(`launch${process.pid}`);
    const resume = '/tmp/claude-resume-00000000-0000-4000-8000-000000000001';
    await mkdir(`${home}/plugins/a`, { recursive: true });
    await mkdir(`${resume}/.claude/projects/p`, { recursive: true });
    await writeFile(`${home}/plugins/a/SKILL.md`, '# a');
    await writeFile(`${resume}/.claude/projects/p/s.jsonl`, '{"type":"user"}\n');
    try {
      const l = await seatLaunch(home, {
        args: ['/opt/sdk/cli.js', '--tools', 'Skill', '--plugin-dir', `${home}/plugins/a`],
        cwd: `${home}/work`,
        env: { PATH: '/usr/bin', HOME: home, CLAUDE_CONFIG_DIR: `${resume}/.claude`, TMPDIR: home, ANTHROPIC_API_KEY: 'k', CLAUDE_CODE_OAUTH_TOKEN: 't', OTEL_EXPORTER_OTLP_ENDPOINT: 'http://otel:4318', CLAUDE_CODE_ENABLE_TELEMETRY: '1', ELSEWHERE: '/etc/hub', CLAUDE_CODE_ENTRYPOINT: 'sdk-ts' },
      });
      expect(l).toMatchObject({ version: SEAT_VERSION, home, roots: [resume], cwd: `${home}/work`, args: ['--tools', 'Skill', '--plugin-dir', `${home}/plugins/a`] });
      expect(l.env).toEqual({ CLAUDE_CONFIG_DIR: `${resume}/.claude`, TMPDIR: home, CLAUDE_CODE_ENTRYPOINT: 'sdk-ts' });
      expect(l.files.map((f) => [f.path, Buffer.from(f.data, 'base64').toString()]).sort()).toEqual([
        [`${resume}/.claude/projects/p/s.jsonl`, '{"type":"user"}\n'],
        [`${home}/plugins/a/SKILL.md`, '# a'],
      ]);
    } finally {
      await rm(home, { recursive: true, force: true });
      await rm(resume, { recursive: true, force: true });
    }
  });

  test('stdin and stdout cross the socket with the hub token, the exit is Graft’s, and a kill closes the pipe', async () => {
    const seen: { auth?: string | null; launch?: SeatLaunch } = {};
    const server = Bun.serve<{ launched: boolean }>({
      port: 0,
      fetch(req, srv) {
        seen.auth = req.headers.get('authorization');
        return srv.upgrade(req, { data: { launched: false } }) ? undefined : new Response('no', { status: 400 });
      },
      websocket: {
        message(ws, m) {
          if (!ws.data.launched) {
            ws.data.launched = true;
            seen.launch = JSON.parse(String(m)) as SeatLaunch;
            return;
          }
          if (typeof m === 'string') {
            if (m === '{"end":true}') ws.send('{"exit":7}');
            return;
          }
          ws.send(new TextEncoder().encode(`got ${new TextDecoder().decode(m)}`));
        },
      },
    });
    try {
      const home = seatHome(`pipe${process.pid}`);
      let ended = 0;
      const spawn = seatSpawner({ url: `ws://localhost:${server.port}/v1/seats/x/process`, token: 'runner-secret', home, log: quiet, ended: () => void ended++ });
      const run = (input: string | undefined): Promise<{ out: string; code: number | null; p: SpawnedProcess }> =>
        new Promise((done) => {
          const p = spawn({ command: 'claude', args: ['--tools', 'Skill'], cwd: `${home}/work`, env: {}, signal: new AbortController().signal });
          let out = '';
          p.stdout.on('data', (b: Buffer) => (out += b.toString()));
          p.on('exit', (code) => done({ out, code, p }));
          if (input === undefined) setTimeout(() => p.kill('SIGTERM'), 100);
          else p.stdin.end(input);
        });
      const one = await run('hello');
      expect(seen.auth).toBe('Bearer runner-secret');
      expect(seen.launch).toMatchObject({ home, args: ['--tools', 'Skill'] });
      expect(one).toMatchObject({ out: 'got hello', code: 7 });
      const stopped = await run(undefined);
      expect(stopped.p.killed).toBe(true);
      expect(stopped.code).toBe(143);
      expect(ended).toBe(2);
    } finally {
      void server.stop(true);
    }
  });
});

