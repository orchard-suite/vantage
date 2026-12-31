/**
 * Makes a guide's films and pictures from the walks beside it. Each walk is
 * acted out (act.ts) and its frames become `films/<name>.mp4`, and its
 * still `films/<name>.png`. Each picture a `.pictures.yaml` lists is taken
 * (shoot.ts) as `pictures/<name>.webp`. Each practice a `.practices.yaml`
 * lists is done once, and becomes `pictures/practices/<name>.json` with the
 * screen before each press beside it. Each has a line of
 * `films/looks.json`: how it looks, in 64 bits two pictures of one screen
 * nearly share, and how long the film plays or how big the picture is. One
 * that shows what it did before keeps its old file (same.ts), so a guide in
 * a repository changes only where the app did. One that stops keeps what it had, if anything, and its line says where it
 * stopped, so the guide marks its page and never shows a broken one.
 */
import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { HAND, PEN } from '@vantage/render';
import { findChrome } from '@vantage/renderer';
import type { ActAnswer, ActAsk } from './act.ts';
import { sameFilm, samePicture } from './same.ts';
import type { Clock } from './clock.ts';
import type { MarkPlace, ShootAnswer, ShootAsk } from './shoot.ts';
import { PICTURES_SUFFIX, PRACTICES_SUFFIX, readPictures, readPractices, readWalk, WALK_SUFFIX, type Picture, type Practice } from './walk.ts';

export interface FilmOptions {
  /** The folder that holds the guide: its `walks`, and where its `films` and `pictures` go. */
  readonly guide: string;
  /** Where the app runs. */
  readonly base: string;
  readonly only?: readonly string[];
  readonly headers?: Readonly<Record<string, string>>;
  readonly state?: string;
  /** The app's own clock, where it has one: each picture's browser starts at the moment it shows. */
  readonly clock?: Clock;
  /** Words the app shows only when something in it failed: a picture or a practice that shows them is not taken. */
  readonly faults?: readonly string[];
}
export interface Filmed {
  readonly name: string;
  readonly seconds?: number;
  readonly bytes?: number;
  /** A picture's size on the page it was taken of, in CSS pixels. */
  readonly width?: number;
  readonly height?: number;
  /** It shows what it did before, so its old file stays. */
  readonly same?: true;
  /** Where its walk stopped. */
  readonly broke?: string;
}
/** A line of looks.json, as the guide reads it. */
interface Look {
  readonly look: string;
  readonly seconds?: number;
  readonly width?: number;
  readonly height?: number;
  /** Where each number of a picture is, and what it counts. */
  readonly marks?: readonly MarkPlace[];
  readonly broke?: string;
}
/** Where a guide keeps its practices. */
export const PRACTICES = 'pictures/practices';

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

/** Runs a script of this folder on Node. What it is asked goes in a file: on Linux one argument holds 128 KB, and a guide's pictures pass that. */
function node(script: string, ask: { readonly out: string }): ReturnType<typeof run> {
  const file = join(ask.out, 'ask.json');
  writeFileSync(file, JSON.stringify(ask));
  return run('node', [join(import.meta.dirname, script), file]);
}

