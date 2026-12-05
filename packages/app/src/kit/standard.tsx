/**
 * What every page of a standard shares: one line with its number, its
 * binding word, its sentence, and the marks under it; an area of lines,
 * folded open on a space's standard and plain in the library; and a band
 * of the lines another space set through a handed topic.
 */
import type { ReactNode } from 'react';
import type { AreaView, BandView, LineMark, LineView } from '../../../hub/src/web/standard-page.ts';
import { Icon } from './icon.tsx';
import { KeyChip } from './marks.tsx';
import { Binding } from './record.tsx';

function Mark({ m }: { readonly m: LineMark }) {
  if ('key' in m) return <KeyChip k={m.key} {...(m.href ? { href: m.href } : {})} {...(m.title ? { card: { title: m.title, mark: { seal: 'accepted' } } } : {})} />;
  if ('pill' in m) {
    const cls = `pill${m.tone ? ` ${m.tone}` : ''}`;
    return m.href ? (
      <a className={cls} href={m.href}>
        {m.pill}
      </a>
    ) : (
      <span className={cls}>{m.pill}</span>
    );
  }
  return m.strong ? <b className="sd-by">{m.text}</b> : <span>{m.text}</span>;
}

/** One line of a standard; `tag` draws it as a list row or, alone, as a block. */
export function LineRow({ l, tag: Tag = 'li', className = 'sd-line' }: { readonly l: LineView; readonly tag?: 'li' | 'div'; readonly className?: string }) {
  return (
    <Tag className={className} {...(l.id ? { id: l.id } : {})}>
      {l.n !== undefined || Tag === 'li' ? <span className="sd-n">{l.n}</span> : null}
      <Binding word={l.binding} />
      <div className="sd-t">
        <p>{l.line}</p>
        <div className="sd-meta">
          {l.marks.map((m, i) => (
            <Mark key={i} m={m} />
          ))}
        </div>
        {l.reach ? <p className="sd-reach">{l.reach}</p> : null}
      </div>
    </Tag>
  );
}

const Lines = ({ a }: { readonly a: AreaView }) => (
  <ol>
    {a.lines.map((l, i) => (
      <LineRow key={l.id ?? i} l={l} />
    ))}
    {!a.lines.length && a.none ? <li className="none-line">{a.none}</li> : null}
  </ol>
);

export function Area({ a }: { readonly a: AreaView }) {
  if (!a.fold)
    return (
      <section className="sd-area">
        <h3>{a.title}</h3>
        {a.note ? <p className="sd-domain">{a.note}</p> : null}
        <Lines a={a} />
      </section>
    );
  return (
    <details className="sd-area" open>
      <summary>
        <span className="tw" aria-hidden="true">
          <Icon name="chevron" size={12} />
        </span>
        <b>{a.title}</b>
        {a.count ? <span className="ct">{a.count}</span> : null}
      </summary>
      <Lines a={a} />
    </details>
  );
}

export function Band({ b }: { readonly b: BandView }) {
  return (
    <section className="sd-band" aria-label={b.title}>
      <header>
        <h2>
          {b.title}
          <span className="ct">{b.count}</span>
        </h2>
        <p>{b.note}</p>
      </header>
      {b.areas.map((a) => (
        <Area key={a.title} a={a} />
      ))}
    </section>
  );
}

/** A side card: a title with its count, and a list. */
export function SideCard({ id, title, count, tone, children }: { readonly id?: string; readonly title: string; readonly count?: number; readonly tone?: 'bad'; readonly children: ReactNode }) {
  return (
    <section className={`sd-card${tone ? ` ${tone}` : ''}`} {...(id ? { 'aria-labelledby': id } : {})}>
      <h2 {...(id ? { id } : {})}>
        {tone ? <span className={`rc-dot ${tone}`} aria-hidden="true" /> : null}
        {title}
        {count !== undefined ? <span className="ct">{count}</span> : null}
      </h2>
      {children}
    </section>
  );
}
