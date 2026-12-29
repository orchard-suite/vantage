/**
 * Where the Outlook send button runs (VAN-5076), shared by the manifest and
 * the pages. An Outlook that opens a panel with no email open runs it as a
 * panel's page (`SEND_PATH`), so it works from the message list; an older
 * one loads an unseen page and calls its function, only on an open email.
 */
export const SEND_PATH = '/office/send';
/** The version of Outlook's own calls that reads the id of the email selected in the list, which the panel needs. */
export const SELECTED_SET = '1.14';
export const COMMANDS_PATH = '/office/commands';
/** Copies of the add-in already installed call the function by this name. */
export const SEND_FUNCTION = 'sendToVantage';
