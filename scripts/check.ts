/**
 * `bun run check`: the file-size gate, then the typecheck and the tests side
 * by side, since neither waits on the other. It fails when any of them does.
 * Its arguments go to the tests: none runs the files the change reaches,
 * `--all` every file, `--all --part 2/6` one part of them.
 */
const root = new URL('..', import.meta.url).pathname;
const children: Bun.Subprocess[] = [];

// A landing that is stopped stops every step, so no test run outlives it.
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    for (const c of children) c.kill(signal);
    process.exit(130);
  });
}

async function run(script: string, args: readonly string[] = []): Promise<number> {
  const child = Bun.spawn(['bun', 'run', script, ...args], { cwd: root, stdio: ['inherit', 'inherit', 'inherit'] });
  children.push(child);
  return child.exited;
}

if ((await run('lint:sizes')) !== 0) process.exit(1);
const [typecheck, test] = await Promise.all([run('typecheck'), run('test', process.argv.slice(2))]);
if (typecheck !== 0) console.error('check: the typecheck failed');
if (test !== 0) console.error('check: the tests failed');
process.exit(typecheck || test ? 1 : 0);
