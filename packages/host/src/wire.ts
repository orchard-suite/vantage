/**
 * A wire to a host: lines out, lines back. The contract's frames cross it
 * one to a line, whatever carries them: a process's stdin and stdout, a
 * socket, or two queues in one process.
 */
import { spawn } from 'node:child_process';

export interface Wire {
  /** Writes one line to the host. */
  send(line: string): void;
  /** The lines the host writes, in order, until it ends. */
  readonly lines: AsyncIterable<string>;
  /** Ends the host's input, and waits for it to end. */
  close(): Promise<void>;
}

/** Lines one side writes for the other to read, in order. */
export class Lines implements AsyncIterable<string> {
  private readonly held: string[] = [];
  private readonly waiting: ((r: IteratorResult<string>) => void)[] = [];
  private over = false;

  push(line: string): void {
    if (this.over) return;
    const next = this.waiting.shift();
    if (next) next({ value: line, done: false });
    else this.held.push(line);
  }

  end(): void {
    this.over = true;
    for (const next of this.waiting.splice(0)) next({ value: undefined, done: true });
  }

  [Symbol.asyncIterator](): AsyncIterator<string> {
    return {
      next: () => {
        const line = this.held.shift();
        if (line !== undefined) return Promise.resolve({ value: line, done: false });
        if (this.over) return Promise.resolve({ value: undefined, done: true });
        return new Promise((resolve) => this.waiting.push(resolve));
      },
    };
  }
}

/** Splits bytes into lines as they arrive; the last piece waits for its newline. */
export function splitter(onLine: (line: string) => void): (chunk: string) => void {
  let rest = '';
  return (chunk) => {
    rest += chunk;
    for (let at = rest.indexOf('\n'); at >= 0; at = rest.indexOf('\n')) {
      const line = rest.slice(0, at).trim();
      rest = rest.slice(at + 1);
      if (line) onLine(line);
    }
  };
}

/** A host that is a command: its stdin and stdout are the wire, and what it writes to stderr goes to this process's. */
export function commandWire(argv: readonly string[], env: NodeJS.ProcessEnv = process.env): Wire {
  const [command, ...args] = argv;
  if (!command) throw new Error('a host needs a command to run');
  const child = spawn(command, args, { env, stdio: ['pipe', 'pipe', 'inherit'] });
  const lines = new Lines();
  const exited = new Promise<void>((resolve) => {
    child.once('exit', () => resolve());
    child.once('error', (err) => {
      process.stderr.write(`host: ${command} did not start: ${err.message}\n`);
      resolve();
    });
  });
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', splitter((line) => lines.push(line)));
  child.stdout.once('end', () => lines.end());
  // A host that is gone takes no more lines: the case that waits on its answer says so.
  child.stdin.on('error', () => undefined);
  return {
    send: (line) => void child.stdin.write(`${line}\n`),
    lines,
    close: async () => {
      child.stdin.end();
      const timer = setTimeout(() => child.kill('SIGKILL'), 10_000);
      await exited;
      clearTimeout(timer);
    },
  };
}
