/**
 * Keeps one reply of an eval run (scripts/eval-reply.sh): the Stop hook's
 * input on stdin holds the reply the turn ended on, and it is added to the
 * file EVAL_REPLY names, read from the session's folder.
 */
import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const input = JSON.parse(await Bun.stdin.text()) as { cwd?: string; last_assistant_message?: string };
const file = process.env['EVAL_REPLY'];
if (file && input.last_assistant_message) {
  const path = resolve(input.cwd ?? process.cwd(), file);
  mkdirSync(dirname(path), { recursive: true });
  appendFileSync(path, `${input.last_assistant_message.trim()}\n\n`);
}
