/**
 * A written link, drawn by React with the marks every link wears
 * (link-marks.ts): where it goes before its words, and an arrow after them
 * when it leaves the hub, which opens a new tab.
 */
import { Children, type ComponentPropsWithRef, type ReactNode } from 'react';
import { siteIconPath } from '../../../hub/src/sites/paths.ts';
import { Icon } from './icon.tsx';
import { AWAY_ARROW, cutWords, linkPlace, OWN_MARKS, type LinkPlace } from './link-marks.ts';

/** `pending` draws a globe and asks for no icon yet: an answer still being written names sites the hub has not heard of. */
function Mark({ place, pending }: { readonly place: LinkPlace; readonly pending: boolean }) {
  if (place.kind === 'away') return pending ? <span className="lm-i lm-own" aria-hidden="true"><Icon name="globe" size={15} /></span> : <img className="lm-i" src={siteIconPath(place.host)} alt="" aria-hidden="true" decoding="async" />;
  const { line, fill } = OWN_MARKS[place.mark];
  return (
    <svg className="lm-i lm-own" viewBox="0 0 16 16" aria-hidden="true">
      <path d={line} />
      {fill ? <path className="lm-fill" d={fill} /> : null}
    </svg>
  );
}

const Arrow = () => (
  <svg className="lm-o" viewBox="0 0 10 10" aria-hidden="true">
    <path d={AWAY_ARROW} />
  </svg>
);

/** Words past the first and the last: a long one may break anywhere, so an address never widens a page, and a short one stays whole in a narrow column. */
const middleWords = (text: string): ReactNode => Array.from(text.matchAll(/\s+|\S+/g), ({ 0: word, index }) => (word.length <= 16 ? word : <span key={index} className="lm-w">{word}</span>));

/** A link's words between its marks: the first word keeps to the icon's line, and the last to the arrow's. */
export function MarkedWords({ place, pending = false, children }: { readonly place: LinkPlace; readonly pending?: boolean; readonly children: ReactNode }) {
  const mark = <Mark place={place} pending={pending} />;
  const arrow = place.kind === 'away' ? <Arrow /> : null;
  const nodes = Children.toArray(children);
  const [head, tail] = [nodes[0], nodes.at(-1)];
  if (nodes.length === 1 && typeof head === 'string') {
    const [first, middle, last] = cutWords(head);
    if (!last) return <span className="lm-n">{mark}{first}{arrow}</span>;
    return (
      <>
        <span className="lm-n">{mark}{first}</span>
        {middleWords(middle)}
        {arrow ? <span className="lm-n">{last}{arrow}</span> : last}
      </>
    );
  }
  const [first, middle, last] = typeof head === 'string' ? cutWords(head) : ['', '', ''];
  const end = typeof tail === 'string' && arrow ? cutWords(tail) : undefined;
  return (
    <>
      {typeof head === 'string' ? <><span className="lm-n">{mark}{first}</span>{middleWords(middle + last)}</> : <>{mark}{head}</>}
      {nodes.slice(1, -1)}
      {nodes.length < 2 ? arrow : end ? <>{end[2] ? end[0] + end[1] : ''}<span className="lm-n">{end[2] || end[0]}{arrow}</span></> : <>{tail}{arrow}</>}
    </>
  );
}

/** What an anchor to a place carries: a new tab, and its site's name for the hover card, only when it leaves. */
export const placeProps = (place: LinkPlace) => (place.kind === 'away' ? { href: place.href, target: '_blank', rel: 'noopener noreferrer', 'data-away': place.host } : { href: place.href });

/** A link in a page's own words, to any address; one that is not on the web is drawn plain. */
export function WebLink({ href, className, pending = false, children, ...props }: ComponentPropsWithRef<'a'> & { readonly href: string; readonly pending?: boolean }) {
  const place = linkPlace(href, location.origin);
  if (!place) return <a {...props} href={href} className={className}>{children}</a>;
  return (
    <a {...props} {...placeProps(place)} className={className ? `lm ${className}` : 'lm'}>
      <MarkedWords place={place} pending={pending}>{children}</MarkedWords>
    </a>
  );
}
