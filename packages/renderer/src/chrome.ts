/**
 * An HTML slide drawn to a picture by headless Chromium (VAN-3033). The
 * slide and the files it names are written to a fresh folder and opened
 * from disk, with every host name unresolvable and a policy at its head
 * that lets it load only its own files and run no script, so a slide draws
 * only what it carries: its markup, its styles, its fonts, its pictures.
 * One Chromium a draw, killed when it overruns.
 */
import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, normalize } from 'node:path';

export interface HtmlSlide {
  /** The slide's markup. */
  readonly html: string;
  /** Where the slide sits among its files, so the paths it names resolve as they do beside the document. */
  readonly path: string;
  /** The files the markup names, by their path from the document's folder. */
  readonly files: Readonly<Record<string, Uint8Array>>;
  /** The slide's size in CSS pixels; drawn at `scale` device pixels each. */
  readonly width: number;
  readonly height: number;
  readonly scale: number;
}

/** How long one draw may take before its Chromium is killed. */
export const DRAW_TIMEOUT_MS = 20_000;

/** Where Chromium is: CHROME_PATH, else the usual places on Linux and macOS. */
export function findChrome(env: Record<string, string | undefined> = process.env): string | undefined {
  const places = [env['CHROME_PATH'], '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium'];
  return places.find((p): p is string => p !== undefined && p !== '' && existsSync(p));
}

/** A path a slide may name: inside its folder, never above it. */
function safePath(path: string): string | undefined {
  const n = normalize(path).replace(/^(\.\/)+/, '');
  return n.startsWith('..') || n.startsWith('/') || n.includes('\0') ? undefined : n;
}

/** What a slide may load: its own files and inline styles and data, never a script or the network. */
export const SLIDE_POLICY = "default-src 'none'; style-src 'self' 'unsafe-inline' file: data:; img-src 'self' file: data:; font-src 'self' file: data:; media-src 'none'; script-src 'none'; connect-src 'none'; frame-src 'none'; object-src 'none'";

/** The slide with its policy first, where the parser puts it in the head before anything it could load. */
export function withPolicy(html: string): string {
  const meta = `<meta http-equiv="Content-Security-Policy" content="${SLIDE_POLICY}">`;
  const m = /^\s*<!doctype[^>]*>/i.exec(html);
  return m ? `${m[0]}${meta}${html.slice(m[0].length)}` : `${meta}${html}`;
}

/** The slide and its files in a fresh folder, and the Chromium arguments that draw it to `out` there. */
function prepare(slide: HtmlSlide): { dir: string; out: string; args: string[]; env: NodeJS.ProcessEnv } {
  const dir = mkdtempSync(join(tmpdir(), 'vantage-slide-'));
  const page = join(dir, 'page');
  mkdirSync(page);
  for (const [path, bytes] of Object.entries(slide.files)) {
    const safe = safePath(path);
    if (!safe) continue;
    mkdirSync(dirname(join(page, safe)), { recursive: true });
    writeFileSync(join(page, safe), bytes);
  }
  const at = safePath(slide.path) ?? 'slide.html';
  mkdirSync(dirname(join(page, at)), { recursive: true });
  writeFileSync(join(page, at), withPolicy(slide.html));
  const out = join(dir, 'slide.png');
  const args = [
    '--headless=new',
    '--no-sandbox',
    '--disable-gpu',
    '--disable-dev-shm-usage',
    '--disable-extensions',
    '--no-first-run',
    '--no-default-browser-check',
    '--hide-scrollbars',
    '--mute-audio',
    // Its log on stderr, so a draw that fails says what Chromium was doing.
    '--enable-logging=stderr',
    '--v=1',
    // No keychain or password store: a draw keeps no secrets, and on a Mac its own HOME has no keychain to find.
    '--use-mock-keychain',
    '--password-store=basic',
    // Nothing outside the folder: no host resolves; the page's policy stops scripts and any other load.
    '--host-resolver-rules=MAP * ~NOTFOUND',
    '--disable-background-networking',
    // In a locked-down pod: no zygote to fork from, and no crash reporter, which needs a socket pair the runtime may refuse.
    '--no-zygote',
    '--disable-crash-reporter',
    '--disable-breakpad',
    `--user-data-dir=${join(dir, 'profile')}`,
    // Its crash folder named outright: without one Chromium's crash handler starts with no database and takes the browser down.
    `--crash-dumps-dir=${join(dir, 'crash')}`,
    `--window-size=${slide.width},${slide.height}`,
    `--force-device-scale-factor=${slide.scale}`,
    `--screenshot=${out}`,
    `file://${join(page, at)}`,
  ];
  // Everything Chromium writes goes in the draw's own folder: a pod's home may be read-only or not a folder at all.
  const env = { ...process.env, HOME: dir, XDG_CONFIG_HOME: join(dir, 'config'), XDG_CACHE_HOME: join(dir, 'cache') };
  return { dir, out, args, env };
}

