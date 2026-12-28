/**
 * Makes a guide's films from the walks beside it. Each walk is acted out
 * (act.ts) and its frames become `films/<name>.mp4`, its still
 * `films/<name>.png`, and a line of `films/looks.json`: how the still
 * looks, in 64 bits two pictures of one screen nearly share, and how long
 * the film plays. A walk that stops keeps the film it had, if any, and its
 * line says where it stopped, so the guide marks its page and never shows
 * a broken film.
 */
import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HAND } from '@vantage/render';
import { findChrome } from '@vantage/renderer';
import type { ActAnswer, ActAsk } from './act.ts';
import { readWalk, WALK_SUFFIX } from './walk.ts';

export interface FilmOptions {
  /** The folder that holds the guide: its `walks`, and where its `films` go. */
  readonly guide: string;
  /** Where the app runs. */
  readonly base: string;
  readonly only?: readonly string[];
  readonly headers?: Readonly<Record<string, string>>;
  readonly state?: string;
  readonly atOnce?: number;
}
export interface Filmed {
  readonly name: string;
  readonly seconds?: number;
  readonly bytes?: number;
  /** Where its walk stopped. */
  readonly broke?: string;
}
/** A line of looks.json, as the guide reads it. */
interface Look {
  readonly look: string;
  readonly seconds?: number;
  readonly broke?: string;
}

const AT_ONCE = 3;

function run(cmd: string, args: readonly string[]): Promise<{ readonly code: number; readonly out: Buffer; readonly err: string }> {
  return new Promise((done, fail) => {
    const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const out: Buffer[] = [];
    let err = '';
    p.stdout.on('data', (b: Buffer) => out.push(b));
    p.stderr.on('data', (b: Buffer) => (err += b.toString()));
    p.on('error', (e: NodeJS.ErrnoException) => fail(e.code === 'ENOENT' ? new Error(`${cmd} is not on this machine, and a film is made with it`) : e));
    p.on('close', (code) => done({ code: code ?? 1, out: Buffer.concat(out), err }));
  });
}

async function ffmpeg(args: readonly string[]): Promise<Buffer> {
  const r = await run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args]);
  if (r.code !== 0) throw new Error(`ffmpeg: ${r.err.trim().split('\n').pop()}`);
  return r.out;
}

/** How a picture looks: each bit says whether a spot of it is lighter than the one beside it. */
async function lookOf(picture: string): Promise<string> {
  const g = await ffmpeg(['-i', picture, '-vf', 'scale=9:8:flags=area,format=gray', '-f', 'rawvideo', '-']);
  let bits = 0n;
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) bits = (bits << 1n) | (g[y * 9 + x]! > g[y * 9 + x + 1]! ? 1n : 0n);
  return bits.toString(16).padStart(16, '0');
}

export async function film(o: FilmOptions): Promise<Filmed[]> {
  const chrome = findChrome();
  if (!chrome) throw new Error('no Chrome on this machine: name one in CHROME_PATH');
  const walks = join(o.guide, 'walks');
  const out = join(o.guide, 'films');
  const names = readdirSync(walks).filter((f) => f.endsWith(WALK_SUFFIX)).map((f) => f.slice(0, -WALK_SUFFIX.length)).filter((n) => !o.only?.length || o.only.includes(n)).sort();
  for (const n of o.only ?? []) if (!names.includes(n)) throw new Error(`${walks} has no walk ${n}`);
  mkdirSync(out, { recursive: true });
  const book = join(out, 'looks.json');
  const looks: Record<string, Look> = existsSync(book) ? (JSON.parse(readFileSync(book, 'utf8')) as Record<string, Look>) : {};
  // Every walk is read before any is acted, so a mistake in one is said at once.
  const jobs = names.map((name) => ({ name, walk: readWalk(readFileSync(join(walks, `${name}${WALK_SUFFIX}`), 'utf8'), `${name}${WALK_SUFFIX}`) }));
  const made: Filmed[] = [];

  const one = async ({ name, walk }: (typeof jobs)[number]): Promise<Filmed> => {
    const key = `films/${name}.mp4`;
    const work = mkdtempSync(join(tmpdir(), 'vantage-film-'));
    try {
      const ask: ActAsk = { chrome, base: o.base, walk, out: work, hand: HAND, ...(o.headers ? { headers: o.headers } : {}), ...(o.state ? { state: o.state } : {}) };
      const r = await run('node', [join(import.meta.dirname, 'act.ts'), JSON.stringify(ask)]);
      const line = r.out.toString().trim().split('\n').pop();
      const answer: ActAnswer = line ? (JSON.parse(line) as ActAnswer) : { ok: false, why: r.err.split('\n').find((l) => /Error/.test(l)) ?? 'the walk said nothing' };
      if (!answer.ok) {
        const stopped = join(work, 'stopped.png');
        if (existsSync(stopped)) copyFileSync(stopped, join(out, `${name}.stopped.png`));
        looks[key] = { ...(looks[key] ?? { look: '' }), broke: answer.why };
        return { name, broke: answer.why };
      }
      const mp4 = join(out, `${name}.mp4`);
      await ffmpeg(['-f', 'concat', '-safe', '0', '-i', join(work, 'frames.txt'), '-vf', `fps=25,scale=${Math.round(walk.size.width * 1.34 / 2) * 2}:-2:flags=lanczos,format=yuv420p`, '-c:v', 'libx264', '-preset', 'slow', '-crf', '24', '-movflags', '+faststart', '-an', mp4]);
      copyFileSync(join(work, 'still.png'), join(out, `${name}.png`));
      rmSync(join(out, `${name}.stopped.png`), { force: true });
      looks[key] = { look: await lookOf(join(out, `${name}.png`)), seconds: Math.round(answer.seconds * 10) / 10 };
      return { name, seconds: looks[key].seconds!, bytes: statSync(mp4).size };
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  };

  const queue = [...jobs];
  await Promise.all(Array.from({ length: Math.min(o.atOnce ?? AT_ONCE, queue.length) }, async () => {
    for (let j = queue.shift(); j; j = queue.shift()) made.push(await one(j));
  }));
  writeFileSync(book, `${JSON.stringify(Object.fromEntries(Object.entries(looks).sort(([a], [b]) => (a < b ? -1 : 1))), null, 2)}\n`);
  return made.sort((a, b) => (a.name < b.name ? -1 : 1));
}
