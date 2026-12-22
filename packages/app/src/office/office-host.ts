/**
 * The part of Office's own script (office.js, which the pane's page loads
 * from Microsoft) that the pane uses, typed: when Office is ready, which app
 * holds the pane, a dialog of the app's own, and in Outlook the mailbox.
 */
import type { Mailbox } from './mail.ts';

export interface DialogArg {
  /** What the dialog's page sent with messageParent. */
  readonly message?: string;
  /** Why the dialog ended, when it closed or failed to load. */
  readonly error?: number;
}

export interface OfficeDialog {
  addEventHandler(type: string, handler: (arg: DialogArg) => void): void;
  close(): void;
}

interface AsyncResult<T> {
  readonly status: 'succeeded' | 'failed';
  readonly value: T;
  readonly error?: { readonly code: number; readonly message: string };
}

export interface OfficeApi {
  onReady(): Promise<{ readonly host: string | null }>;
  readonly context: { readonly mailbox?: Mailbox; readonly ui: { displayDialogAsync(url: string, options: { readonly height: number; readonly width: number; readonly promptBeforeOpen?: boolean }, done: (r: AsyncResult<OfficeDialog>) => void): void } };
  readonly EventType: { readonly DialogMessageReceived: string; readonly DialogEventReceived: string };
}

/** Office's script, once its page has loaded it; none in a plain browser tab. */
export function officeApi(): OfficeApi | undefined {
  return (globalThis as { Office?: OfficeApi }).Office;
}
