/**
 * Named pieces of text in one plain body, for the plugin's session-start
 * hooks, which read and send them with a shell and nothing else (VAN-3167:
 * the hooks need no CLI). The first line is a boundary no piece holds;
 * each piece starts with a line of the boundary, a space, and its name
 * (`<b> file standard/acme.md`), and runs to the next such line. A piece
 * always ends in one new line, so what `awk` prints is the piece byte for
 * byte, and an empty piece is no lines at all.
 */
import { randomBytes } from 'node:crypto';

export interface Frame {
  readonly name: string;
  readonly text: string;
}

/** A piece as the body carries it: empty, or ending in exactly one new line. */
export const framed = (text: string): string => (text === '' ? '' : text.endsWith('\n') ? text : `${text}\n`);

/** The body that carries the pieces, under a boundary none of them holds. */
export function writeFrames(frames: readonly Frame[]): string {
  let b = randomBytes(16).toString('hex');
  while (frames.some((f) => f.text.includes(b))) b = randomBytes(16).toString('hex');
  return `${b}\n${frames.map((f) => `${b} ${f.name}\n${framed(f.text)}`).join('')}`;
}

/** The pieces of a body, in order; a body with no boundary line holds none. */
export function readFrames(body: string): Frame[] {
  const first = body.indexOf('\n');
  const b = first < 0 ? body : body.slice(0, first);
  if (!/^[A-Za-z0-9]{16,}$/.test(b)) return [];
  const out: Frame[] = [];
  let name: string | undefined;
  let lines: string[] = [];
  const close = () => {
    if (name !== undefined) out.push({ name, text: lines.length ? `${lines.join('\n')}\n` : '' });
  };
  for (const line of body.slice(first + 1).replace(/\n$/, '').split('\n')) {
    if (line.startsWith(`${b} `)) {
      close();
      name = line.slice(b.length + 1);
      lines = [];
    } else if (name !== undefined) lines.push(line);
  }
  close();
  return out;
}

/** The text of the first piece with this name, or empty. */
export const frame = (frames: readonly Frame[], name: string): string => frames.find((f) => f.name === name)?.text ?? '';
