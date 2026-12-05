/**
 * A text the text space answers, as a page (VAN-3031, VAN-0003): a scope's
 * status edition at `status/<scope>` with the editions before it, and a
 * program's card at `program/<scope>`, or one part of it whole with
 * `?part=`. A call an agent would make to read more is a link here, so a
 * person and an agent read the same answer.
 */
import type { KeyLinks } from '@vantage/model';
import { bodyHtml } from './decisions-page.ts';
import type { Prose } from './desk-stage-model.ts';

export interface TextPageModel {
  /** The address an agent reads it at. */
  readonly ref: string;
  readonly title: string;
  /** The front matter's facts, each a label and its value. */
  readonly facts: readonly { readonly label: string; readonly value: string }[];
  /** The way back to the whole, on one part. */
  readonly back?: { readonly href: string; readonly text: string };
  readonly body: Prose;
  /** The editions before this one, newest first. */
  readonly editions: readonly string[];
}

/** The front matter and the Markdown under it; a text with none is all Markdown. */
function parts(text: string): { front: string; md: string | undefined } {
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(text);
  return { front: m?.[1] ?? '', md: m?.[2] };
}

const factsOf = (front: string, keep: (line: string) => boolean): TextPageModel['facts'] =>
  front
    .split('\n')
    .filter((l) => /^[a-z_]+: /.test(l) && keep(l))
    .map((l) => ({ label: l.slice(0, l.indexOf(':')).replaceAll('_', ' '), value: l.slice(l.indexOf(':') + 2) }));

export function statusModel(address: string, text: string, editions: readonly string[], links: KeyLinks): TextPageModel {
  const { front, md } = parts(text);
  return { ref: address, title: 'Status', facts: factsOf(front, () => true), body: { html: bodyHtml('status', md ?? text, links) }, editions };
}

/** The card's calls as links: a part of this program, the program of a scope under it, and its runs. */
export function programLinks(markdown: string): string {
  return markdown
    .replace(/more: vantage_read program\/([^#\s]+)#([a-z-]+)(?: \([^)]*\))?/g, (_m, scope: string, part: string) => `[more](/program/${encodeURIComponent(scope)}?part=${part})`)
    .replace(/vantage_outline program\/([^\s;,)]+)/g, (_m, scope: string) => `[program/${scope}](/program/${encodeURIComponent(scope)})`)
    .replace(/more: vantage_read runs\/([^\s;,)#]+)/g, (_m, scope: string) => `[runs](/runs/${encodeURIComponent(scope)})`);
}

export function programModel(id: string, text: string, part: string | undefined, links: KeyLinks): TextPageModel {
  const { front, md } = parts(text);
  const body = programLinks(md ?? text.split('\n').slice(1).join('\n'));
  return {
    ref: `program/${id}${part ? `#${part}` : ''}`,
    title: part ? (text.split('\n')[0] ?? '').replace(/^program\/[^:]+: /, '') : 'Program',
    facts: factsOf(front, (l) => !l.startsWith('link:')),
    ...(part ? { back: { href: `/program/${encodeURIComponent(id)}`, text: 'Back to the whole program' } } : {}),
    body: { html: bodyHtml('program', body, links) },
    editions: [],
  };
}
