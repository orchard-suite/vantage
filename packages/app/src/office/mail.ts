/**
 * The email a person has open in Outlook, or selected in the message list,
 * as a door points at it (VAN-5076): its Internet message id, with its
 * subject and sender so a person sees which one. The send button and the
 * pane both read it here.
 */
import type { GoPoints } from '../../../hub/src/go/acts.ts';
import { SELECTED_SET } from '../../../office/src/send.ts';

/** What Outlook says of one email selected in the list; it names no sender there. */
interface SelectedItem {
  readonly internetMessageId?: string;
  readonly subject?: string;
}

/** The part of Outlook's mailbox a door reads, typed. */
export interface Mailbox {
  readonly item?: { readonly internetMessageId?: string; readonly subject?: string; readonly from?: { readonly displayName?: string; readonly emailAddress?: string } } | null;
  getSelectedItemsAsync?(done: (r: { readonly status: string; readonly value: readonly SelectedItem[] }) => void): void;
  addHandlerAsync?(event: string, handler: () => void): void;
}

/** The part of Office's script that says which email is picked, and when that changes. */
export interface MailOffice {
  readonly context: { readonly mailbox?: Mailbox; readonly requirements?: { isSetSupported(name: string, version: string): boolean } };
  readonly EventType?: { readonly ItemChanged?: string; readonly SelectedItemsChanged?: string };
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

/** What a person has picked: one email, none, or several. */
export type Picked = { readonly kind: 'one'; readonly mail: GoPoints } | { readonly kind: 'none' } | { readonly kind: 'several' };
const NONE: Picked = { kind: 'none' };

/** The email that is open; with none open, the one selected in the list, where this Outlook can say. */
export function pickedMail(office: MailOffice): Promise<Picked> {
  const mailbox = office.context.mailbox;
  if (mailbox?.item) {
    const mail = openMail(mailbox);
    return Promise.resolve(mail ? { kind: 'one', mail } : NONE);
  }
  if (!mailbox?.getSelectedItemsAsync || !office.context.requirements?.isSetSupported('Mailbox', SELECTED_SET)) return Promise.resolve(NONE);
  return new Promise((resolve) => {
    mailbox.getSelectedItemsAsync?.((r) => {
      const all = r.status === 'succeeded' ? r.value : [];
      const mail = all.length === 1 ? openMail({ item: all[0]! }) : undefined;
      resolve(mail ? { kind: 'one', mail } : all.length > 1 ? { kind: 'several' } : NONE);
    });
  });
}

export interface MailFollow {
  /** What is picked now; none until Outlook first answers. */
  now(): Picked | undefined;
  /** Runs each time that changes. */
  onChange(f: () => void): () => void;
}

/** Follows what the person picks while a panel stays open, as Outlook for Mac keeps it from one email to the next. */
export function followMail(office: MailOffice): MailFollow {
  let picked: Picked | undefined;
  let asked = 0;
  const heard = new Set<() => void>();
  const read = (): void => {
    const mine = ++asked;
    void pickedMail(office).then((p) => {
      // An answer for an email the person has since left is dropped.
      if (mine !== asked) return;
      picked = p;
      for (const f of heard) f();
    });
  };
  for (const event of [office.EventType?.ItemChanged, office.EventType?.SelectedItemsChanged]) if (event) office.context.mailbox?.addHandlerAsync?.(event, read);
  read();
  return { now: () => picked, onChange: (f) => (heard.add(f), () => void heard.delete(f)) };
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
