// upstream: t3code markdown.mermaid@67bcb9f534a8b47e70216b15a085c615296f94b3
/**
 * A fence of mermaid: its diagram, or its source at the press of a button.
 * A fence still streaming shows its source, since half a diagram is no
 * diagram. A diagram that fails to draw falls back to the source in color.
 */
import { Suspense, useState, type ReactNode } from 'react';
import { Button } from '../ui/button.tsx';
import { CodeIcon, DiagramIcon } from '../ui/icons.tsx';
import { RenderErrorBoundary } from '../ui/render-error-boundary.tsx';
import { SharedTooltipTrigger } from '../ui/shared-tooltip.tsx';
import { MarkdownCodeBlock } from './code-block.tsx';
import { MermaidDiagram } from './mermaid-diagram.tsx';

export function MarkdownMermaidCodeBlock({
  code,
  fenceTitle,
  isStreaming,
  onExpand,
  children,
}: {
  readonly code: string;
  readonly fenceTitle: string | null;
  readonly isStreaming: boolean;
  readonly onExpand?: ((imageUrl: string) => void) | undefined;
  /** The source in color. */
  readonly children: ReactNode;
}) {
  const [showCode, setShowCode] = useState(false);
  const showDiagram = !showCode && !isStreaming && code.trim().length > 0;
  const toggleLabel = showCode ? 'Show diagram' : 'Show code';
  return (
    <MarkdownCodeBlock
      code={code}
      language="mermaid"
      fenceTitle={fenceTitle}
      canWrap={!showDiagram}
      diagram={showDiagram}
      viewToggle={
        isStreaming ? null : (
          <SharedTooltipTrigger label={toggleLabel} render={<Button type="button" variant="ghost-muted" size="icon-xs" onClick={() => setShowCode((value) => !value)} aria-label={toggleLabel} />}>
            {showCode ? <DiagramIcon className="size-3" /> : <CodeIcon className="size-3" />}
          </SharedTooltipTrigger>
        )
      }
    >
      {showDiagram ? (
        <RenderErrorBoundary resetKeys={[code]} fallback={children}>
          <Suspense
            fallback={
              <pre className="invisible" aria-hidden>
                {code}
              </pre>
            }
          >
            <MermaidDiagram source={code} onExpand={onExpand} />
          </Suspense>
        </RenderErrorBoundary>
      ) : (
        children
      )}
    </MarkdownCodeBlock>
  );
}
