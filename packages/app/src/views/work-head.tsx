/**
 * The head every view of a space's work wears (VAN-5017, VAN-5073), as
 * work-head.ts lays it out: the board tile, the title, one line of words,
 * and the looks at the right (List, Board, Lineup), which fold to one menu
 * on a phone. Moving between the looks never moves it; the look's body
 * follows inside.
 */
import type { ReactNode } from 'react';
import type { WorkHeadModel } from '../../../hub/src/web/work-head.ts';
import { PageHeader } from '../kit/marks.tsx';
import { ViewTabs } from '../kit/view-tabs.tsx';

export function WorkHeader({ h, children }: { readonly h: WorkHeadModel; readonly children?: ReactNode }) {
  return (
    <div className="work-page">
      <PageHeader tile={{ form: 'work' }} title={h.title} sub={[
          h.today ? (
            <>
              {h.words} · <a className="wk-today" href={h.today.href}>{h.today.text}</a>
            </>
          ) : (
            h.words
          ),
        ]} actions={<ViewTabs label={h.label} tabs={h.tabs} />} />
      {children}
    </div>
  );
}
