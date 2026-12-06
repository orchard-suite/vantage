// upstream: t3code markdown.mermaid@67bcb9f534a8b47e70216b15a085c615296f94b3
/**
 * A mermaid block drawn as a diagram. The renderer loads when the first
 * diagram is shown, and each kind of diagram loads its own part, so an
 * answer with one flowchart loads only the flowchart. A diagram that cannot
 * be drawn shows why, over its source. Its colors are the hub's tokens, so
 * it follows the theme without being drawn again. A label written between
 * `$$` marks is set as math by the typesetter the chat's formulas use.
 */
import DOMPurify from 'dompurify';
import type { DiagramType, MathResolver } from 'pele/lazy';
import { use, useState } from 'react';
import { Button } from '../ui/button.tsx';
import { serializeCodeBlockToMarkdown } from './clipboard-serialize.ts';
import { loadMath } from './math.tsx';

type Pele = typeof import('pele/lazy');
type PeleLoad = { readonly status: 'loaded'; readonly pele: Pele } | { readonly status: 'failed' };

let coreLoad: Promise<PeleLoad> | null = null;
// Each kind of diagram is its own chunk.
const diagramLoads = new Map<DiagramType, Promise<PeleLoad>>();

function loadCore(): Promise<PeleLoad> {
  coreLoad ??= import('pele/lazy').then(
    (pele): PeleLoad => ({ status: 'loaded', pele }),
    (): PeleLoad => ({ status: 'failed' }),
  );
  return coreLoad;
}

function loadDiagramType(pele: Pele, type: DiagramType): Promise<PeleLoad> {
  let load = diagramLoads.get(type);
  if (!load) {
    load = pele.load(type).then(
      (): PeleLoad => ({ status: 'loaded', pele }),
      (): PeleLoad => ({ status: 'failed' }),
    );
    diagramLoads.set(type, load);
  }
  return load;
}

function detectDiagramType(pele: Pele, source: string): DiagramType | null {
  try {
    return pele.detectType(source);
  } catch {
    return null;
  }
}

let labelMath: Promise<MathResolver | null> | null = null;

// The renderer has no typesetter, so a `$$...$$` label goes through the one the chat sets math with. It loads only for a diagram that holds math.
function loadLabelMath(): Promise<MathResolver | null> {
  labelMath ??= loadMath().then((load) => {
    if (load.status !== 'loaded') {
      labelMath = null;
      return null;
    }
    const set = new Map<string, ReturnType<MathResolver>>();
    let probe: HTMLDivElement | null = null;
    // The renderer asks on every layout, a resize among them.
    return (tex, size) => {
      const key = `${size}:${tex}`;
      if (set.has(key)) return set.get(key);
      let markup: ReturnType<MathResolver> = null;
      try {
        if (!probe) {
          // Off the page: a formula is measured here before the diagram is laid out around it.
          probe = document.createElement('div');
          probe.style.cssText = 'position:absolute;left:-9999px;visibility:hidden;display:inline-block;white-space:nowrap';
          document.body.append(probe);
        }
        probe.style.fontSize = `${size}px`;
        probe.innerHTML = load.typeset.labelMathml(tex);
        const expression = probe.querySelector('math');
        // The annotation repeats the TeX; the guard would keep its words in the label.
        expression?.querySelector('annotation')?.remove();
        if (expression) {
          const { width, height } = expression.getBoundingClientRect();
          markup = { html: expression.outerHTML, width, height };
        }
      } catch {
        // TeX the typesetter cannot set stays readable as its source.
      }
      set.set(key, markup);
      return markup;
    };
  });
  return labelMath;
}

// The MathML elements the typesetter writes, without annotation (taken out before the guard), semantics (only a wrapper, so what it holds is kept), and mglyph (a picture).
const MATHML_TAGS = new Set(['math', 'menclose', 'mfrac', 'mi', 'mlabeledtr', 'mn', 'mo', 'mover', 'mpadded', 'mphantom', 'mroot', 'mrow', 'mspace', 'msqrt', 'mstyle', 'msub', 'msubsup', 'msup', 'mtable', 'mtd', 'mtext', 'mtr', 'munder', 'munderover']);
// The attributes it sets on them. The guard's own lists already hold class, style, width, height, display, and xmlns.
const MATHML_ATTRIBUTES = new Set(['accent', 'accentunder', 'columnalign', 'columnlines', 'columnspacing', 'depth', 'displaystyle', 'fence', 'largeop', 'linebreak', 'linethickness', 'lspace', 'mathbackground', 'mathcolor', 'mathsize', 'mathvariant', 'maxsize', 'minsize', 'notation', 'rowlines', 'rowspacing', 'rspace', 'scriptlevel', 'separator', 'stretchy', 'voffset']);

let purifier: ReturnType<typeof DOMPurify> | null = null;

// An answer can quote a diagram from anywhere. The renderer escapes labels,
// and links and images are off, so this is a second guard against anything
// that could navigate, run script, or fetch from another site.
function sanitizeDiagramSvg(svg: string): Node {
  purifier ??= DOMPurify(window);
  const clean = purifier.sanitize(svg, {
    FORBID_ATTR: ['href', 'xlink:href', 'src', 'srcset'],
    FORBID_TAGS: ['a', 'image', 'foreignObject', 'style'],
    USE_PROFILES: { svg: true, svgFilters: true },
    RETURN_DOM_FRAGMENT: true,
  });
  // Nothing left of it draws nothing.
  return clean ?? document.createDocumentFragment();
}

