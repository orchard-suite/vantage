/**
 * The Goals place (VAN-5054), as goals-place-model.ts lays it out: its
 * head with the view tabs and Display at its right; the scope switch
 * (Mine, each scope on the reader's chain by its own name, up to
 * everyone) and the year; the views down the left; the filter bar and
 * Save view; then the cut's goals: as one picture, the place's first
 * lens, as a heat map of scopes by month, or in the list engine, nested under the goals they are part of,
 * a goal that is part of nothing in a group of its own.
 */
import { useCallback, useState } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { PageHeader } from '../kit/marks.tsx';
import { ViewMenu, ViewTabs } from '../kit/view-tabs.tsx';
import { FilterBarView, SaveView, ViewsAside } from './work-bars.tsx';
import { DisplayPopover, useRememberView } from './list/display.tsx';
import { ListEngine } from './list/engine.tsx';
import { GoalsPicture } from './goals-picture.tsx';
import { GoalsHeat } from './goals-heat.tsx';

type Place = ViewOf<'goals-place'>;

/** The switch and the year: each a row of links, the one in force marked. */
function Cuts({ m }: { readonly m: Place }) {
  return (
    <div className="gpl-bar">
      <div className="seg" role="group" aria-label="Whose goals">
        {m.cuts.map((c) => (
          <a key={c.id} href={c.href} {...(c.on ? { 'aria-current': 'page' as const } : {})} {...(c.level ? { title: `${c.text}, the ${c.level}` } : {})}>
            {c.text}
          </a>
        ))}
      </div>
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

/** One cut's page; another cut or year starts with no peek open. */
export function GoalsPlaceView({ view: m }: { readonly view: Place }) {
  return <GoalsPlace key={`${m.cuts.find((c) => c.on)?.id ?? ''}:${m.year}`} m={m} />;
}

function GoalsPlace({ m }: { readonly m: Place }) {
  const [said, setSaid] = useState<string | null>(null);
  const none = useCallback(() => undefined, []);
  useRememberView(m.pop, m.remember);
  return (
    <div className="work-page gpl">
      <PageHeader
        tile={{ form: 'icon', icon: 'target' }}
        title="Goals"
        sub={[m.words]}
        actions={
          <>
            <ViewMenu label={m.tabs.label} tabs={m.tabs.tabs} />
            {m.picture || m.heat ? null : <DisplayPopover o={m.list.source.options} pop={m.pop} />}
          </>
        }
      />
      <ViewTabs label={m.tabs.label} tabs={m.tabs.tabs} menuApart />
      <Cuts m={m} />
      <div className="wk">
        <ViewsAside v={m.views} />
        <div className="wk-main">
          <FilterBarView key={m.filter.query} f={m.filter} />
          {m.views.save ? (
            <div className="wk-meta">
              <span className="sp" />
              <SaveView key={m.views.save.query} s={m.views.save} />
            </div>
          ) : null}
          <p className="ls-say" role="alert" hidden={!said}>
            {said}
          </p>
          {m.picture ? <GoalsPicture p={m.picture} none={m.list.source.empty.html} say={setSaid} /> : m.heat ? <GoalsHeat h={m.heat} none={m.list.source.empty.html} /> : <ListEngine src={m.list.source} d={m.list.display} picked={NONE} pick={none} clear={none} say={setSaid} />}
        </div>
      </div>
    </div>
  );
}

const NONE: ReadonlySet<string> = new Set();
