/**
 * The head every view of a space's work wears (VAN-5017), as work-head.ts
 * lays it out: the board tile, the kind's name, one subtitle line, the
 * actions at the right with the phone's view menu, and the view tabs.
 * Moving between the views of the work never moves it.
 */
import type { ReactNode } from 'react';
import type { WorkHeadModel } from '../../../hub/src/web/work-head.ts';
import { PageHeader } from '../kit/marks.tsx';
import { ViewMenu, ViewTabs } from '../kit/view-tabs.tsx';

export function WorkHeader({ h, sub, actions }: { readonly h: WorkHeadModel; readonly sub?: readonly ReactNode[]; readonly actions?: ReactNode }) {
  return (
    <div className="work-page">
      <PageHeader
        tile={{ form: 'work' }}
        title={h.title}
        sub={[h.words, ...(sub ?? [])]}
        actions={
          <>
            <ViewMenu label={h.label} tabs={h.tabs} />
            {actions}
          </>
        }
      />
      <ViewTabs label={h.label} tabs={h.tabs} menuApart />
    </div>
  );
}
