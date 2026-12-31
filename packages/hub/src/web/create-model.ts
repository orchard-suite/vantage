/**
 * What create (VAN-5017) offers and sends, pure so the app's dialog and the
 * hub's tests share it: the spaces the reader may write in, in the order
 * create lists them, and the first text of a new page or diagram.
 */
import type { AccessibleWorkspace } from '../authz.ts';
import type { FrameWorkspace } from './frame-model.ts';
import type { ShellSpace } from './shell-data.ts';

/** A space the reader may write in, as create offers it. */
export interface CreateSpace {
  readonly slug: string;
  readonly name: string;
  readonly kinds: ShellSpace['kinds'];
  readonly registries: ShellSpace['registries'];
  /** The plans it starts from (VAN-0007), each a link to its Start one like this. */
  readonly starters: NonNullable<ShellSpace['starters']>;
  /** An area of a space: the kinds it holds, one of which a new page, diagram, or record names (VAN-2040). */
  readonly holds?: NonNullable<ShellSpace['within']>['holds'];
}

/** The spaces create offers, the one the page is in first, then the reader's own, then the rest by name; a space's task lists lead its kinds, so one line adds a task. */
export function createSpaces(workspaces: readonly FrameWorkspace[], spaces: Readonly<Record<string, ShellSpace>>, open: string | undefined): CreateSpace[] {
  const rank = (slug: string): number => (slug === open ? 0 : spaces[slug]?.own ? 1 : 2);
  return workspaces
    .filter((w) => spaces[w.slug]?.author && !w.mirror)
    .sort((a, b) => rank(a.slug) - rank(b.slug) || a.name.localeCompare(b.name))
    .map((w) => ({ slug: w.slug, name: w.name, kinds: [...spaces[w.slug]!.kinds].sort((a, b) => Number(b.task ?? false) - Number(a.task ?? false)), registries: spaces[w.slug]!.registries, starters: spaces[w.slug]!.starters ?? [], ...(spaces[w.slug]!.within ? { holds: spaces[w.slug]!.within!.holds } : {}) }));
}

const slugWord = (t: string): string =>
  t
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'page';
const indent = (t: string): string =>
  t
    .split('\n')
    .map((l) => `      ${l}`)
    .join('\n');

/** The first text of a new page or diagram: a page is one doc view with the description as its words, then what its template starts it with (VAN-3046); a diagram is one box in one view. */
export function docYaml(form: 'page' | 'diagram' | 'board', title: string, desc: string, template?: { readonly ref: string; readonly text: string }): string {
  const t = JSON.stringify(title);
  if (form === 'page') return `title: ${t}\nviews:\n  - id: ${slugWord(title)}\n    kind: doc\n    title: ${t}\n${template ? `    template: ${template.ref}\n` : ''}    text: |\n${indent(template ? [desc, template.text.trimEnd()].filter(Boolean).join('\n\n') : desc || 'Write here.')}\n`;
  if (form === 'board') return `title: ${t}\n${desc ? `description: ${JSON.stringify(desc.split('\n')[0])}\n` : ''}views:\n  - id: board\n    kind: board\n    title: ${t}\n    marks: []\n`;
  return `title: ${t}\n${desc ? `description: ${JSON.stringify(desc.split('\n')[0])}\n` : ''}nodes:\n  - name: First box\nviews:\n  - id: overview\n    title: Overview\n`;
}
