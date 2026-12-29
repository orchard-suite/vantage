/**
 * Whether Sprout's pane was showing a moment ago. Outlook gives an add-in
 * one panel, so the page behind Send to Chief of Staff may take the pane's
 * place. The pane notes when its page goes, and the send page reads that to
 * know whether to put it back or to close.
 */
const KEY = 'vantage.pane.left';
/** The longest Outlook takes between the pane's page going and the send page starting. */
const JUST_MS = 5000;

/** Notes when the pane's page goes, until told to stop. */
export function leavePane(storage: Storage): () => void {
  const note = (): void => storage.setItem(KEY, String(Date.now()));
  window.addEventListener('pagehide', note);
  return () => window.removeEventListener('pagehide', note);
}

/** Whether the pane went just now, read once. */
export function paneJustLeft(storage: Storage, now = Date.now()): boolean {
  const at = Number(storage.getItem(KEY));
  storage.removeItem(KEY);
  return at > 0 && now - at < JUST_MS;
}
