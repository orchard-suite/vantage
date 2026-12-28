/**
 * Recent on the rail (VAN-5075 point 4): what the reader opened last,
 * newest first. The hub keeps the list; a page that is one thing carries
 * itself, and the rail moves it to the top at once, with no second copy.
 */
import { useEffect, useRef, useState, type RefObject } from 'react';
import { RECENT_KEPT, type RecentThing } from '../../../hub/src/web/recent-model.ts';
import { updatedLabel } from '../../../hub/src/day.ts';
import { familyFor } from '../../../render/src/kit.ts';
import { FileMark } from '../kit/file-marks.tsx';
import { Icon, type IconName } from '../kit/icon.tsx';
import { FORM_ICON } from './spaces.tsx';
import { RailTip } from './rail-tip.tsx';

const same = (a: RecentThing, b: RecentThing): boolean => a.kind === b.kind && a.id === b.id;

/** The list with `opened` on top: a thing already in it moves up, and the list keeps its cap. */
export function bump(list: readonly RecentThing[], opened: RecentThing): RecentThing[] {
  return [opened, ...list.filter((t) => !same(t, opened))].slice(0, RECENT_KEPT);
}

/** The reader's Recent: the hub's list, with each thing opened since moved to the top. */
export function useRecent(kept: readonly RecentThing[], opened: RecentThing | undefined): readonly RecentThing[] {
  const [list, setList] = useState(kept);
  useEffect(() => setList(kept), [kept]);
  useEffect(() => {
    if (opened) setList((l) => bump(l, opened));
  }, [opened?.kind, opened?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  return list;
}

/** Marks a scrolling box whose end is out of sight, so its foot fades. */
export function useMoreBelow<T extends HTMLElement>(): RefObject<T | null> {
  const box = useRef<T>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const mark = (): void => {
      el.toggleAttribute('data-more', el.scrollTop + el.clientHeight < el.scrollHeight - 1);
    };
    mark();
    const seen = new ResizeObserver(mark);
    seen.observe(el);
    for (const child of el.children) seen.observe(child);
    el.addEventListener('scroll', mark, { passive: true });
    return () => {
      seen.disconnect();
      el.removeEventListener('scroll', mark);
    };
  });
  return box;
}

const KIND_WORD = { item: 'Work item', record: 'Record', doc: 'Document', file: 'Your file' } as const;

function iconOf(t: RecentThing): IconName {
  if (t.kind === 'item') return 'board';
  if (t.kind === 'record') return 'record';
  return FORM_ICON[t.form ?? 'diagram'];
}

/** A key or a citation as it stands; a document's name by its first word. */
const shortOf = (t: RecentThing): string => (t.kind === 'doc' || t.kind === 'file' ? (t.label.split(/\s+/)[0] ?? t.label) : t.label);

export function Recent({ things, path, spaceName }: { readonly things: readonly RecentThing[]; readonly path: string; readonly spaceName: (slug: string) => string }) {
  const box = useMoreBelow<HTMLDivElement>();
  if (!things.length) return <div className="rail-rest" />;
  return (
    <section className="rail-recent" aria-label="Recent">
      <h2 className="rail-caps">Recent</h2>
      <div className="rail-scroll" ref={box}>
        {things.map((t) => (
          <RailTip
            key={`${t.kind}:${t.id}`}
            label={
              <span className="rv-tip">
                <b>{t.title}</b>
                <span>
                  {KIND_WORD[t.kind]}
                  {t.space === undefined ? '' : ` in ${spaceName(t.space)}`}, {updatedLabel(new Date(t.at)).replace(/^Updated /, 'opened ')}
                </span>
              </span>
            }
            render={<a className="rv" href={t.href} aria-label={`${t.label}: ${t.title}`} {...(t.href === path ? { 'aria-current': 'page' as const } : {})} />}
          >
            <span className="rv-g">
              {t.kind === 'file' ? <FileMark name={t.title} size={20} /> : <Icon name={iconOf(t)} size={14} />}
              {t.space === undefined ? null : <span className={`rv-dot fam-${familyFor(t.space)}`} />}
            </span>
            <span className={t.kind === 'doc' || t.kind === 'file' ? 'rv-l' : 'rv-l rv-key'}>{shortOf(t)}</span>
          </RailTip>
        ))}
      </div>
    </section>
  );
}
