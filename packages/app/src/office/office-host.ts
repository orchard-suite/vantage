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

interface Requirements {
  isSetSupported(name: string, version: string): boolean;
}
interface BrowserWindow {
  openBrowserWindow(url: string): void;
}

/** Opens an address in the person's own browser, which holds their sign-in; an Office too old to do so, or a plain tab, opens a window. */
export function openInBrowser(office: { readonly context: { readonly requirements?: Requirements; readonly ui: BrowserWindow } }, href: string): void {
  if (office.context.requirements?.isSetSupported('OpenBrowserWindowApi', '1.1')) office.context.ui.openBrowserWindow(href);
  else window.open(href, '_blank', 'noopener');
}

/** The same, with no press of the person's behind it: whether the window opened, since a browser may block one. */
export function openedInBrowser(office: Parameters<typeof openInBrowser>[0], href: string): boolean {
  if (office.context.requirements?.isSetSupported('OpenBrowserWindowApi', '1.1')) {
    office.context.ui.openBrowserWindow(href);
    return true;
  }
  const opened = window.open(href, '_blank');
  if (opened) opened.opener = null;
  return opened !== null;
}

export interface OfficeApi {
  onReady(): Promise<{ readonly host: string | null }>;
  readonly context: { readonly mailbox?: Mailbox; readonly requirements?: Requirements; readonly ui: BrowserWindow & { closeContainer?(): void; displayDialogAsync(url: string, options: { readonly height: number; readonly width: number; readonly promptBeforeOpen?: boolean }, done: (r: AsyncResult<OfficeDialog>) => void): void } };
  readonly EventType: { readonly DialogMessageReceived: string; readonly DialogEventReceived: string; readonly ItemChanged?: string; readonly SelectedItemsChanged?: string };
}

/** Office's script, once its page has loaded it; none in a plain browser tab. */
export function officeApi(): OfficeApi | undefined {
  return (globalThis as { Office?: OfficeApi }).Office;
}
