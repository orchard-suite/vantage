/**
 * The tabs beside Today (VAN-5058 as VAN-5059 points 5, 11, and 12 amend
 * it): Today first, then the reader's own dashboards, then, after a rule,
 * the dashboards of their spaces, each with its space's name, each opening
 * on its space's page. The plus makes a dashboard of the reader's own and
 * brings back a space's one the reader hid; a space's are made on its page.
 */
import { useState, type FormEvent } from 'react';
import type { HomeTabs } from '../../../hub/src/web/dashboard-model.ts';
import type { ViewTab } from '../../../hub/src/web/view-tabs.ts';
import { send } from '../lib/api.ts';
import { navigate } from '../lib/router.ts';
import { useWrite } from '../lib/write.ts';
import { WriteError } from '../kit/controls.tsx';
import { Icon } from '../kit/icon.tsx';
import { ViewTabs } from '../kit/view-tabs.tsx';

/** Sets which shared dashboards the reader keeps off their home. */
export const hideTabs = (refs: readonly string[]): Promise<unknown> => send('PUT', '/api/v1/me/prefs', { 'dashboards.hidden': refs });

/** The plus that makes a dashboard: the reader's own, or, with `workspace`, a space's, which every member gets. Beside Today it also lists a space's dashboard the reader hid, a press from showing again. */
export function NewDashboard({ workspace, hidden = [] }: { readonly workspace?: string; readonly hidden?: HomeTabs['hidden'] }) {
  const w = useWrite();
  const [open, setOpen] = useState(false);
  const make = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const name = String(new FormData(e.currentTarget).get('name') ?? '').trim();
    if (name) void w.run<{ href: string }>('POST', '/api/v1/dashboards', { name, ...(workspace ? { workspace } : {}) }, (r) => navigate(r.href));
  };
  const refs = hidden.map((t) => t.ref);
  return (
    <details className="hb-new" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="btn sm ghost" aria-label="New dashboard">
        <Icon name="plus" size={14} />
        <span className="lbl">Dashboard</span>
      </summary>
      <div className="menu hb-menu" role="dialog" aria-label="New dashboard">
        <form onSubmit={make}>
          <label>
            {workspace ? 'Name a dashboard for every member' : 'Name a new dashboard'}
            <input className="field" name="name" maxLength={120} required placeholder="Its name" autoComplete="off" />
          </label>
          <button className="btn sm primary" disabled={w.busy}>
            Make it
          </button>
        </form>
        {hidden.length ? (
          <div className="hb-hid">
            <p>Kept off your home</p>
            {hidden.map((t) => (
              <button key={t.ref} type="button" className="btn sm" disabled={w.busy} onClick={() => void w.run('PUT', '/api/v1/me/prefs', { 'dashboards.hidden': refs.filter((h) => h !== t.ref) }, () => navigate(t.href))}>
                <Icon name="eye" size={12} />
                {`${t.name}, ${t.space ?? ''}`}
              </button>
            ))}
          </div>
        ) : null}
        <WriteError text={w.error} />
      </div>
    </details>
  );
}

/** The tab row; `at` is the tab open now: `today`, or a dashboard's ref. */
export function HomeTabsBar({ tabs, at }: { readonly tabs: HomeTabs; readonly at: string }) {
  const row: ViewTab[] = [
    { label: 'Today', href: '/', icon: 'home', ...(at === 'today' ? { current: true } : {}) },
    ...tabs.own.map((t): ViewTab => ({ label: t.name, href: t.href, icon: 'grid', ...(at === t.ref ? { current: true } : {}) })),
    ...tabs.shared.map((t, i): ViewTab => ({ label: t.name, href: t.href, icon: 'users', ...(t.space ? { from: t.space } : {}), ...(i === 0 ? { sep: true } : {}), ...(at === t.ref ? { current: true } : {}) })),
  ];
  return (
    <div className="hb-tabs">
      <ViewTabs label="Today and your dashboards" tabs={row} />
      <NewDashboard hidden={tabs.hidden} />
    </div>
  );
}
