// upstream: t3code markdown.render@04b3b6b2b9f200239a4b6a443add5031b71d4613
/**
 * Sets a formula in type. This is the one module that holds the typesetter,
 * its styles, and its fonts, so a page loads them only when it shows its
 * first formula. A formula comes from anywhere an answer quotes, so the
 * typesetter runs with every command that writes a link, a picture, or an
 * attribute switched off, and what it draws passes the same guard a diagram
 * does before it reaches the page.
 */
import DOMPurify from 'dompurify';
import katex, { type KatexOptions } from 'katex';
import 'katex/dist/katex.min.css';

/** The limits on size and expansion keep one formula from filling the page or holding the tab. A command that is switched off is drawn as its name, in the color of a fault. */
const OPTIONS: KatexOptions = { throwOnError: true, trust: false, strict: 'ignore', maxSize: 20, maxExpand: 1000, errorColor: 'var(--bad-ink)' };

let purifier: ReturnType<typeof DOMPurify> | null = null;

/** The formula as HTML to draw, with its MathML for a screen reader; `null` for TeX the typesetter cannot set. */
export function formulaHtml(tex: string, display: boolean): string | null {
  try {
    purifier ??= DOMPurify(window);
    return purifier.sanitize(katex.renderToString(tex, { ...OPTIONS, displayMode: display }), {
      USE_PROFILES: { html: true, svg: true, mathMl: true },
      // The formula's MathML keeps its source in an annotation.
      ADD_TAGS: ['semantics', 'annotation'],
      FORBID_ATTR: ['href', 'xlink:href', 'src', 'srcset'],
      FORBID_TAGS: ['a', 'img', 'image', 'foreignObject', 'style'],
    });
  } catch {
    return null;
  }
}

/** A diagram label's formula as MathML alone, which needs no styles. Throws on TeX the typesetter cannot set. */
export function labelMathml(tex: string): string {
  return katex.renderToString(tex, { ...OPTIONS, displayMode: true, output: 'mathml' });
}
