/**
 * Turns a `file` reference (`workspace/document`, or `g/<signed id>` for a
 * guest) into the document the caller may read, checking grants or the
 * guest link on the way.
 */
import { workspaceForDocument } from '../bundles/door.ts';
import { documentFollowing } from '../identity/documents.ts';
import type { Context } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from './env.ts';
import { type AccessibleWorkspace } from '../authz.ts';
import { documentById, type DocumentRow } from '../documents/repo.ts';
import { recordOpen, resolveGuestLink, type GuestLinkRow } from '../guest.ts';
import { badRequest, forbidden, notFound } from '../http.ts';
import { readCookie } from '../auth/session.ts';
import { open } from '../crypto.ts';
import type { RateLimiter } from '../ratelimit.ts';
import { addressKey } from '../guard/address.ts';
import { HttpError } from '../http.ts';

export const GUEST_COOKIE = 'vantage_guest';

export interface ResolvedDocument {
  readonly document: DocumentRow;
  readonly workspace?: AccessibleWorkspace;
  readonly guest?: GuestLinkRow;
  /** The view a guest link is limited to, if any. */
  readonly onlyView?: string;
}

export async function resolveFile(ctx: AppContext, c: Context<HubEnv>, file: string | undefined, guestLimiter: RateLimiter, opts: { recordGuestOpen: boolean }): Promise<ResolvedDocument> {
  if (!file) throw badRequest('file is required: workspace/document');
  const [a, b, extra] = file.split('/');
  if (!a || !b || extra !== undefined) throw badRequest('file must be workspace/document');
  if (a === 'g') return resolveGuest(ctx, c, b, guestLimiter, opts);
  const p = c.get('principal');
  const here = await workspaceForDocument(ctx.db, p, a, 'viewer');
  // An old address finds the document where it is now (VAN-3045).
  const { workspace, document } = await documentFollowing(ctx.db, p!, here, b, 'viewer');
  return { document, workspace };
}

async function resolveGuest(ctx: AppContext, c: Context<HubEnv>, token: string, limiter: RateLimiter, opts: { recordGuestOpen: boolean }): Promise<ResolvedDocument> {
  const address = c.get('address');
  if (!limiter.allow(addressKey(address)) || !limiter.allow(token)) {
    ctx.log.warn('guest.ratelimited', { address });
    throw new HttpError(429, 'too many guest requests');
  }
  const guest = await resolveGuestLink(ctx.db, ctx.config, token);
  if (!guest) {
    c.set('refusal', { reason: 'guest_link', tried: token });
    throw notFound('guest link');
  }
  const unlocked = await open(ctx.config.SESSION_SECRET, readCookie(c.req.header('cookie'), GUEST_COOKIE) ?? '');
  // A passcode is given at the link's own page, where its tries are counted, and nowhere else.
  if (guest.passcode_hash && unlocked !== guest.id) throw forbidden('passcode required');
  const document = await documentById(ctx.db, guest.document_id);
  if (!document) throw notFound('document');
  if (opts.recordGuestOpen) await recordOpen(ctx.db, ctx.log, guest, address);
  return { document, guest, ...(guest.view_id ? { onlyView: guest.view_id } : {}) };
}
