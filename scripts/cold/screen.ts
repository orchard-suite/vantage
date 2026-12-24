/**
 * The screen the cold reader reads a page on (VAN-0014 point 10, VAN-5067):
 * a phone, since the reader is often on one. The world's hub is served
 * here, and a headless Chromium draws each page with the app's own
 * styles; only what that screen shows is read (screen-text.ts), with the
 * line where its first screen ends. The browser is driven from a Node
 * process of its own (phone.ts), opened on the first page read and shared
 * by every page of a world.
 */
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { spawn, type ChildProcessByStdio } from 'node:child_process';
import type { Readable, Writable } from 'node:stream';
import { findChrome } from '../../packages/renderer/src/chrome.ts';

export interface Screen {
  /** A page as the words the screen shows, read as the person whose headers are given. */
  read(path: string, headers: Readonly<Record<string, string>>): Promise<string>;
  close(): Promise<void>;
}

type Answer = { readonly id?: number; readonly ready?: boolean; readonly text?: string; readonly error?: string };

interface Phone {
  ask(url: string, headers: Readonly<Record<string, string>>): Promise<string>;
  close(): Promise<void>;
}

/** How long the phone has to close its browser once asked, before it is stopped. */
const CLOSE_MS = 10_000;

/** Starts the phone's process and answers once its browser is open. */
function startPhone(): Promise<Phone> {
  const chrome = findChrome();
  if (!chrome) throw new Error('the cold reader reads pages in Chromium: set CHROME_PATH');
  const child: ChildProcessByStdio<Writable, Readable, Readable> = spawn('node', [join(import.meta.dir, 'phone.ts'), chrome], { stdio: ['pipe', 'pipe', 'pipe'] });
  const waiting = new Map<number, { resolve: (text: string) => void; reject: (e: Error) => void }>();
  const said: string[] = [];
  let next = 0;
  let ended: Error | undefined;
  return new Promise((resolve, reject) => {
    const end = (why: string): void => {
      ended ??= new Error(`the phone's browser ${why}${said.length ? `: ${said.slice(-5).join(' | ')}` : ''}`);
      reject(ended);
      for (const w of waiting.values()) w.reject(ended);
      waiting.clear();
    };
    child.on('error', (e) => end(`could not start (${e.message})`));
    child.on('exit', (code, signal) => end(signal ? `was killed by ${signal}` : `exited ${code}`));
    child.stdin.on('error', () => undefined);
    createInterface({ input: child.stderr }).on('line', (l) => void (l.trim() && said.push(l.slice(0, 300))));
    createInterface({ input: child.stdout }).on('line', (line) => {
      const a = JSON.parse(line) as Answer;
      if (a.ready) {
        resolve({
          ask: (url, headers) =>
            new Promise((ok, fail) => {
              if (ended) return fail(ended);
              const id = ++next;
              waiting.set(id, { resolve: ok, reject: fail });
              child.stdin.write(`${JSON.stringify({ id, url, headers })}\n`);
            }),
          // Its input ending closes the browser; a phone that does not is stopped, and Playwright closes the browser as it goes.
          // A process that has ended is never signalled: its number may be another's by now.
          close: async () => {
            if (ended) return;
            const gone = new Promise<void>((done) => child.once('exit', () => done()));
            child.stdin.end();
            const timer = setTimeout(() => void (ended || child.kill('SIGTERM')), CLOSE_MS);
            await gone;
            clearTimeout(timer);
          },
        });
        return;
      }
      const w = a.id === undefined ? undefined : waiting.get(a.id);
      if (!w) return;
      waiting.delete(a.id!);
      if (a.error !== undefined) w.reject(new Error(a.error));
      else w.resolve(a.text ?? '');
    });
  });
}

export function phoneScreen(fetch: (r: Request) => Response | Promise<Response>): Screen {
  let server: ReturnType<typeof Bun.serve> | undefined;
  let phone: Promise<Phone> | undefined;
  return {
    async read(path, headers) {
      server ??= Bun.serve({ port: 0, hostname: '127.0.0.1', fetch });
      phone ??= startPhone();
      return (await phone).ask(`http://127.0.0.1:${server.port}${path}`, headers);
    },
    async close() {
      if (phone) await (await phone.catch(() => undefined))?.close();
      server?.stop(true);
    },
  };
}
