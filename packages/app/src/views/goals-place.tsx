/**
 * The Goals place (VAN-5054), as goals-place-model.ts lays it out: its
 * head with the view tabs and Display at its right; the scope switch
 * (Mine, each scope on the reader's chain by its own name, up to
 * everyone) and the year; the views down the left; the filter bar and
 * Save view; then the cut's goals: as one picture, the place's first
 * lens, as a heat map of scopes by month, or in the list engine, nested under the goals they are part of,
 * a goal that is part of nothing in a group of its own.
 */
import { Alert } from '../kit/alert.tsx';
import { EmptyState } from '../kit/empty-state.tsx';
import { useCallback, useState } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { ControlLine, PageHeader } from '../kit/marks.tsx';
import { ViewMenu, ViewTabs } from '../kit/view-tabs.tsx';
import { FilterBarView, SaveView, ViewsAside, ViewsStrip } from './work-bars.tsx';
import { DisplayPopover, useRememberView } from './list/display.tsx';
import { ListEngine } from './list/engine.tsx';
import type { GoalsReview } from '../../../hub/src/web/goals-review.ts';
import { GoalsPicture } from './goals-picture.tsx';
import { GoalsHeat } from './goals-heat.tsx';
import { Picker } from '../kit/picker.tsx';

type Place = ViewOf<'goals-place'>;

/** Whose goals, as a picker (the scopes are data), and the year, each one in force marked. */
function Cuts({ m }: { readonly m: Place }) {
  return (
    <div className="gpl-bar">
      <Picker label="Whose goals" options={m.cuts.map((c) => ({ label: c.text, href: c.href, pressed: c.on }))} />
      <div className="seg" role="group" aria-label="Year">
        {m.years.map((y) => (
          <a key={y.year} href={y.href} {...(y.on ? { 'aria-current': 'page' as const } : {})}>
            {y.year}
          </a>
        ))}
      </div>
    </div>
  );
}

/** The line above the tree: each status's count in its own color, at risk first, then how much of the year has passed. */
function TallyLine({ t }: { readonly t: NonNullable<Place['tally']> }) {
  return (
    <p className="gpl-sum">
      {t.counts.map((c) => (
        <span key={c.status}>
          <b className={c.status}>{c.n}</b> {c.text}
        </span>
      ))}
      {t.pace ? <span className="gpl-pace">{t.pace}</span> : null}
    </p>
  );
}

/** One cut's page; another cut or year starts with no peek open. */
export function GoalsPlaceView({ view: m }: { readonly view: Place }) {
  return <GoalsPlace key={`${m.cuts.find((c) => c.on)?.id ?? ''}:${m.year}`} m={m} />;
}

function GoalsPlace({ m }: { readonly m: Place }) {
  const [said, setSaid] = useState<string | null>(null);
  const none = useCallback(() => undefined, []);
  useRememberView(m.pop, m.remember);
  if (m.fresh)
    return (
      <div className="work-page gpl">
        <PageHeader tile={{ form: 'icon', icon: 'target' }} title="Goals" />
        <EmptyState spot="goals-page" size="l" />
      </div>
    );
  return (
    <div className="work-page gpl">
      <PageHeader
        tile={{ form: 'icon', icon: 'target' }}
        title="Goals"
        sub={[m.words]}
        actions={
          <>
            <Cuts m={m} />
            <ViewMenu label={m.tabs.label} tabs={m.tabs.tabs} />
            {m.picture || m.heat ? null : <DisplayPopover o={m.list.source.options} pop={m.pop} />}
          </>
        }
      />
      <ViewTabs label={m.tabs.label} tabs={m.tabs.tabs} menuApart />
      <div className="wk">
        <ViewsAside v={m.views} />
        <div className="wk-main">
          <ControlLine>
            {/* A phone picks the view from a menu on the control line, in place of the views down the side. */}
            <span className="gpl-views-ph">
              <ViewsStrip v={m.views} />
            </span>
            <FilterBarView key={m.filter.query} f={m.filter} />
          </ControlLine>
          {m.views.save ? (
            <div className="wk-meta">
              <span className="sp" />
              <SaveView key={m.views.save.query} s={m.views.save} />
            </div>
          ) : null}
          {m.tally ? <TallyLine t={m.tally} /> : null}
          {said ? <Alert live>{said}</Alert> : null}
          {m.picture ? <GoalsPicture p={m.picture} none={m.list.source.empty.html} say={setSaid} /> : m.heat ? <GoalsHeat h={m.heat} none={m.list.source.empty.html} /> : <ListEngine src={m.list.source} d={m.list.display} picked={NONE} pick={none} clear={none} say={setSaid} />}
          {m.review ? <Review r={m.review} /> : null}
        </div>
      </div>
    </div>
  );
}

const NONE: ReadonlySet<string> = new Set();

/** The reader's review under Mine: how their weights add up, each checkpoint's pack, and their reports' goals. */
function Review({ r }: { readonly r: GoalsReview }) {
  return (
    <section className="gpl-review" aria-label="Your review">
      <p>
        Review weights: <b>{r.weight}</b> of 100. {r.reviews}
      </p>
      {r.warn ? <Alert tone="warn">{`Weights: ${r.warn}.`}</Alert> : null}
      {r.packs.length || r.reports.length ? (
        <p className="gl-boards">
          {r.packs.map((k) => (
            <a key={k.href} className="link" href={k.href}>
              {k.name} pack
            </a>
          ))}
          {r.reports.map((k) => (
            <a key={k.href} className="link" href={k.href}>
              {`${k.name}'s goals`}
            </a>
          ))}
        </p>
      ) : null}
    </section>
  );
}
