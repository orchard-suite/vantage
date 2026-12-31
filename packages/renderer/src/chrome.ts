/**
 * An HTML slide drawn to a picture by headless Chromium (VAN-3033). The
 * slide and the files it names are written to a fresh folder and opened
 * from disk, with every host name unresolvable and a policy at its head
 * that lets it load only its own files and run no script, so a slide draws
 * only what it carries: its markup, its styles, its fonts, its pictures.
 * The renderer draws in one browser it keeps open (`browser.ts`); a command
 * line starts one Chromium a draw.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
  /** Print it as a PDF, on the paper its own styles name, in place of a picture. */
  readonly print?: boolean;
}

/** How long one draw may take before its Chromium is killed, from when its page is ready. */
export const DRAW_TIMEOUT_MS = 20_000;

/** How long a draw waits for its page when that means starting Chromium, which on a busy node takes many seconds before any slide. */
export const START_TIMEOUT_MS = 60_000;

/**
 * Chrome for Testing as Playwright keeps it on a Mac, newest first. It
 * carries no updater. Google Chrome does, and runs its installer soon after
 * it opens on a new profile: installers at the same time delete the updater
 * under one another, and macOS says it could not verify GoogleUpdater.app.
 */
function testingChromes(home: string | undefined): string[] {
  if (!home) return [];
  const cache = join(home, 'Library/Caches/ms-playwright');
  if (!existsSync(cache)) return [];
  return readdirSync(cache)
    .flatMap((name) => /^chromium-(\d+)$/.exec(name)?.[1] ?? [])
    .sort((a, b) => Number(b) - Number(a))
    .map((build) => join(cache, `chromium-${build}`, `chrome-mac-${process.arch}`, 'Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'));
}

/** Where Chromium is: CHROME_PATH, else the usual places on Linux and macOS, with the person's own Google Chrome last. */
export function findChrome(env: Record<string, string | undefined> = process.env): string | undefined {
  const places = [env['CHROME_PATH'], '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome', ...testingChromes(env['HOME']), '/Applications/Chromium.app/Contents/MacOS/Chromium', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'];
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

/** How Chromium runs, for a draw of its own or as the renderer's one open browser. */
export const BROWSER_ARGS: readonly string[] = [
  '--headless=new',
  '--no-sandbox',
  '--disable-gpu',
  '--disable-dev-shm-usage',
  '--disable-extensions',
  '--no-first-run',
  '--no-default-browser-check',
  '--hide-scrollbars',
  '--mute-audio',
  // No search button: on a Mac it sits in the person's menu bar, one for each browser, even a headless one.
  '--disable-features=OmniboxEverywhere',
  // Its log on stderr, so a draw that fails says what Chromium was doing.
  '--enable-logging=stderr',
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
];

/** The slide and its files written to a fresh folder, and the address that opens it there. */
export function slideFolder(slide: HtmlSlide): { dir: string; url: string } {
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
  return { dir, url: `file://${join(page, at)}` };
}

/** The picture Chromium left, or why there is none: how it ended, and the last of what it said. */
function result(out: string, timedOut: boolean, code: number | null, signal: string | null, err: string): Uint8Array<ArrayBuffer> {
  if (existsSync(out)) return new Uint8Array(readFileSync(out));
  const lines = err.trim().split('\n');
  const said = (lines.length > 2 * ERR_LINES ? [...lines.slice(0, ERR_LINES), '...', ...lines.slice(-ERR_LINES)] : lines).join(' | ');
  if (timedOut) throw new Error(`the slide took longer than ${DRAW_TIMEOUT_MS / 1000}s to draw${said ? `; chromium last said: ${said}` : '; chromium said nothing'}`);
  throw new Error(`chromium ${signal ? `was killed by ${signal}` : `exited ${code}`}: ${said}`);
}

/** How many of Chromium's first lines, and of its last, a failure carries. */
export const ERR_LINES = 12;

/** Draws one slide to a PNG in a Chromium of its own and waits for it: for a command line that draws as it goes. */
export function drawHtmlSync(slide: HtmlSlide, chrome: string): Uint8Array<ArrayBuffer> {
  const { dir, url } = slideFolder(slide);
  const out = join(dir, 'slide.png');
  const args = [...BROWSER_ARGS, `--user-data-dir=${join(dir, 'profile')}`, `--crash-dumps-dir=${join(dir, 'crash')}`, `--window-size=${slide.width},${slide.height}`, `--force-device-scale-factor=${slide.scale}`, `--screenshot=${out}`, url];
  const env = { ...process.env, HOME: dir, XDG_CONFIG_HOME: join(dir, 'config'), XDG_CACHE_HOME: join(dir, 'cache') };
  try {
    const r = spawnSync(chrome, args, { stdio: ['ignore', 'ignore', 'pipe'], env, timeout: DRAW_TIMEOUT_MS, killSignal: 'SIGKILL' });
    return result(out, r.signal === 'SIGKILL', r.status, r.signal, r.stderr?.toString() ?? '');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
