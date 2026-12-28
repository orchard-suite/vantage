// upstream: t3code apps/web/src/components/chat/MarkdownDetails.tsx@2b60931f05267b572f8c5b1dd03919de67ba588d
/** A section of an answer that folds, written as `<details>`: a press on its summary opens it, and find opens it on a match inside. */
import { Children, isValidElement, use, useState, type ComponentProps, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { findRevealRef, MarkdownFindContext } from '../find/markdown-find-context.ts';
import { ChevronRightIcon } from '../ui/icons.tsx';
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '../ui/small.tsx';

const focusOnMount = (element: HTMLElement | null) => {
  if (element && element.ownerDocument.activeElement === element.ownerDocument.body) element.focus();
};

const armMode = (target: HTMLElement) => (target.ownerDocument.activeElement === target ? 'focus' : 'hover');

const TRIGGER = 'flex w-full cursor-pointer items-center gap-2 py-2 text-start font-medium text-ink';
const CHEVRON = 'size-3.5 shrink-0 text-muted transition-transform duration-(--d-2)';

export function MarkdownDetails({ children, open = false, dir }: Pick<ComponentProps<'details'>, 'children' | 'open' | 'dir'>) {
  const [isOpen, setIsOpen] = useState(open);
  const [armed, setArmed] = useState<'hover' | 'focus' | null>(null);
  const searching = use(MarkdownFindContext);
  // Base UI listens for `beforematch` only on a panel mounted at its first render; a closed panel mounts later, when find starts, so listen here.
  const revealRef = findRevealRef(() => setIsOpen(true));
  const childNodes = Children.toArray(children);
  const summaryIndex = childNodes.findIndex((child) => isValidElement(child) && child.type === 'summary');
  const summaryNode = summaryIndex >= 0 ? childNodes[summaryIndex] : null;
  const summary = isValidElement<{ children?: ReactNode }>(summaryNode) && summaryNode.props.children ? summaryNode.props.children : 'Details';
  const content = childNodes.filter((_, index) => index !== summaryIndex);

  // Most stay closed: Base UI mounts on hover or focus, before the first press.
  if (!armed && !isOpen && !searching) {
    return (
      <div className="my-2 border-y border-line" dir={dir}>
        <div data-slot="collapsible" data-markdown-details="" data-markdown-details-open="false">
          <button
            type="button"
            aria-expanded="false"
            className={TRIGGER}
            data-slot="collapsible-trigger"
            data-markdown-details-summary=""
            // At once, so the pointer's next events reach Base UI's trigger.
            onPointerEnter={(event) => {
              const mode = armMode(event.currentTarget);
              flushSync(() => setArmed(mode));
            }}
            // A swap between press and release would drop the click, so only focus from the keyboard arms.
            onFocus={(event) => {
              if (event.currentTarget.matches(':focus-visible')) flushSync(() => setArmed('focus'));
            }}
            onClick={(event) => {
              setArmed(armMode(event.currentTarget));
              setIsOpen(true);
            }}
          >
            <ChevronRightIcon className={`${CHEVRON} [&:dir(rtl)]:rotate-180`} aria-hidden />
            <span>{summary}</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="my-2 border-y border-line" dir={dir}>
      <Collapsible
        open={isOpen}
        onOpenChange={(next) => {
          setArmed((current) => current ?? 'hover');
          setIsOpen(next);
        }}
        data-markdown-details=""
        data-markdown-details-open={isOpen ? 'true' : 'false'}
      >
        <CollapsibleTrigger
          className={`group/details-summary ${TRIGGER}`}
          data-markdown-details-summary=""
          // The swap replaced a button that held focus.
          ref={armed === 'focus' ? focusOnMount : undefined}
        >
          <ChevronRightIcon className={`${CHEVRON} [&:dir(rtl)]:group-not-data-panel-open/details-summary:rotate-180 group-data-panel-open/details-summary:rotate-90`} aria-hidden />
          <span>{summary}</span>
        </CollapsibleTrigger>
        <CollapsiblePanel ref={revealRef} hiddenUntilFound={searching}>
          <div className="pb-3 ps-5.5" data-markdown-details-content="">
            {content}
          </div>
        </CollapsiblePanel>
      </Collapsible>
    </div>
  );
}
