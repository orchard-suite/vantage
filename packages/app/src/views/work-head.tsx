/**
 * The head every view of a space's work wears (VAN-5017), as work-head.ts
 * lays it out: the board tile, the kind's name, one subtitle line with the
 * facts the hub works out as chips, the actions at the right with the
 * phone's view menu, and the view tabs. On a phone the facts fold to one
 * summary line. Moving between the views of the work never moves it; the
 * view's body follows it inside.
 */
import type { ReactNode } from 'react';
import type { WorkHeadModel } from '../../../hub/src/web/work-head.ts';
import { PageHeader } from '../kit/marks.tsx';
import { ViewMenu, ViewTabs } from '../kit/view-tabs.tsx';

export function WorkHeader({ h, facts, factWords, actions, children }: { readonly h: WorkHeadModel; readonly facts?: ReactNode; readonly factWords?: string; readonly actions?: ReactNode; readonly children?: ReactNode }) {
  return (
    <div className="work-page">
      <PageHeader
        tile={{ form: 'work' }}
        title={h.title}
        sub={[h.words, ...(facts ? [<span key="facts" className="work-facts">{facts}</span>] : [])]}
        actions={
          <>
            <ViewMenu label={h.label} tabs={h.tabs} />
            {actions}
          </>
        }
      />
      {factWords ? <p className="facts-sum">{factWords}</p> : null}
      <ViewTabs label={h.label} tabs={h.tabs} menuApart />
      {children}
    </div>
  );
}
