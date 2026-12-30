/**
 * Reads the words in a picture or a PDF a person sent (VANW-1435), so the
 * hub can sweep them for secrets. The file is opened here and never in the
 * hub: whoever sent it wrote its bytes, and this service holds no secret and
 * reaches no network. A PDF gives its own text, its notes about itself, and
 * the words seen on each page drawn as a picture, since a page may be only a
 * scan. Each program that opens the file has a longest time and a most
 * memory, and a file that passes either, or that hides part of itself, is
 * Unread: the hub keeps nothing it could not read.
 */
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** The file cannot be read, whoever asks again. */
export class Unread extends Error {}

/** The most pages of a PDF: a page takes a few seconds. */
const PAGES_MAX = 20;
/** The longest side a page is drawn to, in pixels: small print is still read, and a page as large as a wall costs no more. */
const PAGE_SIDE = 2400;
/** The longest one program may work on one file, and the most memory it may take. */
const STEP_SECONDS = 60;
const STEP_BYTES = 1_500_000_000;

const PICTURES: ReadonlySet<string> = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);

/** What a program printed; Unread when it failed on the file. */
async function run(args: readonly string[], nice: number, signal: AbortSignal): Promise<string> {
  const limited = process.platform === 'linux' ? ['nice', '-n', String(nice), 'prlimit', `--as=${STEP_BYTES}`, `--cpu=${STEP_SECONDS}`, '--core=0', ...args] : [...args];
  // Tesseract takes every core it finds unless told; one leaves the rest to the draws.
  const p = Bun.spawn(limited, { stdin: 'ignore', stdout: 'pipe', stderr: 'pipe', env: { ...process.env, OMP_THREAD_LIMIT: '1' }, timeout: STEP_SECONDS * 1000, killSignal: 'SIGKILL', signal });
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  signal.throwIfAborted();
  if (code !== 0) throw new Unread(`${args[0]} could not read it: ${err.trim().split('\n').at(-1)?.slice(0, 200) || `ended with ${code}`}`);
  return out;
}

/** Reads one file at a time, in the order they came. */
export function reader(opts: { readonly nice: number }): (bytes: Uint8Array, type: string, signal: AbortSignal) => Promise<string> {
  let last: Promise<unknown> = Promise.resolve();
  const step = (args: readonly string[], signal: AbortSignal): Promise<string> => run(args, opts.nice, signal);
  const seen = (picture: string, signal: AbortSignal): Promise<string> => step(['tesseract', picture, 'stdout'], signal);

  const pdf = async (file: string, dir: string, signal: AbortSignal): Promise<string> => {
    const about = await step(['pdfinfo', file], signal);
    const pages = Number(/^Pages:\s+(\d+)/m.exec(about)?.[1] ?? 0);
    if (!pages || pages > PAGES_MAX) throw new Unread(`it has ${pages} pages; 1 to ${PAGES_MAX} are read`);
    if (!/^0 /.test(await step(['pdfdetach', '-list', file], signal))) throw new Unread('it holds files inside it');
    const said = await step(['pdftotext', '-enc', 'UTF-8', file, '-'], signal);
    await step(['pdftoppm', '-gray', '-png', '-scale-to', String(PAGE_SIDE), file, join(dir, 'page')], signal);
    const drawn = (await readdir(dir)).filter((f) => f.startsWith('page')).sort();
    if (drawn.length !== pages) throw new Unread(`${drawn.length} of its ${pages} pages could be drawn`);
    const words: string[] = [about, said];
    for (const page of drawn) words.push(await seen(join(dir, page), signal));
    return words.join('\n');
  };

  return (bytes, type, signal) => {
    const work = last.then(async () => {
      signal.throwIfAborted();
      if (type !== 'application/pdf' && !PICTURES.has(type)) throw new Unread(`${type || 'a file with no type'} is no picture or PDF`);
      const dir = await mkdtemp(join(tmpdir(), 'read-'));
      try {
        const file = join(dir, 'sent');
        await writeFile(file, bytes);
        return type === 'application/pdf' ? await pdf(file, dir, signal) : await seen(file, signal);
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    });
    last = work.catch(() => undefined);
    return work;
  };
}
