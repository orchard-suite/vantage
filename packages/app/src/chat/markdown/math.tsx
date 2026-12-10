// upstream: t3code markdown.render@04b3b6b2b9f200239a4b6a443add5031b71d4613
/**
 * A formula in an answer, drawn as math. The typesetter loads when the first
 * formula is shown; until then, and for TeX it cannot set, the formula reads
 * as its source. The element keeps the source beside the drawing, so a copy
 * of any part of a formula copies the whole of it.
 */
import { Suspense, use, type ComponentProps } from 'react';
import { mathSource } from './math.logic.ts';

type Typesetter = typeof import('./math-typeset.ts');
export type MathLoad = { readonly status: 'loaded'; readonly typeset: Typesetter } | { readonly status: 'failed' };

let mathLoad: Promise<MathLoad> | null = null;

/** The typesetter, loaded once. A load that failed is tried again by the next formula drawn. */
export function loadMath(): Promise<MathLoad> {
  mathLoad ??= import('./math-typeset.ts').then(
    (typeset): MathLoad => ({ status: 'loaded', typeset }),
    (): MathLoad => {
      mathLoad = null;
      return { status: 'failed' };
    },
  );
  return mathLoad;
}

// A formula is set once: an answer is drawn again on every move through the conversation.
const MAX_SET = 500;
const set = new Map<string, string | null>();

function formulaHtml(typeset: Typesetter, tex: string, display: boolean): string | null {
  const key = `${display ? 'd' : 'i'}${tex}`;
  const known = set.get(key);
  if (known !== undefined) return known;
  const html = typeset.formulaHtml(tex, display);
  if (set.size >= MAX_SET) set.clear();
  set.set(key, html);
  return html;
}

type SpanProps = ComponentProps<'span'>;

/** The formula as it is written, marks and all. */
function MathAsSource({ tex, display, ...props }: SpanProps & { readonly tex: string; readonly display: boolean }) {
  return (
    <span {...props} data-markdown-math-source="">
      {mathSource(tex, display).trim()}
    </span>
  );
}

function MathDrawn({ tex, display, ...props }: SpanProps & { readonly tex: string; readonly display: boolean }) {
  const load = use(loadMath());
  const html = load.status === 'loaded' ? formulaHtml(load.typeset, tex, display) : null;
  if (html === null) return <MathAsSource {...props} tex={tex} display={display} />;
  return <span {...props} dangerouslySetInnerHTML={{ __html: html }} />;
}

export function MarkdownMath({ tex, display, ...props }: SpanProps & { readonly tex: string; readonly display: boolean }) {
  return (
    <Suspense fallback={<MathAsSource {...props} tex={tex} display={display} />}>
      <MathDrawn {...props} tex={tex} display={display} />
    </Suspense>
  );
}
