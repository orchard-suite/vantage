/**
 * The list engine's row views: List (sections by group, a row per thing,
 * its properties at the right) and Table (a column per property). Every row
 * opens in the peek, but one the reader may not open; a row a person may order drags to
 * its place. A list is one grid: every group and row shares its columns
 * (look.ts), so a property lines up down the whole list and its width is
 * its widest value. At sizes M and L, and in a narrow list, a row's
 * properties fold under its title; L adds the labels on a third line.
 */
import { useId, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent } from 'react';
import type { Group, GroupCard, GroupChip, ListRow, RowFlag } from '../../../../hub/src/web/list/model.ts';
import { grouped } from '../../../../hub/src/web/list/model.ts';
import { Icon } from '../../kit/icon.tsx';
import { useDismiss } from '../../kit/controls.tsx';
import { dock } from '../../frame/dock-store.ts';
import { rowKeyAct, useList } from './acts.tsx';
import { CellView, MarkView, RowKey, RowMark, SubLine } from './cells.tsx';

/** What a row carries for the peek: a click or Enter opens it there; a link, a button, or a box inside keeps its own act. */
export function usePeekRow(r: ListRow) {
  const l = useList();
  if (r.closed) return { 'data-key': r.key };
  return {
    tabIndex: 0,
    'data-peek': r.href,
    'data-key': r.key,
    ...(l.peek === r.href ? { 'aria-current': 'true' as const } : {}),
    onClick: (e: MouseEvent) => {
      if ((e.target as HTMLElement).closest('a,button,input,label')) return;
      e.preventDefault();
      l.open(r.href);
    },
    onKeyDown: (e: KeyboardEvent) => {
      const act = e.target === e.currentTarget && !e.metaKey && !e.ctrlKey && !e.altKey ? rowKeyAct(l, r, e.key) : null;
      if (act) {
        e.preventDefault();
        e.stopPropagation();
        return act();
      }
      if ((e.key !== 'Enter' && e.key !== ' ') || e.target !== e.currentTarget || l.peek === r.href) return;
      e.preventDefault();
      e.stopPropagation();
      l.open(r.href);
    },
  };
}

export function PickBox({ r }: { readonly r: ListRow }) {
  const l = useList();
  if (r.unpicked) return null;
  return <input className="wb-pick" type="checkbox" checked={l.picked.has(r.key)} onChange={(e) => l.pick(r.key, e.target.checked)} aria-label={`Select ${r.key}`} />;
}

/** What an item is, in a word: an epic, a story, a bug (VAN-3211). */
const TypeChip = ({ t }: { readonly t: NonNullable<ListRow['type']> }) => <span className={`ls-ty ${t.tone}`}>{t.text}</span>;

/** The one thing about an item that changes what a person does with it. */
const FlagChip = ({ f }: { readonly f: RowFlag }) => (
  <span className={`ls-fl ${f.kind}`} {...(f.title ? { title: f.title } : {})}>
    {f.text}
  </span>
);

/** The properties a row shows: the display's, less those the query already fixes. */
const shownProps = (props: readonly string[], fixed: readonly string[] | undefined): readonly string[] => (fixed?.length ? props.filter((p) => !fixed.includes(p)) : props);

/** One row of a list. */
/** The prop a list row keeps at its end at every width: what a person does next about it (VAN-5084). */
const END = 'next';

export function Row({ r, group }: { readonly r: ListRow; readonly group?: Group }) {
  const l = useList();
  const { className, ...drag } = l.row(r, group);
  return (
    <div className={`ls-row${r.quiet ? ' quiet' : ''}${className}`} role="listitem" {...usePeekRow(r)} {...drag}>
      {l.src.pick ? (
        <span className="ls-pick">
          <PickBox r={r} />
        </span>
      ) : null}
      <span className="ls-mark">
        <RowMark r={r} />
      </span>
      <span className="ls-kt">
        <span className="ls-key">
          <RowKey r={r} />
        </span>
        <span className="ls-type">{r.type ? <TypeChip t={r.type} /> : null}</span>
      </span>
      <span className="ls-title">
        <span className="ls-t">{r.title}</span>
        {r.note ? <span className="ls-sub keep">{r.note}</span> : null}
        {r.sub ? <SubLine s={r.sub} /> : null}
      </span>
      <span className="ls-props">
        <span className="ls-kp">
          <RowKey r={r} />
          {r.type ? <TypeChip t={r.type} /> : null}
        </span>
        {/* The flag keeps its cell when empty, so a property never flows into its column. */}
        <span className="ls-flag">{r.flag ? <FlagChip f={r.flag} /> : null}</span>
        {shownProps(l.d.props, l.src.fixed).filter((p) => p !== END).map((p) => {
          // A two-line row has room for a holder's name; a one-line row shows only the face.
          const c = (l.d.density === 'compact' ? r.brief?.[p] : r.cells[p]) ?? r.cells[p];
          return (
            <span key={p} className="ls-p" data-p={p}>
              {c ? <CellView c={c} /> : null}
            </span>
          );
        })}
      </span>
      {l.d.props.includes(END) ? (
        <span className="ls-p ls-end" data-p={END}>
          {r.cells[END] ? <CellView c={r.cells[END]} /> : null}
        </span>
      ) : null}
      {l.d.density === 'roomy' ? <Labels r={r} shown={l.d.props} /> : null}
    </div>
  );
}

