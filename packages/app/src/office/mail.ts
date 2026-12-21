/**
 * The email open in Outlook, as a door points at it (VAN-5076): its Internet
 * message id, with its subject and sender so a person sees which one. The
 * send button and the pane both read it here.
 */
import type { GoPoints } from '../../../hub/src/go/acts.ts';

/** The part of Outlook's mailbox a door reads, typed. */
export interface Mailbox {
  readonly item?: { readonly internetMessageId?: string; readonly subject?: string; readonly from?: { readonly displayName?: string; readonly emailAddress?: string } } | null;
}

/** What a label may hold on the hub's side, so a long subject never makes the link one it refuses. */
const LABEL = 300;
const label = (v: string | undefined): string | undefined => (v?.trim() ? v.trim().slice(0, LABEL) : undefined);

/** The email open in the mailbox, or none when no message is open, or Outlook gives it no id yet (a draft). */
export function openMail(mailbox: Mailbox | undefined): GoPoints | undefined {
  const item = mailbox?.item;
  const mail = item?.internetMessageId?.trim();
  if (!mail) return undefined;
  const subject = label(item?.subject);
  const from = label(item?.from?.displayName || item?.from?.emailAddress);
  return { mail, ...(subject ? { subject } : {}), ...(from ? { from } : {}) };
}

/** The email a conversation was last told of, and in which; none in a new chat until its first message makes one. */
export interface Told {
  readonly mail: string;
  readonly conversation: string | null;
}

/** What a message from the pane points at: the open email, once, and again only when another is open or the person talks in another conversation. */
export function pointAt(open: GoPoints | undefined, conversation: string | null, told: Told | undefined): { readonly points: GoPoints | undefined; readonly told: Told | undefined } {
  if (!open?.mail) return { points: undefined, told };
  const same = told?.mail === open.mail && (told.conversation === conversation || told.conversation === null);
  return { points: same ? undefined : open, told: { mail: open.mail, conversation } };
}
