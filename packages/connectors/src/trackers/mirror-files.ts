/**
 * Sends the files of a mirror's tickets to the hub, each once (VAN-3076).
 * The hashes of the ones sent are kept between runs, and so is each one
 * that could not be: it is owed until it is sent, or the tracker says it is
 * gone, and the connector reads its ticket again for it.
 */
import { z } from 'zod';
import { HttpError, type ConnectorContext } from '../connector.ts';
import { mediaType } from '../media-type.ts';
import type { Ticket, TicketAttachment } from './ticket.ts';

const Files = z.record(z.string(), z.string().regex(/^[0-9a-f]{64}$/));
/** The attachment ids not yet sent, by their ticket's key. */
export const Owed = z.record(z.string(), z.array(z.string()).min(1));
export type Owed = z.output<typeof Owed>;

/** How one connector keeps and reads its files. */
export interface MirrorFiles<C> {
  /** The kept entry of the hashes sent, and the one of the files owed. */
  readonly files: string;
  readonly owed: string;
  /** The connector's name in its log lines. */
  readonly says: string;
  download(ctx: ConnectorContext<C>, attachment: TicketAttachment): Promise<ReadableStream<Uint8Array>>;
}

/**
 * The tickets with each attachment's bytes sent to the hub, by the hashes
 * kept from earlier runs or sent now, and the files still owed. Each file
 * sent, and each still owed with those owed before, is held as it happens,
 * so a run stopped here keeps them.
 */
export async function withFiles<C>(ctx: ConnectorContext<C>, by: MirrorFiles<C>, tickets: readonly Ticket[], before: Owed): Promise<{ tickets: Ticket[]; owed: Owed }> {
  const kept = Files.safeParse(ctx.kept?.get(by.files));
  const sent: Record<string, string> = kept.success ? { ...kept.data } : {};
  const owed: Owed = {};
  const owe = (key: string, id: string): void => {
    (owed[key] ??= []).push(id);
    ctx.kept?.hold(by.owed, { ...before, ...owed });
  };
  const out: Ticket[] = [];
  let failed = 0;
  for (const t of tickets) {
    const attachments: Ticket['attachments'] = [];
    for (const a of t.attachments) {
      let sha = sent[a.id];
      if (!sha && !ctx.files) owe(t.key, a.id);
      else if (!sha && ctx.files) {
        try {
          sha = await ctx.files.put(await by.download(ctx, a), mediaType(a.contentType));
          sent[a.id] = sha;
          ctx.kept?.hold(by.files, sent);
        } catch (err) {
          if (ctx.signal.aborted) throw err;
          if (err instanceof HttpError && err.status === 404) {
            ctx.log.warn(`${by.says} file gone`, { ticket: t.key, attachment: a.id });
          } else {
            failed++;
            owe(t.key, a.id);
            ctx.log.warn(`${by.says} file not sent`, { ticket: t.key, attachment: a.id, error: (err as Error).message });
          }
        }
      }
      attachments.push(sha ? { ...a, sha256: sha } : a);
    }
    out.push({ ...t, attachments });
  }
  ctx.kept?.set(by.files, sent);
  if (!ctx.files) ctx.log.warn(`${by.says} has no file drop; files wait for a run in a runner`, { tickets: tickets.length });
  if (failed) ctx.log.warn(`${by.says} files failed`, { failed });
  return { tickets: out, owed };
}
