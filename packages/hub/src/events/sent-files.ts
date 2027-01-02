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

/** The note a file came with. */
export interface OnNote {
  readonly id: number;
  readonly team: boolean;
}

/** What a sweep works from: the held file, the item it is for, and the app that sent it. */
export interface HeldFile extends Record<string, unknown> {
  readonly item: string;
  readonly file: string;
  readonly name: string;
  readonly client: string;
  /** The person who sent it back by mail or in chat, so it goes on the item as theirs; none for one an app sent for them. */
  readonly user?: string;
  /** The note it came with, by its event's position, and whether that is the team's alone: then so is the file. */
  readonly note?: OnNote;
  /** Where Dispatch holds the bytes, and what they hash to: the sweep reads them from there. */
  readonly from?: { readonly path: string; readonly sha256: string };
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
export async function holdFiles(ctx: AppContext, orgId: string, client: string, item: string, event: string, files: readonly SentFile[], user?: string, note?: OnNote): Promise<void> {
  for (const [i, f] of files.entries()) {
    await hold(ctx, orgId, `${event}\n${i}`, { item, name: f.name, client, ...(user ? { user } : {}), ...(note ? { note } : {}) }, (file) => ctx.blob.put(heldKey(orgId, item, file), f.bytes, 'application/octet-stream'));
  }
}

/** Queues the sweep of each file that came with a person's answer: Dispatch keeps the bytes until the sweep reads them. */
export async function holdAnswered(ctx: AppContext, orgId: string, client: string, item: string, event: string, files: readonly { readonly name: string; readonly path: string; readonly sha256: string }[], user?: string, note?: OnNote): Promise<void> {
  for (const f of files) await hold(ctx, orgId, `${event}\n${f.path}`, { item, name: maskSecrets(f.name, { outside: true }).text || 'file', client, ...(user ? { user } : {}), ...(note ? { note } : {}), from: { path: f.path, sha256: f.sha256.toLowerCase() } });
}

/** One sweep for one file of one event, however often the event is sent. */
async function hold(ctx: AppContext, orgId: string, which: string, held: Omit<HeldFile, 'file'>, keep?: (file: string) => Promise<unknown>): Promise<void> {
  const file = (await sha256(which)).slice(0, 32);
  const scheduleKey = `file-sweep:${orgId}:${file}`;
  if (await maybe(ctx.db, 'select 1 from job_schedule_keys where key = $1', [scheduleKey])) return;
  await keep?.(file);
  const payload = { ...held, file } as HeldFile;
  await enqueue(ctx.db, { orgId, kind: 'file-sweep', payload, scheduleKey });
}
