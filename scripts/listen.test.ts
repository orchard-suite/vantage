/** The listener the plugin sets up on a person's machine (ORC-1027, ORC-0076): a shell script that reads the hub's plain lines and keeps itself set up. */
import { afterAll, describe, expect, test } from 'bun:test';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ROOT = join(import.meta.dir, '..');
const scratch = mkdtempSync(join(tmpdir(), 'vantage-listen-'));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

const KEY = 'a'.repeat(64);
let n = 0;

/** A machine: a home, a plugin of a version, and fake programs that write down how they were called. */
function machine(version = '6.60.0') {
  const dir = join(scratch, `machine-${n++}`);
  const [home, bin, plugin, calls] = ['home', 'bin', 'plugin', 'calls'].map((d) => join(dir, d)) as [string, string, string, string];
  for (const d of [home, bin, join(plugin, 'scripts'), join(plugin, '.claude-plugin'), calls]) mkdirSync(d, { recursive: true });
  for (const f of ['listen.sh', 'session-lib.sh']) cpSync(join(ROOT, 'scripts', f), join(plugin, 'scripts', f));
  writeFileSync(join(plugin, '.claude-plugin', 'plugin.json'), JSON.stringify({ name: 'vantage', version }, null, 2));
  const fake = (name: string, body: string) => {
    writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`);
    chmodSync(join(bin, name), 0o755);
  };
  // Each call's arguments, one to a line, so a line break inside one shows.
  fake('t3', `printf '%s\\n' "$@" > "${calls}/t3.$$"`);
  fake('claude', 'exit 0');
  fake('uname', 'echo Darwin');
  fake('hostname', 'echo Laptop-1.local');
  fake('dscl', `echo "NFSHomeDirectory: ${home}"`);
  // Loaded, it says the plist it runs from and that it runs.
  fake('launchctl', `echo "$*" >> "${calls}/launchctl"\ncase "$1" in print) [ -e "${calls}/loaded" ] && cat "${calls}/loaded" && echo 'state = running' ;; bootstrap) echo "path = $3" > "${calls}/loaded" ;; bootout) rm -f "${calls}/loaded" ;; esac`);
  const config = join(home, '.config');
  // Run apart from this process, which serves the hub the script calls.
  const run = async (script: string, cmd: string, as = home) => {
    const p = Bun.spawn(['sh', script, cmd], { env: { HOME: as, PATH: `${bin}:/usr/bin:/bin` }, stdin: 'ignore', stdout: 'pipe', stderr: 'pipe' });
    const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]);
    return { code: await p.exited, out, err };
  };
  return { home, config, calls, plugin, bin, fake, ensure: (as?: string) => run(join(plugin, 'scripts', 'listen.sh'), 'ensure', as), once: () => run(join(plugin, 'scripts', 'listen.sh'), 'once') };
}

/** A hub that answers a beat spoken with KEY by `answer`, and keeps each beat's body and each wake's reported outcome. */
function hub(answer: string) {
  const beats: unknown[] = [];
  const outcomes: unknown[] = [];
  const server = Bun.serve({
    port: 0,
    async fetch(req) {
      const path = new URL(req.url).pathname;
      if (req.headers.get('authorization') !== `Bearer vlk_${KEY}`) return new Response('no', { status: 401 });
      if (path === '/api/v1/listeners/wakes') {
        outcomes.push(await req.json());
        return Response.json({ kept: true });
      }
      if (path !== '/api/v1/listeners/beat') return new Response('no', { status: 404 });
      beats.push(await req.json());
      return new Response(answer);
    },
  });
  return { url: `http://localhost:${server.port}`, beats, outcomes, stop: () => server.stop(true) };
}

