/**
 * The dock's one line while any page holds comments not sent (VAN-5068
 * point 9): how many, on how many pages. It opens a list, and each row goes
 * back to its page, where the marks are drawn.
 */
import { useState } from 'react';
import { Icon } from '../../kit/icon.tsx';
import { useDraftPages } from './model.ts';

export function NotSent() {
  const pages = useDraftPages();
  const [open, setOpen] = useState(false);
  if (!pages.length) return null;
  const n = pages.reduce((sum, p) => sum + p.count, 0);
  return (
    <div className="sdock-notsent">
      <button type="button" className="sdock-notsent-line" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <Icon name="pen" size={13} />
        <span>
          {n} {n === 1 ? 'comment' : 'comments'} not sent, on {pages.length} {pages.length === 1 ? 'page' : 'pages'}
        </span>
        <Icon name="chevron" size={12} />
      </button>
      {open ? (
        <ul className="sdock-notsent-list">
          {pages.map((p) => (
            <li key={p.page}>
              <a href={p.page}>
                <span className="t">{p.title || p.page}</span>
                <span className="n">{p.count}</span>
              </a>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
