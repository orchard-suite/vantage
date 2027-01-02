/**
 * The words of one piece of work: what it is, its Done when, and the rest
 * of what was written, each a fold. Where the page is wide enough they
 * stand in two columns, its Done when beside the words, with every line
 * and why it exists open from the start.
 */
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { ItemModel } from '../../../hub/src/web/item-model.ts';
import { DoneWhen } from './item-done-when.tsx';

export type Section = Extract<ItemModel['body'], { readonly kind: 'work' }>['sections'][number];

/** The narrowest the words stand in two columns, as look-item-crossing.ts lays them out. */
const TWO = 940;

const isWhy = (s: Section): boolean => /^why\b/i.test(s.title);

interface WordsProps {
  readonly m: ItemModel;
  readonly lead: ReactNode;
  readonly sections: readonly Section[];
  /** Draws one section; `shown` opens it from the start. */
  readonly written: (s: Section, shown: boolean) => ReactNode;
}

export function Words({ m, lead, sections, written }: WordsProps) {
  const box = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState(false);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const look = (): void => setWide(el.clientWidth >= TWO);
    look();
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(look);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  return (
    <div className="cx-words" ref={box}>
      <div className={m.criteria ? 'cx-two' : 'cx-two alone'}>
        <div className="cx-lead">{lead}</div>
        {m.criteria ? <DoneWhen m={m} beside={wide} /> : null}
        <div className="cx-folds">
          {sections.map((s) => written(s, wide && isWhy(s)))}
        </div>
      </div>
    </div>
  );
}