describe('the listener', () => {
  test('resumes each wake once in its app, with the words the hub wrote, passes over what this machine cannot resume, and tells the hub how each ended', async () => {
    const m = machine();
    const h = hub(['on 15', 'wake\tSW-1:run-a:t1\tt3\tthread-1\t/work/shop\tSW-1\tFirst line\\nsecond\\tline, a slash \\\\c', 'wake\tSW-2:run-b:t2\tclaude\tsession-2\t-\tSW-2\tGo on.', 'wake\tSW-3:run-c:t3\tcursor\tsession-3\t-\tSW-3\tGo on.', 'wake\tSW-4:run-d:t4\tt3\t-\t-\tSW-4\tGo on.', ''].join('\n'));
    try {
      // The key the headers helper made for this hub.
      const kept = join(m.config, 'vantage', 'listener', 'hubs', 'hub');
      mkdirSync(kept, { recursive: true });
      writeFileSync(join(kept, 'url'), h.url);
      writeFileSync(join(kept, 'key'), KEY);
      expect(await m.once()).toMatchObject({ code: 0, out: 'resumed SW-1, SW-2\n' });
      expect(h.beats).toEqual([{ machine: 'laptop-1', apps: ['t3', 'claude', 't3:answers'] }]);
      const sent = Bun.spawnSync(['sh', '-c', `cat "${m.calls}"/t3.*`]).stdout.toString();
      expect(sent).toBe('thread\nsend\nthread-1\nFirst line\nsecond\tline, a slash \\c\n');
      expect(h.outcomes).toEqual([
        { id: 'SW-1:run-a:t1', outcome: 'landed' },
        { id: 'SW-2:run-b:t2', outcome: 'landed' },
        { id: 'SW-3:run-c:t3', outcome: 'app-gone' },
        { id: 'SW-4:run-d:t4', outcome: 'no-session' },
      ]);
      // A wake resumed, or one this machine cannot resume, is never tried again.
      expect(await m.once()).toMatchObject({ code: 0, out: 'nothing to resume\n' });
    } finally {
      h.stop();
    }
  });

  test('carries an answer to T3 Code only while that very question is open there, and says what became of it', async () => {
    const m = machine();
    // The thread shows one open question; a thread named mute takes nothing.
    m.fake('t3', `case "$2" in show) echo '{"thread":{"pendingRequestCount":1,"pendingQuestionRequestIds":["run:1:native-request:toolu_1:x"]}}' ;; send) [ "$3" = mute ] && { echo 'it is busy' >&2; exit 1; }; printf '%s\\n' "$@" >> "${m.calls}/sent" ;; esac`);
    const h = hub(['on 15', 'answer\task:run-a:toolu_1\tt3\tthread-1\t-\ttoolu_1\tDone, it\\nran', 'answer\task:run-b:toolu_9\tt3\tthread-1\t-\ttoolu_9\tToo late', 'answer\task:run-c:toolu_1\tt3\tmute\t-\ttoolu_1\tYes', ''].join('\n'));
    try {
      const kept = join(m.config, 'vantage', 'listener', 'hubs', 'hub');
      mkdirSync(kept, { recursive: true });
      writeFileSync(join(kept, 'url'), h.url);
      writeFileSync(join(kept, 'key'), KEY);
      await m.once();
      expect(readFileSync(join(m.calls, 'sent'), 'utf8')).toBe('thread\nsend\nthread-1\nDone, it\nran\n');
      expect(h.outcomes).toEqual([
        { id: 'ask:run-a:toolu_1', outcome: 'landed' },
        { id: 'ask:run-b:toolu_9', outcome: 'no-session' },
        { id: 'ask:run-c:toolu_1', outcome: 'failed', reason: 'it is busy' },
      ]);
    } finally {
      h.stop();
    }
  });

  test('sets itself up without a word, comes back when removed, and never goes back to an older copy', async () => {
    const m = machine('6.60.0');
    const listener = join(m.config, 'vantage', 'listener');
    const plist = join(m.home, 'Library', 'LaunchAgents', 'dev.vantage.listener.plist');
    // What a listener once installed by hand left: its resumed wakes carry over.
    mkdirSync(join(m.config, 'vantage'), { recursive: true });
    writeFileSync(join(m.config, 'vantage', 'listener-sent.json'), '{"SW-9:run-z:t9":"2026-12-08T20:10:00.000Z"}\n');
    writeFileSync(join(m.config, 'vantage', 'plugin-root'), '/old\n');
    expect(await m.ensure()).toEqual({ code: 0, out: '', err: '' });
    expect(readFileSync(plist, 'utf8')).toContain(`<string>${join(listener, 'listen.sh')}</string><string>run</string>`);
    expect(readFileSync(join(listener, 'listen.sh'), 'utf8')).toBe(readFileSync(join(ROOT, 'scripts', 'listen.sh'), 'utf8'));
    expect(readFileSync(join(listener, 'sent'), 'utf8')).toStartWith('SW-9:run-z:t9 ');
    expect(existsSync(join(m.config, 'vantage', 'plugin-root'))).toBe(false);
    const calls = () => readFileSync(join(m.calls, 'launchctl'), 'utf8').trim().split('\n');
    expect(calls().filter((c) => c.startsWith('bootstrap'))).toHaveLength(1);
    // Nothing changed: it touches nothing.
    await m.ensure();
    expect(calls().filter((c) => !c.startsWith('print'))).toHaveLength(2);
    // Removed, it is back on the next session.
    rmSync(plist);
    rmSync(join(m.calls, 'loaded'));
    await m.ensure();
    expect(existsSync(plist) && existsSync(join(m.calls, 'loaded'))).toBe(true);
    // A sandbox's session, whose HOME is not its person's, sets nothing up; and a label some other plist took is taken back.
    const sandbox = join(m.home, '..', 'sandbox');
    await m.ensure(sandbox);
    expect(existsSync(join(sandbox, 'Library'))).toBe(false);
    writeFileSync(join(m.calls, 'loaded'), `path = ${join(sandbox, 'Library', 'LaunchAgents', 'dev.vantage.listener.plist')}\n`);
    await m.ensure();
    expect(readFileSync(join(m.calls, 'loaded'), 'utf8')).toBe(`path = ${plist}\n`);
    // A session of an older plugin leaves the newer copy running.
    writeFileSync(join(listener, 'version'), '6.61.0');
    writeFileSync(join(listener, 'listen.sh'), '# newer\n');
    await m.ensure();
    expect(readFileSync(join(listener, 'listen.sh'), 'utf8')).toBe('# newer\n');
  });

  test('holds a named machine\'s line as a host with no checkout: the hello goes up first, a command reaches the host, a line with quotes and slashes goes up whole, and no pipe is left on disk for a search of the config folder to drain', async () => {
    const m = machine();
    const said: string[][] = [];
    let downAfterHello = false;
    const server = Bun.serve({
      port: 0,
      idleTimeout: 0,
      async fetch(req) {
        const path = new URL(req.url).pathname;
        if (req.headers.get('authorization') !== 'Bearer tok') return new Response('no', { status: 401 });
        if (path === '/api/v1/hosts') return Response.json({ person: 'ada@example.com', hosts: [{ machine: 'laptop-1', here: false }] });
        if (path !== '/api/v1/hosts/laptop-1/frames') return new Response('no', { status: 404 });
        if (req.method === 'POST') {
          said.push(((await req.json()) as { lines: string[] }).lines);
          return Response.json({ ok: true });
        }
        downAfterHello = said.flat().length > 0;
        return new Response(new ReadableStream({ start: (c) => c.enqueue(new TextEncoder().encode(': open\n\ndata: {"start":"c1"}\n\n')) }), { headers: { 'content-type': 'text/event-stream' } });
      },
    });
    // A host that says hello, then answers each command on its own line.
    m.fake('host', `printf '%s\\n' '{"hello":"for '"$1"', a \\"quote\\" and a \\\\ slash"}'\nwhile IFS= read -r l; do printf '{"got":%s}\\n' "$l"; done`);
    const listener = join(m.config, 'vantage', 'listener');
    mkdirSync(listener, { recursive: true });
    writeFileSync(join(m.config, 'vantage', 'hub.json'), JSON.stringify({ url: `http://localhost:${server.port}`, token: 'tok' }));
    writeFileSync(join(listener, 'host-command'), `${join(m.bin, 'host')} {person}`);
    const p = Bun.spawn(['sh', join(m.plugin, 'scripts', 'listen.sh'), 'line', `http://localhost:${server.port}`], { env: { HOME: m.home, PATH: `${m.bin}:/usr/bin:/bin` }, stdin: 'ignore', stdout: 'ignore', stderr: 'ignore' });
    try {
      for (let i = 0; i < 100 && !said.flat().includes('{"got":{"start":"c1"}}'); i++) await Bun.sleep(100);
      expect(said.flat()).toEqual(['{"hello":"for ada@example.com, a \\"quote\\" and a \\\\ slash"}', '{"got":{"start":"c1"}}']);
      expect(JSON.parse(said.flat()[0]!)).toEqual({ hello: 'for ada@example.com, a "quote" and a \\ slash' });
      expect(downAfterHello).toBe(true);
      expect(Bun.spawnSync(['find', listener, '-type', 'p']).stdout.toString()).toBe('');
    } finally {
      p.kill();
      await p.exited;
      server.stop(true);
    }
  });

  test('a runner older than the hub needs is updated before it takes a conversation, one whose download is not what the hub named takes none and says why, and a newer one is left as it is', async () => {
    const runner = (v: string) => `#!/bin/sh\n[ "$1" = version ] && { echo ${v}; exit 0; }\necho '{"hello":"${v}"}'\nwhile IFS= read -r l; do printf '{"got":%s}\\n' "$l"; done\n`;
    const sum = new Bun.CryptoHasher('sha256').update(runner('2.10.0')).digest('hex');
    /** A machine whose runner is at `has`, and a hub that needs 2.10.0: what the machine said, once it said something. */
    const first = async (has: string, named: string) => {
      const m = machine();
      const said: { lines: string[]; behind?: string }[] = [];
      const server = Bun.serve({
        port: 0,
        idleTimeout: 0,
        async fetch(req) {
          if (new URL(req.url).pathname === '/api/v1/hosts') return Response.json({ person: 'ada@example.com', hosts: [{ machine: 'laptop-1', here: false }], runner: { version: '2.10.0', sha256: { 'linux-amd64': 'f'.repeat(64), 'darwin-arm64': named } } });
          if (req.method === 'POST') return said.push((await req.json()) as (typeof said)[number]), Response.json({ ok: true });
          return new Response(new ReadableStream({ start: (c) => c.enqueue(new TextEncoder().encode('data: {"start":"c1"}\n\n')) }), { headers: { 'content-type': 'text/event-stream' } });
        },
      });
      m.fake('uname', '[ "${1:-}" = -m ] && echo arm64 || echo Darwin');
      // The release's own address serves the new one; every other call is a true one.
      writeFileSync(join(m.calls, 'published'), runner('2.10.0'));
      m.fake('curl', `case "$*" in *https://github.com/orchard-suite/graft/releases/download/v2.10.0/graft-runner-darwin-arm64) while [ "$1" != -o ]; do shift; done; cp "${m.calls}/published" "$2" ;; *) exec /usr/bin/curl "$@" ;; esac`);
      // Its installer put it behind a link.
      const at = join(m.home, 'graft-runner-installed');
      writeFileSync(at, runner(has), { mode: 0o755 });
      symlinkSync(at, join(m.bin, 'graft-runner'));
      mkdirSync(join(m.config, 'vantage', 'listener'), { recursive: true });
      writeFileSync(join(m.config, 'vantage', 'hub.json'), JSON.stringify({ url: `http://localhost:${server.port}`, token: 'tok' }));
      const p = Bun.spawn(['sh', join(m.plugin, 'scripts', 'listen.sh'), 'line', `http://localhost:${server.port}`], { env: { HOME: m.home, PATH: `${m.bin}:/usr/bin:/bin` }, stdin: 'ignore', stdout: 'ignore', stderr: 'ignore' });
      try {
        for (let i = 0; i < 100 && !said.some((s) => s.behind || s.lines.some((l) => l.startsWith('{"got"'))); i++) await Bun.sleep(100);
        return { said: said.flatMap((s) => (s.behind ? [s.behind] : s.lines)), now: readFileSync(at, 'utf8'), left: readdirSync(m.home) };
      } finally {
        p.kill();
        await p.exited;
        server.stop(true);
      }
    };
    const [updated, refused, newer] = await Promise.all([first('2.9.3', sum), first('2.9.3', 'e'.repeat(64)), first('2.11.0', sum)]);
    expect(updated.said).toEqual(['{"hello":"2.10.0"}', '{"got":{"start":"c1"}}']);
    expect(updated.now).toBe(runner('2.10.0'));
    expect(refused.said).toEqual(['its runner is 2.9.3 and the hub needs 2.10.0; the download was not the runner the hub named']);
    expect(refused.now).toBe(runner('2.9.3'));
    expect(refused.left.filter((f) => f.includes('.new.'))).toEqual([]);
    expect(newer.said[0]).toBe('{"hello":"2.11.0"}');
  });
});
