/**
 * The Outlook add-in's send button (VAN-5076, VAN-5030 point 4). Outlook
 * loads this page unseen and runs its function when the button is pressed:
 * it reads the message's Internet message id, subject, and sender from
 * Outlook, builds the hub's front door address for them with the one
 * helper every door uses, and opens it in the person's own browser, which
 * holds their sign-in. It sends nothing and holds no credential.
 */
import { goLink, type GoInputs } from '../../../hub/src/go/acts.ts';
import { SEND_FUNCTION } from '../../../office/src/send.ts';

/** The part of Office's script the button uses, typed. */
interface Mailbox {
  readonly item?: { readonly internetMessageId?: string; readonly subject?: string; readonly from?: { readonly displayName?: string; readonly emailAddress?: string } };
}
interface OfficeCommands {
  onReady(): Promise<unknown>;
  readonly context: {
    readonly mailbox: Mailbox;
    readonly requirements: { isSetSupported(name: string, version: string): boolean };
    readonly ui: { openBrowserWindow(url: string): void };
  };
  readonly actions?: { associate(name: string, fn: (event: Completes) => void): void };
}
interface Completes {
  completed(): void;
}

/** What a label may hold on the hub's side, so a long subject never makes the link one it refuses. */
const LABEL = 300;
const label = (v: string | undefined): string | undefined => (v?.trim() ? v.trim().slice(0, LABEL) : undefined);

/** The front door's address for the message being read. */
export function sendLink(origin: string, mailbox: Mailbox): string {
  const item = mailbox.item;
  const mail = item?.internetMessageId?.trim();
  const inputs: GoInputs = {};
  if (mail) {
    inputs.mail = mail;
    const subject = label(item?.subject);
    const from = label(item?.from?.displayName || item?.from?.emailAddress);
    if (subject) inputs.subject = subject;
    if (from) inputs.from = from;
  }
  return goLink(origin, 'tell', inputs);
}

function start(office: OfficeCommands): void {
  const send = (event: Completes): void => {
    try {
      const link = sendLink(location.origin, office.context.mailbox);
      if (office.context.requirements.isSetSupported('OpenBrowserWindowApi', '1.1')) office.context.ui.openBrowserWindow(link);
      else window.open(link, '_blank', 'noopener');
    } finally {
      event.completed();
    }
  };
  // Older Outlooks call the function by its global name; newer ones by the name associated.
  (globalThis as Record<string, unknown>)[SEND_FUNCTION] = send;
  office.actions?.associate(SEND_FUNCTION, send);
}

const office = (globalThis as { Office?: OfficeCommands }).Office;
if (office) void office.onReady().then(() => start(office));
