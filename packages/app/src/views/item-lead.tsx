/**
 * What an item's page leads with (VAN-5044), as item-model.ts lays it out:
 * the line that names what it is part of, with how much of that is done; one fact of its side column; and the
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
 * What it is part of, under the title, on one line: the parent by name,
 * how much of it is done, and a mark when its move is the reader's. The
 * steps above the parent open on a press.
 */
export function ParentLine({ p }: { readonly p: Of<'partOf'> }) {
  const [open, setOpen] = useState(false);
  const up = p.parent;
  return (
    <nav className={open ? 'ic-up open' : 'ic-up'} aria-label="Part of">
      <span>Part of</span>
      {open
        ? p.above.map((x) => (
            <span key={x.key} className="ic-up-step">
              <a href={x.url} title={`${x.key}, ${x.state.text}`}>
                {x.title}
              </a>
              <Icon name="right" size={12} />
            </span>
          ))
        : null}
      <a className="ic-parent" href={up.url} title={`${up.key}, ${up.idle ? 'nothing running' : up.state.text}`}>
        <Ring cls={up.state.cls} />
        <span className="t">{up.title}</span>
      </a>
      {up.parts ? <span className="ic-up-st">{`${up.parts.done} of ${up.parts.total} done`}</span> : null}
      {up.asks ? <span className="ic-up-ask">Waits on you</span> : null}
      {p.above.length && !open ? (
        <button type="button" className="ic-up-more" onClick={() => setOpen(true)} aria-label="Show what that is part of">
          <Icon name="more" size={14} />
        </button>
      ) : null}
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
