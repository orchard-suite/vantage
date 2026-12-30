/**
 * The pieces a row of the list engine is made of (list/model.ts): a mark,
 * a property's cell, the line under a title, and a row's properties in the
 * display's order, each in its brief form where a dense row or a card asks.
 */
import type { Display } from '../../../../hub/src/web/list/display.ts';
import type { Cell, ListRow, Mark, RowSub } from '../../../../hub/src/web/list/model.ts';
import { Icon } from '../../kit/icon.tsx';
import { AgentFace, KeyChip, Nobody, NobodyFace, PersonFace, PersonName, Ring } from '../../kit/marks.tsx';
import { nameOf } from '../../lib/people.ts';
import { ProgressBar } from '../item-goal.tsx';
import { toWho } from '../../../../hub/src/auth/address.ts';
import { NextCell } from './next.tsx';

export function MarkView({ m }: { readonly m: Mark }) {
  switch (m.kind) {
    case 'ring':
      return <Ring cls={m.cls} />;
    case 'person':
      return <PersonFace who={toWho(m.who)} size="sm" />;
    case 'agent':
      return <AgentFace label={m.who} live={m.live} size="sm" />;
    case 'nobody':
      return <NobodyFace size="sm" />;
  }
}

/** A person's face and name, as the day's sentence names them; a link where it narrows the list to them. */
function PersonCell({ who, href, you }: { readonly who: string; readonly href?: string | undefined; readonly you?: true | undefined }) {
  const name = you ? 'You' : nameOf(who);
  return (
    <span className="who-line">
      <PersonFace who={toWho(who)} size="sm" />
      {href ? (
        <a className="who-a" href={href}>
          {name}
        </a>
      ) : (
        <PersonName who={who}>{name}</PersonName>
      )}
    </span>
  );
}

export function CellView({ c }: { readonly c: Cell }) {
  switch (c.kind) {
    case 'text':
      return (
        <span className={`cell${c.tone ? ` ${c.tone}` : ''}`} {...(c.title ? { title: c.title } : {})}>
          {c.icon ? <Icon name={c.icon} size={12} /> : null}
          {c.hue ? <i className="hue-dot" style={{ background: `var(--path-${c.hue})` }} aria-hidden="true" /> : null}
          {c.text}
        </span>
      );
    case 'person':
      return <PersonCell who={c.who} href={c.href} you={c.you} />;
    case 'agent':
      return (
        <span className="who-line">
          <AgentFace label={c.who} live={c.live} size="sm" />
          <span>{c.who}</span>
        </span>
      );
    case 'nobody':
      return <Nobody />;
    case 'act':
      return (
        <a className={`btn sm${c.primary ? ' primary' : ''}`} href={c.href}>
          {c.text}
        </a>
      );
    case 'face':
      return <MarkView m={c.mark} />;
    case 'pill':
      return (
        <span className={`pill ${c.tone}`} title={c.title}>
          {c.text}
        </span>
      );
    case 'key':
      return <KeyChip k={c.key} />;
    case 'progress':
      return <ProgressBar p={c.parts} label={c.label} pace={c.pace} past={c.past} />;
    case 'work':
      return (
        <span className="cell work-cell" title={c.title}>
          <Ring cls={c.cls} />
          {c.key ? <KeyChip k={c.key} {...(c.href ? { href: c.href } : {})} /> : null}
          <span className="work-t">{c.text}</span>
        </span>
      );
    case 'next':
      return <NextCell c={c} />;
    case 'waits':
      return (
        <span className="cell bad tag">
          <Icon name="flag" size={12} />
          waits on{' '}
          {c.keys.map((k, i) => (
            <span key={k}>
              {i ? ', ' : ''}
              <KeyChip k={k} />
            </span>
          ))}
        </span>
      );
  }
}

export function SubLine({ s }: { readonly s: RowSub }) {
  if (s.kind === 'working')
    return (
      <span className="ls-sub">
        <span className="run-line">
          <span className="live-line">{s.step}</span>
          <span>{s.took}</span>
          {s.spend ? <span>{s.spend} spent</span> : null}
        </span>
      </span>
    );
  if (s.kind === 'run')
    return (
      <span className="ls-sub">
        <span className="live-line">{s.text}</span>
      </span>
    );
  return <span className="ls-sub">{s.text}</span>;
}

/** The properties shown at the right of a row or on a card, in the display's order, each in its brief form where it has one; `only` keeps some, `except` leaves some out. */
export function PropCells({ r, d, only, except }: { readonly r: ListRow; readonly d: Display; readonly only?: readonly string[]; readonly except?: readonly string[] }) {
  const shown = d.props.filter((p) => (!only || only.includes(p)) && !except?.includes(p));
  return (
    <>
      {shown.map((p) => {
        const c = r.brief?.[p] ?? r.cells[p];
        return c ? <CellView key={p} c={c} /> : null;
      })}
    </>
  );
}

/** A row's mark: its badge where it carries one, else its ring. */
export const RowMark = ({ r }: { readonly r: ListRow }) =>
  r.badge ? (
    <span className={`row-badge ${r.badge.tone}`} title={r.badge.title} aria-label={r.badge.title}>
      {r.badge.text}
    </span>
  ) : (
    <Ring cls={r.cls} look={r.look} />
  );

/** The pill after a row's title, where it carries one. */
export const RowTagView = ({ r }: { readonly r: ListRow }) =>
  r.tag ? (
    <span className="row-tag" title={r.tag.title}>
      {r.tag.text}
    </span>
  ) : null;

/** A row's key chip, with its hover card. */
export const RowKey = ({ r }: { readonly r: ListRow }) =>
  r.closed ? (
    <span className="key" title="You may not open it">
      {r.key}
    </span>
  ) : (
    <KeyChip k={r.key} href={r.href} card={{ title: r.title, mark: { ring: r.cls }, line: r.line }} />
  );
