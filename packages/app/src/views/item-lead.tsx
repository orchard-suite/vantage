/**
 * What an item's page leads with (VAN-5044), as item-model.ts lays it out:
 * the line that names what it is part of, its parent first, with the
 * parent's state and its parts done; one fact of its side column; and the
 * go that started it.
 */
import { useState, type ReactNode } from 'react';
import type { ItemModel } from '../../../hub/src/web/item-model.ts';
import { Icon } from '../kit/icon.tsx';
import { Ring } from '../kit/marks.tsx';
import { Time } from '../kit/time.tsx';
import { whenText } from '../../../hub/src/day.ts';

type Of<K extends keyof ItemModel> = NonNullable<ItemModel[K]>;

/** One fact of the side column: its name, and what it says. */
export function Fact({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  return (
    <div className="ic-fact">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/**
 * What it is part of, above the title: the parent named as such, with its
 * state and its parts done, marked when its move is the reader's; the
 * steps above it fold into one quiet trail before it.
 */
export function ParentLine({ p }: { readonly p: Of<'partOf'> }) {
  const [open, setOpen] = useState(false);
  const up = p.parent;
  // A deep chain shows its top and the parent; the steps between open on a press.
  const hidden = p.above.length > 2 && !open ? p.above.slice(1) : [];
  const above = hidden.length ? [p.above[0]!] : p.above;
  return (
    <nav className="ic-up" aria-label="Part of">
      <span className="ic-up-l">Part of</span>
      {above.map((x, i) => (
        <span key={x.key} className="ic-up-step">
          <a href={x.url} title={`${x.key}, ${x.state.text}`}>
            {x.title}
          </a>
          {i === 0 && hidden.length ? (
            <button type="button" className="ic-up-more" onClick={() => setOpen(true)} aria-label={`Show the ${hidden.length} steps between`}>
              <Icon name="right" size={12} />
              {`${hidden.length} more`}
            </button>
          ) : null}
          <Icon name="right" size={12} />
        </span>
      ))}
      <a className={up.asks ? 'ic-parent asks' : 'ic-parent'} href={up.url}>
        <Ring cls={up.state.cls} />
        <span className="key">{up.key}</span>
        <span className="t">{up.title}</span>
        <span className="ic-up-st">
          {up.idle ? 'Nothing running' : up.state.text}
          {up.parts ? `, ${up.parts.done} of ${up.parts.total} ${up.parts.total === 1 ? 'part' : 'parts'} done` : ''}
        </span>
        {up.asks ? <span className="ic-up-ask">Waits on you</span> : null}
      </a>
    </nav>
  );
}

/**
 * Who started it, when, and in what words, and whose move it is now
 * (VAN-3211): the go that holds it, its own or one on an item above it,
 * which it then names.
 */
export function GoFact({ g }: { readonly g: Of<'go'> }) {
  return (
    <Fact label="Started">
      <span className="ic-go">
        {`By ${g.by}, `}
        <Time at={g.at}>{whenText(g.at)}</Time>
        {g.above ? (
          <>
            {', with '}
            <a href={g.above.url}>{`${g.above.key} (${g.above.title})`}</a>
          </>
        ) : null}
        {g.plan && !g.above ? (
          <>
            {', in '}
            <a href={g.plan.url}>{`${g.plan.key} (${g.plan.title})`}</a>
          </>
        ) : null}
      </span>
      {g.words ? <q className="ic-go-words">{g.words}</q> : null}
      <span className={g.stuck || g.move === 'person' || g.move === 'machine' ? 'ic-go-says warn' : 'ic-go-says'}>{g.says}</span>
    </Fact>
  );
}