export async function ffmpeg(args: readonly string[]): Promise<Buffer> {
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

/** Every picture the lists of a `walks` folder ask for. */
export const picturesIn = (walks: string): Picture[] => readdirSync(walks).filter((f) => f.endsWith(PICTURES_SUFFIX)).sort().flatMap((f) => readPictures(readFileSync(join(walks, f), 'utf8'), f));

/** Every practice the lists of a `walks` folder ask for. */
export const practicesIn = (walks: string): Practice[] => readdirSync(walks).filter((f) => f.endsWith(PRACTICES_SUFFIX)).sort().flatMap((f) => readPractices(readFileSync(join(walks, f), 'utf8'), f));

export async function film(o: FilmOptions): Promise<Filmed[]> {
  const chrome = findChrome();
  if (!chrome) throw new Error('no Chrome on this machine: name one in CHROME_PATH');
  const walks = join(o.guide, 'walks');
  const out = join(o.guide, 'films');
  const wanted = (n: string): boolean => !o.only?.length || o.only.includes(n);
  const names = readdirSync(walks).filter((f) => f.endsWith(WALK_SUFFIX)).map((f) => f.slice(0, -WALK_SUFFIX.length)).filter(wanted).sort();
  const listed = picturesIn(walks);
  const twice = listed.find((p, i) => listed.findIndex((x) => x.name === p.name) !== i);
  if (twice) throw new Error(`${walks} lists the picture ${twice.name} twice`);
  const pictures = listed.filter((p) => wanted(p.name));
  const tasks = practicesIn(walks);
  const again = tasks.find((p, i) => tasks.findIndex((x) => x.name === p.name) !== i);
  if (again) throw new Error(`${walks} lists the practice ${again.name} twice`);
  const practices = tasks.filter((p) => wanted(p.name));
  for (const n of o.only ?? []) if (!names.includes(n) && ![...pictures, ...practices].some((p) => p.name === n)) throw new Error(`${walks} has no walk, no picture, and no practice ${n}`);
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
      const ask: ActAsk = { chrome, base: o.base, walk, out: work, hand: HAND, ...reach };
      const r = await node('act.ts', ask);
      const line = r.out.toString().trim().split('\n').pop();
      const answer: ActAnswer = line ? (JSON.parse(line) as ActAnswer) : { ok: false, why: r.err.split('\n').find((l) => /Error/.test(l)) ?? 'the walk said nothing' };
      if (!answer.ok) {
        const stopped = join(work, 'stopped.png');
        if (existsSync(stopped)) copyFileSync(stopped, join(out, `${name}.stopped.png`));
        looks[key] = { ...(looks[key] ?? { look: '' }), broke: answer.why };
        return { name, broke: answer.why };
      }
      const mp4 = join(out, `${name}.mp4`);
      const fresh = join(work, 'fresh.mp4');
      await ffmpeg(['-f', 'concat', '-safe', '0', '-i', join(work, 'frames.txt'), '-vf', `fps=25,scale=${Math.round(walk.size.width * 1.34 / 2) * 2}:-2:flags=lanczos,format=yuv420p`, '-c:v', 'libx264', '-preset', 'slow', '-crf', '24', '-movflags', '+faststart', '-an', fresh]);
      const was = looks[key];
      if (was?.look && (await sameFilm(ffmpeg, mp4, fresh))) {
        rmSync(join(out, `${name}.stopped.png`), { force: true });
        const { broke: _, ...kept } = was;
        looks[key] = kept;
        return { name, bytes: statSync(mp4).size, same: true, ...(was.seconds !== undefined ? { seconds: was.seconds } : {}) };
      }
      copyFileSync(fresh, mp4);
      copyFileSync(join(work, 'still.png'), join(out, `${name}.png`));
      rmSync(join(out, `${name}.stopped.png`), { force: true });
      looks[key] = { look: await lookOf(join(out, `${name}.png`)), seconds: Math.round(answer.seconds * 10) / 10 };
      return { name, seconds: looks[key].seconds!, bytes: statSync(mp4).size };
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  };

  const reach = { ...(o.headers ? { headers: o.headers } : {}), ...(o.state ? { state: o.state } : {}), ...(o.clock ? { clock: o.clock } : {}) };
  /** Takes away what a practice kept before: it may have asked for more presses then. */
  const drop = (dir: string, name: string): void => {
    const own = new RegExp(`^${name}(-\\d+\\.webp|\\.json|\\.stopped\\.png)$`);
    for (const f of existsSync(dir) ? readdirSync(dir) : []) if (own.test(f)) rmSync(join(dir, f), { force: true });
  };
  const shoot = async (): Promise<void> => {
    const to = join(o.guide, 'pictures');
    const kept = join(o.guide, PRACTICES);
    const work = mkdtempSync(join(tmpdir(), 'vantage-pictures-'));
    mkdirSync(kept, { recursive: true });
    try {
      const ask: ShootAsk = { chrome, base: o.base, pictures, practices, out: work, pen: PEN, faults: o.faults ?? [], ...reach };
      const r = await node('shoot.ts', ask);
      const line = r.out.toString().trim().split('\n').pop();
      if (!line) throw new Error(`the pictures were not taken: ${r.err.split('\n').find((l) => /Error/.test(l)) ?? 'nothing was said'}`);
      const answer = JSON.parse(line) as ShootAnswer;
      const stop = (name: string, key: string, dir: string, why: string): void => {
        if (existsSync(join(work, `${name}.stopped.png`))) copyFileSync(join(work, `${name}.stopped.png`), join(dir, `${name}.stopped.png`));
        looks[key] = { ...(looks[key] ?? { look: '' }), broke: why };
        made.push({ name, broke: why });
      };
      for (const p of answer.practices) {
        const key = `${PRACTICES}/${p.name}.json`;
        if ('why' in p) {
          stop(p.name, key, kept, p.why);
          continue;
        }
        const { copy, name } = p;
        const imgs = [...copy.steps.map((s) => s.img), copy.end];
        const size = { width: copy.width, height: copy.height, bytes: imgs.reduce((n, f) => n + statSync(join(work, f)).size, 0) };
        const told = join(kept, `${name}.json`);
        const same = await Promise.all(imgs.map((f) => samePicture(ffmpeg, join(kept, f), join(work, f))));
        // A screen of it that shows what it did keeps its file, whatever the others do.
        for (const [i, f] of imgs.entries()) if (same[i]) copyFileSync(join(kept, f), join(work, f));
        if (looks[key]?.look && existsSync(told) && readFileSync(told, 'utf8') === JSON.stringify(copy) && same.every(Boolean)) {
          rmSync(join(kept, `${name}.stopped.png`), { force: true });
          looks[key] = { look: looks[key].look };
          made.push({ name, ...size, same: true });
          continue;
        }
        drop(kept, name);
        for (const f of imgs) copyFileSync(join(work, f), join(kept, f));
        writeFileSync(told, JSON.stringify(copy));
        // Its first screen stands for it: the ones after hold what the practice itself made.
        looks[key] = { look: await lookOf(join(kept, imgs[0]!)) };
        made.push({ name, ...size });
      }
      for (const shot of answer.shots) {
        const key = `pictures/${shot.name}.webp`;
        if ('why' in shot) {
          stop(shot.name, key, to, shot.why);
          continue;
        }
        const { name, width, height, marks } = shot;
        const fresh = join(work, `${name}.webp`);
        const same = looks[key]?.look && (await samePicture(ffmpeg, join(to, `${name}.webp`), fresh)) ? looks[key].look : undefined;
        if (!same) copyFileSync(fresh, join(to, `${name}.webp`));
        rmSync(join(to, `${name}.stopped.png`), { force: true });
        looks[key] = { look: same ?? (await lookOf(fresh)), width, height, ...(marks ? { marks } : {}) };
        made.push({ name, width, height, bytes: statSync(join(to, `${name}.webp`)).size, ...(same ? { same: true as const } : {}) });
      }
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  };

  // A film or a picture whose walk or line is gone goes too.
  if (!o.only?.length) {
    for (const key of Object.keys(looks)) {
      if (key.startsWith(`${PRACTICES}/`)) {
        const task = key.slice(PRACTICES.length + 1, -'.json'.length);
        if (tasks.some((p) => p.name === task)) continue;
        delete looks[key];
        drop(join(o.guide, PRACTICES), task);
        continue;
      }
      const [dir, file] = key.split('/') as [string, string];
      const name = file.slice(0, -extname(file).length);
      if (dir === 'films' ? names.includes(name) : listed.some((p) => p.name === name)) continue;
      delete looks[key];
      for (const f of dir === 'films' ? [file, `${name}.png`] : [file]) rmSync(join(o.guide, dir, f), { force: true });
    }
  }

  // The pictures come first: a film changes the app it is made in, for the next one too, so they go one after the other.
  if (pictures.length || practices.length) await shoot();
  for (const job of jobs) made.push(await one(job));
  writeFileSync(book, `${JSON.stringify(Object.fromEntries(Object.entries(looks).sort(([a], [b]) => (a < b ? -1 : 1))), null, 2)}\n`);
  return made.sort((a, b) => (a.name < b.name ? -1 : 1));
}
