/**
 * The standard that binds a space (VAN-3018): its lines by band and area,
 * with where each came from and what bends or holds it; a filter by origin;
 * an older version against this one; and beside it who follows it, its
 * open conflicts, its exceptions, and its versions.
 */
import { Alert } from '../kit/alert.tsx';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { MenuButton, Segmented } from '../kit/controls.tsx';
import { Icon } from '../kit/icon.tsx';
import { KeyChip, PageHeader, PersonLine } from '../kit/marks.tsx';
import { Binding } from '../kit/record.tsx';
import { Area, Band, SideCard } from '../kit/standard.tsx';
import { useActs } from '../lib/acts.tsx';
import { toWho } from '../../../hub/src/auth/address.ts';

type Standard = ViewOf<'standard'>;

const Words = ({ w }: { readonly w: { readonly binding: string; readonly line: string } }) => (
  <>
    <Binding word={w.binding} />
    <span>{w.line}</span>
  </>
);

function Compare({ d }: { readonly d: NonNullable<Standard['diff']> }) {
  return (
    <section className="sd-compare" aria-labelledby="sd-cmp-h">
      <h2 id="sd-cmp-h">
        {d.title}
        <span className="ct">{d.said}</span>
        <a className="btn sm" href={d.close}>
          <Icon name="close" size={14} />
          Close
        </a>
      </h2>
      {d.rows.length ? (
        <ol>
          {d.rows.map((x) => (
            <li key={`${x.change}-${x.key.ref}`} className={`sd-cmp ${x.change}`}>
              <span className="sd-cmpw">{x.word}</span>
              <div className="sd-t">
                {x.before ? (
                  <p className="sd-was">
                    <Words w={x.before} />
                  </p>
                ) : null}
                {x.after ? (
                  <p>
                    <Words w={x.after} />
                  </p>
                ) : null}
                <div className="sd-meta">
                  <KeyChip k={x.key.ref} {...(x.key.href ? { href: x.key.href } : {})} />
                </div>
              </div>
            </li>
          ))}
        </ol>
      ) : null}
    </section>
  );
}

function Side({ s }: { readonly s: Standard['side'] }) {
  return (
    <aside className="sd-side" aria-label="About this standard">
      <SideCard id="sd-b" title="Who follows it">
        <p className="sd-who">
          <b>{s.space}</b>
          <span>Everyone here follows these rules.</span>
        </p>
      </SideCard>
      {s.conflicts.length ? (
        <SideCard id="sd-c" title="Open conflicts" count={s.conflicts.length} tone="bad">
          {s.conflicts.map((c) => (
            <div key={c.link.href}>
              <p>
                {c.text}{' '}
                {c.keys.map((k, i) => (
                  <span key={k.ref}>
                    {i ? ' and ' : null}
                    <KeyChip k={k.ref} {...(k.href ? { href: k.href } : {})} />
                  </span>
                ))}
                .
              </p>
              <a className="btn sm" href={c.link.href}>
                {c.link.label}
                <Icon name="right" size={12} />
              </a>
            </div>
          ))}
        </SideCard>
      ) : null}
      {s.exceptions.length ? (
        <SideCard id="sd-e" title="Exceptions in force" count={s.exceptions.length}>
          <ul className="sd-list">
            {s.exceptions.map((x) => (
              <li key={x.href}>
                <Icon name="shield" size={14} />
                <div>
                  <a href={x.href}>{x.label}</a>
                  <span>{x.note}</span>
                </div>
              </li>
            ))}
          </ul>
        </SideCard>
      ) : null}
      {s.versions.length ? (
        <SideCard id="sd-ed" title="Versions">
          <ul className="sd-list">
            {s.versions.map((x) => (
              <li key={x.href}>
                <div>
                  <a href={x.href} {...(x.current ? { 'aria-current': 'page' as const } : {})}>
                    {x.label}
                  </a>
                  <span>{x.note}</span>
                </div>
              </li>
            ))}
          </ul>
        </SideCard>
      ) : null}
    </aside>
  );
}

export function StandardView({ view: m }: { readonly view: Standard }) {
  const { act } = useActs();
  const propose = m.propose ? (
    <button type="button" className="btn sm" onClick={() => act(`create:record:${m.propose}`)}>
      <Icon name="plus" size={14} />
      Propose a rule
    </button>
  ) : null;
  if (m.empty)
    return (
      <div className="standard">
        <PageHeader tile={{ form: 'standard' }} title={m.title} sub={m.sub} actions={propose} />
        <p className="none-here">
          <b>No rules yet.</b> Accepted decisions become rules here.
        </p>
      </div>
    );
  const sub = [
    ...m.sub,
    m.steward ? (
      <>
        Lead <PersonLine who={toWho(m.steward)} />
      </>
    ) : null,
    <a className="link" href="/standards">
      Every standard
    </a>,
  ];
  const compare = m.compare.length ? <MenuButton label="Compare versions" ariaLabel="Compare this version with another" items={m.compare} /> : null;
  const groups = m.bands.length + m.areas.length;
  return (
    <div className="standard">
      <PageHeader
        tile={{ form: 'standard' }}
        title={m.title}
        bar
        sub={sub}
        actions={
          compare || propose ? (
            <>
              {compare}
              {propose}
            </>
          ) : null
        }
      />
      {m.old ? (
        <Alert closable={false} act={<a href={m.old.href}>Read version {m.old.newest}</a>}>{`You are reading version ${m.old.version}. Version ${m.old.newest} is the newest.`}</Alert>
      ) : null}
      {m.withheld ? (
        <Alert tone="warn">{m.withheld}</Alert>
      ) : null}
      {m.diff ? <Compare d={m.diff} /> : null}
      <div className="sd-body">
        <div className="sd-main">
          {m.filters.length ? (
            <div className="sd-bar">
              <Segmented label="Where rules come from" options={m.filters} />
            </div>
          ) : null}
          {m.bands.map((b) => (
            <Band key={b.title} b={b} />
          ))}
          {m.areas.map((a) => (
            <Area key={a.title} a={a} />
          ))}
          {groups ? null : <p className="none-here">No rule comes from there.</p>}
        </div>
        <Side s={m.side} />
      </div>
    </div>
  );
}
