/**
 * The files an app sends with a request (VANW-1435). They come in the event
 * itself, so a file and the words it goes with are one filing. The door
 * keeps each apart from the item, where no route reads it, and queues a
 * sweep of it (`file-sweep.ts`): the item gets the file only once the sweep
 * has read it and found no secret.
 */
import { z } from 'zod';
import { maskSecrets } from '@vantage/connectors';
import type { AppContext } from '../context.ts';
import { sha256 } from '../crypto.ts';
import { badRequest } from '../http.ts';
import { maybe } from '../db/db.ts';
import { enqueue } from '../worker/jobs.ts';

/** The most files one request carries, the largest of them, and the most they come to. */
export const FILES_MAX = 5;
const MB = 1024 ** 2;
export const SENT_FILE_MAX = 10 * MB;
export const SENT_TOTAL_MAX = 25 * MB;

export const SentFilesSchema = z.array(z.object({ name: z.string().min(1).max(200), /** The file's bytes, in base64. */ data: z.string().min(1) }).strict()).max(FILES_MAX);

export interface SentFile {
  readonly name: string;
  readonly bytes: Uint8Array;
}

/** What a sweep works from: the held file, the item it is for, and the app that sent it. */
export interface HeldFile extends Record<string, unknown> {
  readonly item: string;
  readonly file: string;
  readonly name: string;
  readonly client: string;
}

/** Every file held for a sweep is under this, by organization and item. */
export const heldPrefix = (orgId: string): string => `held/${orgId}/`;
export const heldKey = (orgId: string, item: string, file: string): string => `${heldPrefix(orgId)}${item}/${file}`;

/** The files as bytes, refused whole when one is not base64 or they are too large; a name loses any secret in it. */
export function sentFiles(files: z.infer<typeof SentFilesSchema>): SentFile[] {
  const out = files.map((f, i) => {
    const bytes = new Uint8Array(Buffer.from(f.data, 'base64'));
    // Buffer passes over what is not base64, so the bytes it read must account for every letter sent.
    if (!bytes.length || Math.ceil((bytes.length * 4) / 3) !== f.data.replace(/=+$/, '').length) throw badRequest(`data.files.${i}.data is not the file's bytes in base64`);
    if (bytes.length > SENT_FILE_MAX) throw badRequest(`data.files.${i} is over ${SENT_FILE_MAX / MB} MB; a request carries at most ${FILES_MAX} files of ${SENT_FILE_MAX / MB} MB each, ${SENT_TOTAL_MAX / MB} MB together`);
    return { name: maskSecrets(f.name, { outside: true }).text, bytes };
  });
  if (out.reduce((n, f) => n + f.bytes.length, 0) > SENT_TOTAL_MAX) throw badRequest(`data.files come to over ${SENT_TOTAL_MAX / MB} MB together`);
  return out;
}

/** Holds each file apart and queues its sweep, once for an event however often it is sent. */
export async function holdFiles(ctx: AppContext, orgId: string, client: string, item: string, event: string, files: readonly SentFile[]): Promise<void> {
  for (const [i, f] of files.entries()) {
    const file = (await sha256(`${event}\n${i}`)).slice(0, 32);
    const scheduleKey = `file-sweep:${orgId}:${file}`;
    if (await maybe(ctx.db, 'select 1 from job_schedule_keys where key = $1', [scheduleKey])) continue;
    await ctx.blob.put(heldKey(orgId, item, file), f.bytes, 'application/octet-stream');
    const payload: HeldFile = { item, file, name: f.name, client };
    await enqueue(ctx.db, { orgId, kind: 'file-sweep', payload, scheduleKey });
  }
}
