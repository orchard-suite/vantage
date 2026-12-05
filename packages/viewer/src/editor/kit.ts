/** What the editor bundle (editor.js) puts on the page for the viewer and the New page to use. */
import type { createCodeEditor } from './code.ts';
import type { mountNewPage } from './new-page.ts';

export interface EditorKit {
  readonly create: typeof createCodeEditor;
  /** Wires the New page the app drew; the answer takes it down. */
  readonly mountNew: typeof mountNewPage;
}

declare global {
  interface Window {
    VantageEditor?: EditorKit;
  }
}