/** L's third line: the item's labels and its parent, those the row does not show already. */
function Labels({ r, shown }: { readonly r: ListRow; readonly shown: readonly string[] }) {
  const cells = Object.entries(r.cells).filter(([p]) => (p.startsWith('l-') || p === 'parent') && !shown.includes(p));
  return cells.length ? (
    <span className="ls-labels">
      {cells.map(([p, c]) => (
        <CellView key={p} c={c} />
      ))}
    </span>
  ) : null;
}

/** A box that picks every row a group shows, or drops them all; half marked while only some are picked. */
function GroupPick({ g, keys }: { readonly g: Group; readonly keys: readonly string[] }) {
  const l = useList();
  const on = keys.filter((k) => l.picked.has(k)).length;
  return (
    <input
      className="wb-pick"
      type="checkbox"
      checked={on > 0 && on === keys.length}
      ref={(el) => {
        if (el) el.indeterminate = on > 0 && on < keys.length;
      }}
      onChange={(e) => keys.forEach((k) => l.pick(k, e.target.checked))}
      aria-label={`Select the items shown under ${g.text}`}
    />
  );
}

const Chip = ({ c }: { readonly c: GroupChip }) => <span className={`pill${c.tone ? ` ${c.tone}` : ''}`}>{c.text}</span>;

/** The card a group's head opens: what the catalog says of the thing the group stands for, beside what the list holds of it (VAN-3211). */
function CardBody({ c, id }: { readonly c: GroupCard; readonly id: string }) {
  return (
    <span className="pop ls-card open" id={id} role="dialog" aria-label={c.title}>
      <span className="ls-card-t">
        {c.label ? <span className="ls-lbl">{c.label}</span> : null}
        <b>{c.title}</b>
        {c.chip ? <Chip c={c.chip} /> : null}
        {c.aside ? <span className="ls-ga muted">{c.aside}</span> : null}
      </span>
      <span className="ls-kv">
        {c.facts.map((f) => (
          <span key={f.k} className="ls-kv-r">
            <span className="muted">{f.k}</span>
            <span className={f.mono ? 'mono' : undefined}>
              {f.chips?.length ? (
                <span className="ls-srf">
                  {f.chips.map((x) => (
                    <i key={x}>{x}</i>
                  ))}
                  {f.v ? <span className="muted">{f.v}</span> : null}
                </span>
              ) : (
                f.v
              )}
            </span>
          </span>
        ))}
      </span>
      {c.source || c.href ? (
        <span className="ls-src">
          {c.source ? <span>{c.source}</span> : null}
          {c.href ? (
            <a className="btn sm" href={c.href} target="_blank" rel="noreferrer">
              {c.hrefText ?? 'Open'}
              <Icon name="open" size={12} />
            </a>
          ) : null}
        </span>
      ) : null}
    </span>
  );
}

/** A group's name; where the group carries a card, the name opens it. */
function GroupName({ g }: { readonly g: Group }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const at = useRef<HTMLSpanElement>(null);
  useDismiss(open, () => setOpen(false), at);
  if (!g.card) return <b className={g.tone === 'you' ? 'you' : undefined}>{g.text}</b>;
  return (
    <span className="pop-at ls-gn" ref={at}>
      <button type="button" className="ls-gb" aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen(!open)}>
        <b>{g.text}</b>
      </button>
      {open ? <CardBody c={g.card} id={id} /> : null}
    </span>
  );
}

