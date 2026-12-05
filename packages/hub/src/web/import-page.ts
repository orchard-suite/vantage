/**
 * The import page at /import/:workspace, as the app draws it: drop or
 * choose a draw.io, Visio (or Lucidchart's VSDX export), Ilograph, Mermaid,
 * or PlantUML file, read the import report, then import. The app posts the
 * bytes to the drawings API twice: once to preview, once to save, so
 * nothing is kept until the reader says.
 */
import type { AccessibleWorkspace } from '../authz.ts';
import { spaceName } from './library.ts';

export interface ImportView {
  readonly workspace: string;
  /** The space's name as the reader says it. */
  readonly name: string;
  /** Where the drawing's bytes go. */
  readonly api: string;
}

export function importView(ws: AccessibleWorkspace, userId: string): ImportView {
  return { workspace: ws.slug, name: spaceName(ws, userId), api: `/api/v1/workspaces/${encodeURIComponent(ws.slug)}/drawings` };
}
