/**
 * The one line on top of a space's work, whichever look draws it (VAN-5073):
 * its title, a few quiet words of what it holds, and its looks at the
 * right (List, Board, Lineup), by their marks alone on a phone. Moving
 * between the looks never moves it; the look's body follows inside.
 */
import type { ReactNode } from 'react';
import type { WorkHeadModel } from '../../../hub/src/web/work-head.ts';
import type { ViewTab } from '../../../hub/src/web/view-tabs.ts';
import { Icon } from '../kit/icon.tsx';
import { BarTitle } from '../kit/marks.tsx';

export function WorkLine({ title, words, label, tabs }: { readonly title: string; readonly words: ReactNode; readonly label: string; readonly tabs: readonly ViewTab[] }) {
  return (
    <header className="wl-line">
      <BarTitle title={title} />
      <span className="q">{words}</span>
      <span className="sp" />
      {tabs.length > 1 ? (
        <nav className="wl-looks" aria-label={label}>
          {tabs.map((t) => (
            <a key={t.label} href={t.href} aria-label={t.label} {...(t.current ? { 'aria-current': 'page' as const } : {})}>
              {t.icon ? <Icon name={t.icon} size={14} /> : null}
              <span>{t.label}</span>
            </a>
          ))}
        </nav>
      ) : null}
    </header>
  );
}

export function WorkHeader({ h, children }: { readonly h: WorkHeadModel; readonly children?: ReactNode }) {
  return (
    <div className="work-page">
      <WorkLine
        title={h.title}
        words={
          h.today ? (
            <>
              {h.words} · <a className="wk-today" href={h.today.href}>{h.today.text}</a>
            </>
          ) : (
            h.words
          )
        }
        label={h.label}
        tabs={h.tabs}
      />
      {children}
    </div>
  );
}
