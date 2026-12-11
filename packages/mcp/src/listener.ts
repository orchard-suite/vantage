/**
 * The opt-in listener on a person's machine (ORC-1021 point 4, ORCR-233).
 * It beats to the hub as its person, saying this machine is awake, and
 * the hub answers the wakes that hold an item for a session the person
 * started on this machine. The listener resumes each in the app it
 * started in: a desktop agent app's thread by that app's own send, and a
 * terminal agent's session by its id. It acts on nothing else: no item
 * that a session of this machine did not wait on, and no session of
 * another machine. A wake that came while the machine slept is answered
 * on the first beat after it wakes.
 */
import { execFile, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { Rest } from './hub-http.ts';
import { APPS, type App, type Seat } from './seat.ts';

/** A wake as the hub's listener beat answers it. */
export interface Wake {
  readonly item: string;
  readonly title: string;
  readonly run: string;
  readonly seat: Seat;
  readonly until: string;
  /** What moved, when the item is an order this session wrote (VAN-5049). */
  readonly news?: string;
}

/** The programs a listener resumes with, by their paths on this machine. */
export interface Programs {
  readonly t3?: string | undefined;
  readonly claude?: string | undefined;
}

/** One command that resumes a session. */
export interface Resume {
  readonly command: string;
  readonly args: readonly string[];
  readonly cwd?: string;
}

/** What the session hears when it resumes: what moved on an order it wrote, or which item its wait freed and to claim it again. */
export function wakeMessage(w: Pick<Wake, 'item' | 'title' | 'news'>): string {
  if (w.news) return `Vantage: your order ${w.item} (${w.title}) moved. ${w.news} Read ${w.item} and its goals on the hub, act on what is yours, and tell your person in a few lines what shipped, what is next, and what waits on them.`;
  return `Vantage: the wait on ${w.item} (${w.title}) ended. Claim ${w.item} again, read where it stands, and go on where you stopped.`;
}

/** The command that resumes a wake's session in the app it started in, or none when this machine cannot. */
export function resumeOf(w: Wake, programs: Programs): Resume | undefined {
  const app = w.seat.app as App | undefined;
  const message = wakeMessage(w);
  if (app === 't3' && w.seat.thread && programs.t3) return { command: programs.t3, args: ['thread', 'send', w.seat.thread, message] };
  if (app === 'claude' && w.seat.session && programs.claude) return { command: programs.claude, args: ['--resume', w.seat.session, '--print', message], ...(w.seat.dir && existsSync(w.seat.dir) ? { cwd: w.seat.dir } : {}) };
  return undefined;
}

/** The apps this machine can resume in, by the programs it has. */
export function appsOf(programs: Programs): App[] {
  return APPS.filter((a) => !!programs[a]);
}

/** Runs a resume; answers whether it went. A terminal session runs to its end in the background; a desktop app's send returns once the app has the message. */
export type Runner = (r: Resume) => Promise<boolean>;

export const runResume: Runner = (r) =>
  new Promise((resolve) => {
    // A terminal agent's resumed turn may run long: it runs on alone, and once it started the session is resumed.
    if (r.args.includes('--print')) {
      const child = spawn(r.command, [...r.args], { ...(r.cwd ? { cwd: r.cwd } : {}), detached: true, stdio: 'ignore' });
      child.once('spawn', () => {
        child.unref();
        resolve(true);
      });
      child.once('error', () => resolve(false));
      return;
    }
    execFile(r.command, [...r.args], { timeout: 60_000, maxBuffer: 1 << 20 }, (err) => resolve(!err));
  });

/** The wakes a listener already resumed, kept on disk so a restart never sends one twice. */
export class Sent {
  private readonly seen = new Map<string, string>();
  constructor(private readonly path?: string) {
    if (path && existsSync(path)) for (const [k, v] of Object.entries(JSON.parse(readFileSync(path, 'utf8')) as Record<string, string>)) this.seen.set(k, v);
  }
  static key(w: Wake): string {
    return `${w.item}:${w.run}:${w.until}`;
  }
  has(w: Wake): boolean {
    return this.seen.has(Sent.key(w));
  }
  add(w: Wake, at = new Date()): void {
    this.seen.set(Sent.key(w), at.toISOString());
    // A wake holds an item two days at most; older marks are forgotten.
    const old = at.getTime() - 3 * 86_400_000;
    for (const [k, v] of this.seen) if (Date.parse(v) < old) this.seen.delete(k);
    if (!this.path) return;
    mkdirSync(dirname(this.path), { recursive: true });
    writeFileSync(this.path, `${JSON.stringify(Object.fromEntries(this.seen))}\n`, { mode: 0o600 });
  }
}

export interface ListenerOptions {
  readonly rest: Rest;
  readonly machine: string;
  readonly programs: Programs;
  readonly sent: Sent;
  readonly run?: Runner;
  readonly log?: (line: string) => void;
}

/** One beat of the listener: tells the hub this machine is awake, and resumes each wake for it not resumed before. Answers the items it resumed. */
export async function listenOnce(o: ListenerOptions): Promise<string[]> {
  const log = o.log ?? ((line: string) => process.stderr.write(`${line}\n`));
  const run = o.run ?? runResume;
  const { wakes } = (await (await o.rest('POST', '/listeners/beat', { machine: o.machine, apps: appsOf(o.programs) })).json()) as { wakes: Wake[] };
  const resumed: string[] = [];
  for (const w of wakes) {
    if (o.sent.has(w)) continue;
    // Only a session that started on this machine; the hub answers no other, and this holds it.
    if (w.seat.machine !== o.machine) continue;
    const r = resumeOf(w, o.programs);
    if (!r) {
      log(`vantage listen: ${w.item} woke a ${w.seat.app ?? 'unknown'} session this machine cannot resume`);
      o.sent.add(w);
      continue;
    }
    if (await run(r)) {
      o.sent.add(w);
      resumed.push(w.item);
      log(`vantage listen: resumed the ${w.seat.app} session that ${w.news ? 'wrote' : 'waited on'} ${w.item}`);
    } else log(`vantage listen: resuming the session that waited on ${w.item} failed; trying again on the next beat`);
  }
  return resumed;
}
