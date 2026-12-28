/** Two pictures of a screen side by side, one alone at half the width, and a phone's at its own width. */
import { useState, type ReactNode } from 'react';
import type { ReviewPicture } from '../../../hub/src/review/contract.ts';

/** Told, once a picture loads, whether it is taller than wide, as a phone's is. */
export type Tall = (tall: boolean) => void;

export function Pair({ children, alone }: { readonly children: (tall: Tall) => ReactNode; readonly alone?: boolean | undefined }) {
  const [tall, setTall] = useState(false);
  return <div className={`rq-pair${tall ? ' rq-tall' : alone ? ' one' : ''}`}>{children(setTall)}</div>;
}

/** One picture under its word, with whatever is drawn over it. */
export function Shown({ label, p, tall, children }: { readonly label: string; readonly p: ReviewPicture; readonly tall?: Tall | undefined; readonly children?: ReactNode }) {
  return (
    <figure className="rq-p">
      <figcaption>
        <b>{label}</b>
      </figcaption>
      <span className="rq-i">
        <img src={p.src} alt={`${p.screen}, ${label.toLowerCase()}`} onLoad={(e) => tall?.(e.currentTarget.naturalHeight > e.currentTarget.naturalWidth)} />
        {children}
      </span>
    </figure>
  );
}
