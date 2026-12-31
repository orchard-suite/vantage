/**
 * The one line over the rows (VAN-5073): what the view picks by, what the
 * reader added, the way to add more, the sentence of what is in the list,
 * and how it is grouped and drawn. A phone keeps the view, the filter, the
 * display, and picking on it, in one line that scrolls, and says what the
 * reader added and the sentence under it.
 */
import type { MouseEvent, ReactNode } from 'react';
import { queryText } from '../../../../hub/src/tracking/query.ts';
import { chipsIn, viewNamed, type Chip } from '../../../../hub/src/web/orchestrate-filter.ts';
import { GROUP_WORD } from '../../../../hub/src/web/worklist-model.ts';
import { Icon } from '../../kit/icon.tsx';
import { useOz } from '../orchestrate-kit.tsx';
import { chipText, fieldOf, type Field } from './fields.ts';
import { useWorkList } from './kit.tsx';
import { addedText, ownChips, ownQuery, wordsIn } from './model.ts';
import { useSentence, useViewName } from './rail.tsx';

interface Said {
  readonly text: string;
  readonly field?: Field | undefined;
  /** What a press on its cross leaves of what the reader added. */
  readonly rest?: string;
}

/** The view's own chips, which stay, and the reader's, which come off. */
export function useChips(): { readonly own: readonly Said[]; readonly added: readonly Said[] } {
  const { p, v, today } = useOz();
  const say = (c: Chip): Said => ({ text: chipText(p, c, today), field: fieldOf(c) });
  const view = viewNamed(v.view);
  const { added } = v;
  if (!added) return { own: [], added: chipsIn(v.query).map((c) => ({ ...say(c), rest: '' })) };
  const words = wordsIn(v);
  const picks = queryText({ ...added, words: [] });
  return {
    own: view?.only ? [{ text: view.name, field: 'start' }] : ownChips(ownQuery(p, v.view)).map(say),
    added: [...(words ? [{ text: `Has “${words}”`, rest: picks }] : []), ...chipsIn(addedText(v)).filter((c) => c.field || !added.words.includes(c.value)).map((c) => ({ ...say(c), rest: c.rest }))],
  };
}

function Added({ list }: { readonly list: readonly Said[] }) {
  const { menu, narrow } = useWorkList();
  return list.map((c) => (
    <span key={c.text} className="wl-chip has">
      <button type="button" aria-haspopup="dialog" onClick={(e) => menu('filter', e.currentTarget, c.field ?? 'type')}>
        {c.text}
      </button>
      <button type="button" className="x" aria-label={`Take off ${c.text}`} onClick={() => narrow(c.rest ?? '')}>
        <Icon name="close" size={11} />
      </button>
    </span>
  ));
}

export function Bar({ start, picking, pick }: { /** Where to start, on Orchestrate: first of the controls at the right, and first of all on a phone. */ readonly start?: ReactNode; readonly picking: boolean; readonly pick: (on: boolean) => void }) {
  const { shape, phone, folded, menu, pop } = useWorkList();
  const { own, added } = useChips();
  const says = useSentence();
  const { v } = useOz();
  const name = useViewName();
  const opens = (id: 'views' | 'filter' | 'group' | 'display') => ({ type: 'button' as const, 'aria-haspopup': 'dialog' as const, 'aria-expanded': pop?.id === id, onClick: (e: MouseEvent<HTMLButtonElement>) => menu(id, e.currentTarget) });
  if (phone)
    return (
      <>
        <div className="wl-bar">
          {start}
          <button {...opens('views')} className="wl-b view">
            <span>{name}</span>
            <Icon name="chevron" size={12} />
          </button>
          <button {...opens('filter')} data-filter="" className="wl-b" aria-label={added.length ? `Filter, ${added.length} on` : 'Filter'}>
            <Icon name="filter" size={14} />
            {added.length || 'Filter'}
          </button>
          <button {...opens('display')} className="wl-b" aria-label="Display">
            <Icon name="sliders" size={15} />
          </button>
          <button type="button" className={`wl-b${picking ? ' on' : ''}`} aria-pressed={picking} onClick={() => pick(!picking)}>
            {picking ? 'Done' : 'Pick'}
          </button>
        </div>
        <div className="wl-say">
          <p aria-live="polite" {...(v.error ? { className: 'bad' } : {})}>
            {added.length ? <b>{`${added.map((c) => c.text.replace(/^Kind: /, '')).join(', ')}: `}</b> : null}
            {says}
          </p>
        </div>
      </>
    );
  return (
    <div className="wl-bar">
      {folded ? (
        <button {...opens('views')} className="wl-b">
          {name}
          <Icon name="chevron" size={11} />
        </button>
      ) : null}
      {own.map((c) => (
        <button key={c.text} type="button" className="wl-chip" aria-haspopup="dialog" onClick={(e) => menu('filter', e.currentTarget, c.field ?? 'start')}>
          {c.text}
        </button>
      ))}
      <Added list={added} />
      <button {...opens('filter')} data-filter="" className="wl-b">
        <Icon name="plus" size={13} />
        Filter
      </button>
      <p className={`wl-says${v.error ? ' bad' : ''}`} aria-live="polite">
        {says}
      </p>
      <span className="wl-right">
        {start}
        <button {...opens('group')} className="wl-b g">
          Group: {GROUP_WORD[shape.group].toLowerCase()}
          <Icon name="chevron" size={11} />
        </button>
        <button {...opens('display')} className="wl-b g">
          <Icon name="sliders" size={14} />
          Display
        </button>
      </span>
    </div>
  );
}
