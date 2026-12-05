/**
 * The new diagram page at /new: pick a start (blank or an example), name
 * it, choose the workspace, and write YAML in the code editor while the
 * picture redraws beside it; or, when the hub has a model API, describe
 * the system in words and get a draft in the same editor. This shapes the
 * page; the app draws it and mounts the editor bundle's client on it. The
 * preview goes through POST /api/v1/preview and saves nothing; Create
 * posts the text to the documents API.
 */
import type { AccessibleWorkspace } from '../authz.ts';
import { spaceName } from './library.ts';
import { starters, type Starter } from './starters.ts';
import { MAX_DESCRIPTION_CHARS, MAX_NOTES_CHARS } from '../api/generate.ts';
import type { Allowance } from '../revise/limits.ts';

/** One start in the row above the editor: blank or an example, and whether it is the one open. */
export interface NewStart {
  readonly id: string;
  readonly title: string;
  readonly href: string;
  readonly on: boolean;
}

export interface NewView {
  /** The space it saves to; the reader may pick any space they edit. */
  readonly workspace: string;
  readonly spaces: readonly { readonly slug: string; readonly name: string }[];
  readonly starts: readonly NewStart[];
  /** The start the editor opens on. */
  readonly starter: { readonly title: string; readonly yaml: string };
  /** Present when the hub has a model API: the models on offer and what the reader has left to spend. */
  readonly describe?: { readonly models: readonly string[]; readonly defaultModel: string; readonly allowance: Allowance };
  /** How long a description and pasted notes may be. */
  readonly limits: { readonly description: number; readonly notes: number };
}

export interface NewPageInput {
  readonly userId: string;
  readonly workspace: AccessibleWorkspace;
  readonly workspaces: readonly AccessibleWorkspace[];
  readonly starter: Starter;
  readonly describe?: NewView['describe'] | undefined;
}

export function newView(m: NewPageInput): NewView {
  const at = encodeURIComponent(m.workspace.slug);
  return {
    workspace: m.workspace.slug,
    spaces: m.workspaces.filter((w) => w.role === 'author').map((w) => ({ slug: w.slug, name: spaceName(w, m.userId) })),
    starts: starters().map((s) => ({ id: s.id, title: s.id === 'blank' ? 'Blank' : s.title, href: `/new?in=${at}${s.id === 'blank' ? '' : `&from=${encodeURIComponent(s.id)}`}`, on: s.id === m.starter.id })),
    starter: { title: m.starter.title, yaml: m.starter.yaml },
    ...(m.describe ? { describe: m.describe } : {}),
    limits: { description: MAX_DESCRIPTION_CHARS, notes: MAX_NOTES_CHARS },
  };
}
