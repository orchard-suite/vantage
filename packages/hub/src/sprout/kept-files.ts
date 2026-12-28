/**
 * A quiet conversation's files on the shared host (ORC-0077 point 9). A
 * sandbox is throwaway: when a conversation goes quiet, Graft packs its
 * work folder, with the agent's own session in it, and the hub keeps it
 * beside the conversation's attachments, so it goes when the conversation
 * does. The next message's sandbox starts from it.
 */
import type { Principal } from '../auth/principal.ts';
import { capped, TooLarge } from '../blob/blob.ts';
import type { AppContext } from '../context.ts';
import { maybe } from '../db/db.ts';
import { forbidden, HttpError, notFound } from '../http.ts';
import { isRunner } from '../jobs/runner.ts';
import { overrides } from '../roles.ts';
import { keyOf } from './attachments.ts';
import { SHARED_HOST } from './hosts.ts';
import { servedBy } from '../proving/org.ts';

/** The largest pack of a conversation's files the hub keeps. */
export const KEPT_MAX = 2 * 1024 ** 3;

const keptKey = (id: string): string => keyOf(id, 'workspace.tar.zst');

/** The conversation, while it runs on the shared host. Only the runtime's own agent or a Platform admin may: its files are its person's. */
async function onShared(ctx: AppContext, p: Principal, id: string): Promise<void> {
  if (!overrides(p) && !(await isRunner(ctx, p))) throw forbidden("only the runtime's own agent or a Platform admin keeps a conversation's files");
  const r = await maybe<{ host: string | null }>(ctx.db, `select host from sprout_conversations where ${servedBy('org_id', '$1')} and id = $2`, [p.orgId, id]);
  if (!r || r.host !== SHARED_HOST) throw notFound(`conversation ${id} on the shared host`);
}

/** Keeps a quiet conversation's files, in place of what was kept before; answers their size. */
export async function keepFiles(ctx: AppContext, p: Principal, id: string, body: ReadableStream<Uint8Array> | null, contentLength: number): Promise<number> {
  await onShared(ctx, p, id);
  if (contentLength > KEPT_MAX) throw new HttpError(413, `a conversation keeps at most ${KEPT_MAX} bytes of files`);
  return ctx.blob.putStream(keptKey(id), capped(body ?? new Blob([]).stream(), KEPT_MAX), 'application/zstd').catch((err: unknown) => {
    throw err instanceof TooLarge ? new HttpError(413, `a conversation keeps at most ${KEPT_MAX} bytes of files`) : err;
  });
}

/** A conversation's kept files, or nothing when none were kept. */
export async function keptFiles(ctx: AppContext, p: Principal, id: string): Promise<{ readonly body: ReadableStream<Uint8Array>; readonly size: number } | undefined> {
  await onShared(ctx, p, id);
  return ctx.blob.getStream(keptKey(id));
}
