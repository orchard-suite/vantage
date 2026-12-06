// upstream: t3code markdown.links@67bcb9f534a8b47e70216b15a085c615296f94b3
/**
 * The inside of a link that opens outside the hub: a globe, then the link's
 * words. The globe stays on the line with the first letters, and a long
 * word may break anywhere so an address never widens the answer.
 */
import { Children, type ReactNode } from 'react';
import { GlobeIcon } from '../ui/icons.tsx';

// Inline-level and selectable: triple-click selection stops at block-level and select-none boxes.
const MARKDOWN_LINK_ICON_CLASS_NAME = 'inline-block size-[14px] [vertical-align:-0.125em]';

function MarkdownLinkIcon() {
  return (
    <span className="ms-[0.25em] me-[0.2em]" aria-hidden>
      <GlobeIcon className={MARKDOWN_LINK_ICON_CLASS_NAME} />
    </span>
  );
}

function leadingExternalLinkTextLength(text: string): number {
  const protocol = /^(?:https?:\/\/)/i.exec(text)?.[0];
  if (protocol) return protocol.length;
  // A whole code point, so a surrogate pair is not split across elements.
  return Array.from(text.slice(0, 2))[0]?.length ?? 0;
}

// Keep short labels such as PR numbers intact in narrow table columns.
function breakableExternalLinkText(text: string): ReactNode[] {
  return Array.from(text.matchAll(/\s+|\S+/g), ({ 0: word, index: start }) =>
    word.length <= 16 ? (
      word
    ) : (
      <span key={start} className="[overflow-wrap:anywhere]">
        {word}
      </span>
    ),
  );
}

export function MarkdownExternalLinkContent({ plainText, children }: { readonly plainText: string | null; readonly children: ReactNode }) {
  if (plainText) {
    const leadingLength = leadingExternalLinkTextLength(plainText);
    return (
      <>
        <span className="whitespace-nowrap">
          <MarkdownLinkIcon />
          {plainText.slice(0, leadingLength)}
        </span>
        {breakableExternalLinkText(plainText.slice(leadingLength))}
      </>
    );
  }

  const childNodes = Children.toArray(children);
  const firstChild = childNodes[0];

  if (typeof firstChild === 'string' && firstChild.length > 0) {
    const leadingLength = leadingExternalLinkTextLength(firstChild);
    return (
      <>
        <span className="whitespace-nowrap">
          <MarkdownLinkIcon />
          {firstChild.slice(0, leadingLength)}
        </span>
        {breakableExternalLinkText(firstChild.slice(leadingLength))}
        {childNodes.slice(1)}
      </>
    );
  }

  return (
    <>
      <span className="[overflow-wrap:anywhere]">
        <MarkdownLinkIcon />
        {firstChild}
      </span>
      {childNodes.slice(1)}
    </>
  );
}
