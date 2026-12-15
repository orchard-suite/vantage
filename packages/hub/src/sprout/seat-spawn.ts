/**
 * Starts a seat's Claude Code in Graft in place of this machine (ORC-0071):
 * the Agent SDK's `spawnClaudeCodeProcess`, over one WebSocket to Graft's
 * events port. The first message is the launch: the version the SDK
 * speaks, the seat's folder and the SDK's resume folder with every file
 * the SDK wrote in them, the arguments, and the environment with no
 * credential. Then the process's stdin and stdout cross as binary
 * messages, `{"end":true}` ends its input, and Graft's last message is
 * its exit code, or why it ran nothing. Closing the socket stops it.
 */
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { PassThrough, Writable } from 'node:stream';
import type { SpawnedProcess, SpawnOptions } from '@anthropic-ai/claude-agent-sdk';
import type { Logger } from '../log.ts';

/** The Claude Code version the SDK speaks, which Graft runs. */
export const SEAT_VERSION: string = (JSON.parse(readFileSync(join(dirname(Bun.fileURLToPath(import.meta.resolve('@anthropic-ai/claude-agent-sdk'))), 'package.json'), 'utf8')) as { claudeCodeVersion: string }).claudeCodeVersion;

/** Names Graft refuses in a launch, and what reaches nothing there: a credential, the process's own loading, and the hub's telemetry. */
const KEPT_OUT = /(^ANTHROPIC_|^AWS_|^GOOGLE_|^AZURE_|TOKEN|SECRET|PASSWORD|_KEY$|^NODE_|^LD_|^DYLD_|^PATH$|^HOME$|^SHELL$|^BASH_ENV$|^ENV$|^OTEL_|^CLAUDE_CODE_ENABLE_TELEMETRY$)/i;
/** The folder the SDK resumes a transcript into. */
const RESUME_ROOT = /^(\/tmp\/claude-resume-[0-9a-f-]{36})\/\.claude$/;

export interface SeatLaunch {
  readonly version: string;
  readonly home: string;
  readonly roots: readonly string[];
  readonly cwd: string;
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string>>;
  readonly files: readonly { readonly path: string; readonly data: string }[];
}

/** The launch Graft runs, from what the SDK would have started here. Files go as base64, by their absolute paths. */
export async function seatLaunch(home: string, o: Pick<SpawnOptions, 'args' | 'cwd' | 'env'>): Promise<SeatLaunch> {
  const roots: string[] = [];
  const env: Record<string, string> = {};
  for (const [name, value] of Object.entries(o.env)) {
    if (value === undefined || KEPT_OUT.test(name)) continue;
    const root = RESUME_ROOT.exec(value)?.[1];
    if (root) roots.push(root);
    if (value.startsWith('/') && !root && value !== home && !value.startsWith(`${home}/`)) continue;
    env[name] = value;
  }
  // The command is Claude Code's binary, or a runtime and its script: Graft runs its own, so only the flags go.
  const first = o.args.findIndex((a) => a.startsWith('-'));
  const files = (await Promise.all([home, ...roots].map(filesUnder))).flat();
  return { version: SEAT_VERSION, home, roots, cwd: o.cwd ?? home, args: first < 0 ? [] : o.args.slice(first), env, files };
}

async function filesUnder(dir: string): Promise<{ path: string; data: string }[]> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true }).catch(() => []);
  return Promise.all(entries.filter((e) => e.isFile()).map(async (e) => ({ path: join(e.parentPath, e.name), data: (await readFile(join(e.parentPath, e.name))).toString('base64') })));
}

/** Graft's last message: the process's exit, or why Graft ran nothing. */
interface SeatResult {
  readonly exit?: number;
  readonly error?: string;
  readonly refused?: boolean;
}

export interface SeatPipe {
  /** Graft's events port, `wss://` or `ws://`, and the path the seat opens. */
  readonly url: string;
  readonly token: string;
  readonly home: string;
  readonly log: Logger;
  /** Called once, when the process is over, however it ended. */
  readonly ended: () => void;
}

/**
 * Bun's WebSocket, whose options carry headers: the hub signs in to Graft
 * with its token, as on every call to it. The DOM's types name only
 * protocols, so it is built through Reflect with Bun's own options type.
 */
function socket(url: string, options: Bun.WebSocketOptions): WebSocket {
  const ws: WebSocket = Reflect.construct(WebSocket, [url, options]);
  return ws;
}

/** Claude Code as the SDK holds it, while it runs in Graft. */
class SeatProcess extends EventEmitter implements SpawnedProcess {
  readonly stdout = new PassThrough();
  readonly stdin: Writable;
  killed = false;
  exitCode: number | null = null;
  private ws: WebSocket | undefined;
  private over = false;
  private readonly queue: (Uint8Array<ArrayBuffer> | string)[] = [];

  constructor(
    private readonly pipe: SeatPipe,
    o: SpawnOptions,
  ) {
    super();
    this.stdin = new Writable({
      write: (chunk: Buffer, _enc, done) => {
        this.send(new Uint8Array(chunk));
        done();
      },
      final: (done) => {
        this.send('{"end":true}');
        done();
      },
    });
    o.signal?.addEventListener('abort', () => this.kill());
    void this.open(o).catch((err: unknown) => this.finish(1, err instanceof Error ? err : new Error(String(err))));
  }

  kill(): boolean {
    if (this.over) return false;
    this.killed = true;
    if (this.ws) this.ws.close(1000, 'stopped');
    return true;
  }

  private send(m: Uint8Array<ArrayBuffer> | string): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(m);
    else this.queue.push(m);
  }

  private async open(o: SpawnOptions): Promise<void> {
    const launch = await seatLaunch(this.pipe.home, o);
    if (this.killed) return this.finish(143);
    const ws = socket(this.pipe.url, { headers: { authorization: `Bearer ${this.pipe.token}` } });
    this.ws = ws;
    ws.binaryType = 'arraybuffer';
    ws.onopen = () => {
      ws.send(JSON.stringify(launch));
      for (const m of this.queue.splice(0)) ws.send(m);
    };
    ws.onmessage = (m: MessageEvent) => {
      if (m.data instanceof ArrayBuffer) {
        this.stdout.write(Buffer.from(m.data));
        return;
      }
      const res = JSON.parse(String(m.data)) as SeatResult;
      if (res.error) this.pipe.log.warn('sprout.seat.refused', { why: res.error, refused: res.refused === true });
      this.finish(res.exit ?? 1, res.error ? new Error(`Graft ran no turn: ${res.error}`) : undefined);
    };
    ws.onclose = (e: CloseEvent) => this.finish(this.killed ? 143 : 1, this.killed ? undefined : new Error(`Graft's pipe closed (${e.code})`));
  }

  private finish(code: number, error?: Error): void {
    if (this.over) return;
    this.over = true;
    this.exitCode = code;
    if (error) this.emit('error', error);
    this.stdout.end();
    this.emit('exit', code, null);
    this.pipe.ended();
  }
}

/** The SDK's spawner for one seat: Claude Code runs in Graft, and this side holds only the pipe. */
export function seatSpawner(pipe: SeatPipe): (o: SpawnOptions) => SpawnedProcess {
  return (o) => new SeatProcess(pipe, o);
}