/** The heading a run of groups sits under, drawn once above the first of them: a domain over its features. */
function UnderHead({ u }: { readonly u: NonNullable<Group['under']> }) {
  return (
    <div className="ls-gu">
      {u.label ? <span className="ls-lbl leaf">{u.label}</span> : null}
      <b>{u.text}</b>
      {u.count !== undefined ? <span className="n">{u.count}</span> : null}
      {u.note ? <span className="muted">{u.note}</span> : null}
    </div>
  );
}

/** A group's head: its name, how many, a note, and, where the group says one, its sentence, each name in it a link. Where rows can be picked, a box picks the whole group. */
export function GroupHead({ g, shown, inline, keys, fold }: { readonly g: Group; readonly shown: number; readonly inline?: boolean; readonly keys?: readonly string[]; /** A folded group of a list: whether it is open, and the press that opens or shuts it. */ readonly fold?: { readonly open: boolean; readonly press: () => void } }) {
  const l = useList();
  const n = g.count ?? shown;
  const shut = fold && !fold.open;
  const body = (
    <>
      {keys?.length && l.src.pick && !shut ? <GroupPick g={g} keys={keys} /> : null}
      {g.mark ? <MarkView m={g.mark} /> : null}
      {g.label ? <span className="ls-lbl">{g.label}</span> : null}
      {g.pill ? (
        <span className={`nw-pill ${g.pill}`}>
          <i aria-hidden="true" />
          {g.text}
        </span>
      ) : (
        <GroupName g={g} />
      )}
      {g.chip ? <Chip c={g.chip} /> : null}
      {g.say || g.bare ? null : <span className="n">{n}</span>}
      {n > shown && !shut ? <span className="muted">{shown} shown</span> : null}
      {shut ? <span className="muted">Folded. Press to open.</span> : g.note ? <span className="muted">{g.note}</span> : null}
      {g.aside ? <span className="ls-ga">{g.aside}</span> : null}
      {g.open ? (
        <a className="ls-go" href={g.open.href}>
          {g.open.text}
        </a>
      ) : null}
    </>
  );
  if (inline) return <span className="ls-gh">{body}</span>;
  if (fold)
    return (
      <div className="ls-gh">
        {shut ? (
          <button type="button" className="ls-gt ls-fold" aria-expanded={false} onClick={fold.press}>
            {body}
          </button>
        ) : (
          <span className="ls-gt">
            {body}
            <button type="button" className="btn sm ghost ls-shut" aria-expanded onClick={fold.press}>
              Fold
            </button>
          </span>
        )}
      </div>
    );
  return (
    <div className={`ls-gh${g.say ? ' said' : ''}${g.under ? ' sub' : ''}`}>
      <span className="ls-gt">{body}</span>
      {g.say ? (
        <p className="ls-say-d">
          {g.say.map((x, i) =>
            x.ask ? (
              <button key={i} type="button" className="btn sm" title="Puts the question in Sprout's open conversation, for you to send." onClick={() => dock.handOver(x.ask!)}>
                {x.text}
              </button>
            ) : x.href ? (
              <a key={i} href={x.href}>
                {x.text}
              </a>
            ) : (
              <span key={i}>{x.text}</span>
            ),
          )}
        </p>
      ) : null}
    </div>
  );
}

const More = ({ g, shown }: { readonly g: Group; readonly shown: number }) =>
  g.more && (g.count ?? shown) > shown ? (
    <a className="ls-more" href={g.more.href}>
      {g.more.text}
    </a>
  ) : null;

/** Adds an item under a section, with the values the section stands for, as the board's plus does in its column; none where the section stands for no change. */
function AddRow({ g }: { readonly g?: Group | undefined }) {
  const l = useList();
  if (!l.src.add || (g && g.drop === undefined)) return null;
  return (
    <button type="button" className="btn sm ghost ls-add" onClick={() => l.add(g?.drop)}>
      <Icon name="plus" size={12} />
      {g ? `Add to ${g.text}` : 'Add an item'}
    </button>
  );
}