// A math label sits in a `foreignObject`, inside an HTML `div`: the guard takes `math` only under an HTML parent, and checks the namespace of every element below it.
function sanitizeMathDiagramSvg(svg: string): Node {
  purifier ??= DOMPurify(window);
  const clean = purifier.sanitize(svg, {
    ADD_TAGS: ['foreignObject', ...MATHML_TAGS],
    ADD_ATTR: (attribute, tagName) => MATHML_TAGS.has(tagName) && MATHML_ATTRIBUTES.has(attribute),
    HTML_INTEGRATION_POINTS: { foreignobject: true },
    FORBID_ATTR: ['href', 'xlink:href', 'src', 'srcset'],
    FORBID_TAGS: ['a', 'img', 'image', 'script', 'style'],
    USE_PROFILES: { svg: true, svgFilters: true, html: true },
    RETURN_DOM_FRAGMENT: true,
  });
  return clean ?? document.createDocumentFragment();
}

// The renderer colors a diagram through these, which a picture on its own cannot inherit.
const PELE_COLOR_VARIABLES = ['--pele-bg', '--pele-fg', '--pele-muted', '--pele-line', '--pele-surface', '--pele-surface-alt', '--pele-border', '--pele-accent', '--pele-critical', ...Array.from({ length: 8 }, (_, index) => `--pele-series-${index + 1}`)];

let expandedImageUrl: string | null = null;

/** The diagram as a picture of its own, at an address the page's own policy lets it load. */
function diagramImageUrl(svg: SVGSVGElement): string {
  const element = svg.cloneNode(true) as SVGSVGElement;
  const computed = getComputedStyle(svg);
  for (const name of PELE_COLOR_VARIABLES) {
    const value = computed.getPropertyValue(name).trim();
    if (value) element.style.setProperty(name, value);
  }
  element.style.maxWidth = 'none';
  element.style.backgroundColor = getComputedStyle(document.body).backgroundColor;
  if (expandedImageUrl) URL.revokeObjectURL(expandedImageUrl);
  expandedImageUrl = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(element)], { type: 'image/svg+xml' }));
  return expandedImageUrl;
}

export function MermaidDiagram({
  source,
  onExpand,
}: {
  readonly source: string;
  /** Opens the diagram large. Without it the diagram is only a picture. */
  readonly onExpand?: ((imageUrl: string) => void) | undefined;
}) {
  const [, setAttempt] = useState(0);
  const [renderError, setRenderError] = useState<string | null>(null);
  const trimmedSource = source.trim();
  const core = use(loadCore());
  const type = core.status === 'loaded' ? detectDiagramType(core.pele, trimmedSource) : null;
  const load = core.status === 'loaded' && type ? use(loadDiagramType(core.pele, type)) : core;
  const math = trimmedSource.includes('$$') ? use(loadLabelMath()) : null;

  // Made again, and so mounted again, whenever the renderer, the typesetter, or the source changes.
  const mountDiagram = (container: HTMLSpanElement) => {
    if (load.status !== 'loaded') return;
    const mounted = load.pele.mount(container, trimmedSource, {
      links: false,
      images: false,
      zoom: false,
      // The author's direction is kept; a wide diagram scales down to fit instead of turning on its side.
      autoDirection: false,
      ...(math ? { math, sanitize: sanitizeMathDiagramSvg } : { sanitize: sanitizeDiagramSvg }),
      onRender: () => setRenderError(null),
      onError: (error) => setRenderError(error instanceof Error ? error.message : 'The diagram could not be drawn.'),
    });
    return () => mounted.destroy();
  };

  if (load.status === 'failed') {
    return (
      <DiagramError
        message="The diagram renderer failed to load."
        source={source}
        onRetry={() => {
          if (core.status === 'failed') coreLoad = null;
          if (type) diagramLoads.delete(type);
          setAttempt((attempt) => attempt + 1);
        }}
      />
    );
  }

  const drawing = <span ref={mountDiagram} className="flex w-full justify-center" />;
  return (
    <div className="chat-markdown-mermaid overflow-x-auto" data-markdown-mermaid="" data-markdown-copy={serializeCodeBlockToMarkdown(source, 'mermaid')}>
      {renderError ? <DiagramError message={renderError} source={source} /> : null}
      {onExpand ? (
        <button
          type="button"
          aria-label="Expand diagram"
          hidden={renderError !== null}
          className="block w-full cursor-zoom-in rounded-s border-0 bg-transparent p-0 focus-visible:shadow-ring focus-visible:outline-none"
          onClick={(event) => {
            const svg = event.currentTarget.querySelector('svg');
            if (svg) onExpand(diagramImageUrl(svg));
          }}
        >
          {drawing}
        </button>
      ) : (
        <div role="img" aria-label="Diagram" hidden={renderError !== null}>
          {drawing}
        </div>
      )}
    </div>
  );
}

function DiagramError({ message, source, onRetry }: { readonly message: string; readonly source: string; readonly onRetry?: () => void }) {
  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <p className="m-0 text-xs text-bad-ink">Unable to draw diagram: {message}</p>
        {onRetry ? (
          <Button type="button" variant="ghost" size="xs" onClick={onRetry}>
            Retry
          </Button>
        ) : null}
      </div>
      <pre data-thread-find-ignore="" className="mt-2 mb-0 overflow-auto whitespace-pre-wrap font-mono text-xs">
        {source}
      </pre>
    </div>
  );
}