/** The picture Chromium left, or why there is none: how it ended, and the last of what it said. */
function result(out: string, timedOut: boolean, code: number | null, signal: string | null, err: string): Uint8Array<ArrayBuffer> {
  if (existsSync(out)) return new Uint8Array(readFileSync(out));
  const lines = err.trim().split('\n');
  const said = (lines.length > 2 * ERR_LINES ? [...lines.slice(0, ERR_LINES), '...', ...lines.slice(-ERR_LINES)] : lines).join(' | ');
  if (timedOut) throw new Error(`the slide took longer than ${DRAW_TIMEOUT_MS / 1000}s to draw${said ? `; chromium last said: ${said}` : '; chromium said nothing'}`);
  throw new Error(`chromium ${signal ? `was killed by ${signal}` : `exited ${code}`}: ${said}`);
}

/** How long after Chromium exits its last lines may still arrive. */
const STDERR_GRACE_MS = 1000;

/** How many of Chromium's first lines, and of its last, a failure carries. */
const ERR_LINES = 12;

/** Draws one slide to a PNG. */
export async function drawHtml(slide: HtmlSlide, chrome: string): Promise<Uint8Array<ArrayBuffer>> {
  const { dir, out, args, env } = prepare(slide);
  try {
    const { code, signal, timedOut, err } = await new Promise<{ code: number | null; signal: string | null; timedOut: boolean; err: string }>((resolve, reject) => {
      const child = spawn(chrome, args, { stdio: ['ignore', 'ignore', 'pipe'], env });
      // Each line Chromium says carries the time since it started, so a slow draw shows where it waited.
      const start = Date.now();
      const lines: string[] = [];
      let timedOut = false;
      const full = process.env['DIAG_CHROME_LOG_DIR'] ? join(process.env['DIAG_CHROME_LOG_DIR'], `draw-${start}-${child.pid}.log`) : undefined;
      if (full) { mkdirSync(dirname(full), { recursive: true }); writeFileSync(full, `${new Date(start).toISOString()} ${chrome} ${args.join(' ')}\n`); }
      child.stderr.on('data', (d: Buffer) => {
        if (full) for (const line of d.toString().split('\n')) if (line.trim()) appendFileSync(full, `+${Date.now() - start}ms ${line}\n`);
        for (const line of d.toString().split('\n')) if (line.trim()) lines.push(`+${Date.now() - start}ms ${line.slice(0, 300)}`);
        if (lines.length > 4 * ERR_LINES) lines.splice(ERR_LINES, lines.length - 3 * ERR_LINES, '...');
      });
      const timer = setTimeout(() => ((timedOut = true), child.kill('SIGKILL')), DRAW_TIMEOUT_MS);
      child.on('error', (e) => (clearTimeout(timer), reject(e)));
      // Its last lines can still be in the pipe when it exits; 'close' comes once they are read. A helper it
      // left running may hold the pipe open, so reading stops a moment after the exit.
      child.on('exit', () => {
        clearTimeout(timer);
        setTimeout(() => child.stderr.destroy(), STDERR_GRACE_MS).unref();
      });
      child.on('close', (c, s) => (full && appendFileSync(full, `+${Date.now() - start}ms ${timedOut ? 'killed' : 'exited'} ${c} ${s}\n`), resolve({ code: c, signal: s, timedOut, err: [...lines, `+${Date.now() - start}ms ${timedOut ? 'killed' : 'exited'}`].join('\n') })));
    });
    return result(out, timedOut, code, signal, err);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Draws one slide to a PNG and waits for it: for a command line that draws as it goes. */
export function drawHtmlSync(slide: HtmlSlide, chrome: string): Uint8Array<ArrayBuffer> {
  const { dir, out, args, env } = prepare(slide);
  try {
    const r = spawnSync(chrome, args, { stdio: ['ignore', 'ignore', 'pipe'], env, timeout: DRAW_TIMEOUT_MS, killSignal: 'SIGKILL' });
    return result(out, r.signal === 'SIGKILL', r.status, r.signal, r.stderr?.toString() ?? '');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