/** List: a section per group, a row per thing. A grouping of none is one plain list. */
export function ListRows() {
  const l = useList();
  const g = l.src.groupings.find((x) => x.id === l.d.group);
  const parts = grouped(l.src.rows, g).filter((p) => p.rows.length || (g && (p.group.count || p.group.kept)));
  // A folded group shows its head alone until a press opens it, for this visit.
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  // A capped group lists its first rows until a press shows the rest, for this visit.
  const [uncapped, setUncapped] = useState<ReadonlySet<string>>(new Set());
  const end = l.d.props.includes(END);
  const n = shownProps(l.d.props, l.src.fixed).filter((p) => p !== END).length;
  return (
    <div className="ls-at">
      <div
        className={`ls ls-list ${l.d.density}${end ? ' has-end' : ''}`}
        data-group={l.d.group}
        style={
          {
            '--ls-props': `${n ? `repeat(${n}, auto)` : ''}${end ? ' [end] auto' : ''}`,
          } as CSSProperties
        }
      >
        {parts.map((p, i) => {
          const { className, ...drop } = l.group(p.group.id, p.group.drop);
          const u = p.group.under;
          const open = !p.group.folded || opened.has(p.group.id);
          const fold = p.group.folded ? { open, press: () => setOpened((was) => new Set(open ? [...was].filter((x) => x !== p.group.id) : [...was, p.group.id])) } : undefined;
          const cap = p.group.cap && !uncapped.has(p.group.id) && p.rows.length > p.group.cap.n ? p.group.cap : undefined;
          const rows = cap ? p.rows.slice(0, cap.n) : p.rows;
          return (
            <section key={p.group.id} className={`ls-group${u ? ' sub' : ''}${className}`} {...drop}>
              {u && parts[i - 1]?.group.under?.id !== u.id ? <UnderHead u={u} /> : null}
              {g ? <GroupHead g={p.group} shown={p.rows.length} keys={p.rows.flatMap((r) => (r.unpicked ? [] : [r.key]))} {...(fold ? { fold } : {})} /> : null}
              {open ? (
                <>
                  <div className="ls-rows" role="list">
                    {rows.map((r) => (
                      <Row key={r.key} r={r} group={p.group} />
                    ))}
                  </div>
                  {cap ? (
                    <button type="button" className="ls-more ls-cap" aria-expanded={false} onClick={() => setUncapped((was) => new Set([...was, p.group.id]))}>
                      ▸ {cap.text}
                    </button>
                  ) : null}
                  <More g={p.group} shown={p.rows.length} />
                  <AddRow g={g ? p.group : undefined} />
                </>
              ) : null}
            </section>
          );
        })}
        {parts.length ? null : <AddRow />}
      </div>
    </div>
  );
}

/** Table: a column per property shown, the key and title first; the column the list is ordered by is marked. */
export function TableRows() {
  const l = useList();
  const props = l.d.props.map((id) => l.src.props.find((p) => p.id === id)).filter((p): p is NonNullable<typeof p> => !!p);
  const tracks = ['minmax(80px,max-content)', 'minmax(240px,2fr)', ...props.map((p) => p.track ?? 'minmax(96px,1fr)')];
  return (
    <div className={`ls ls-table ${l.d.density}`}>
      <div className="tb" role="table" aria-label={l.src.label} style={{ '--tb-cols': tracks.join(' ') } as CSSProperties}>
        <div className="tb-r tb-h" role="row">
          <span role="columnheader">Key</span>
          <span role="columnheader">Title</span>
          {props.map((p) => (
            <span key={p.id} role="columnheader" {...(p.id === l.d.order ? { 'aria-sort': 'ascending' as const } : {})}>
              {p.text}
            </span>
          ))}
        </div>
        {l.src.rows.map((r) => (
          <TableRow key={r.key} r={r} props={props.map((p) => p.id)} />
        ))}
      </div>
    </div>
  );
}

function TableRow({ r, props }: { readonly r: ListRow; readonly props: readonly string[] }) {
  const l = useList();
  const { className, ...drag } = l.row(r);
  return (
    <div className={`tb-r${r.quiet ? ' quiet' : ''}${className}`} role="row" {...usePeekRow(r)} {...drag}>
      <span role="cell" className="tb-key">
        {l.src.pick ? <PickBox r={r} /> : null}
        <RowKey r={r} />
      </span>
      <span role="cell" className="tb-title">
        <span className="tb-mark">
          <RowMark r={r} />
        </span>
        <span className="ls-t">{r.title}</span>
      </span>
      {props.map((p) => {
        const c = r.cells[p];
        return (
          <span key={p} role="cell">
            {c ? <CellView c={c} /> : null}
          </span>
        );
      })}
    </div>
  );
}
