/**
 * Today and the reader's dashboards (VAN-5058 as VAN-5059 points 5, 11,
 * and 12 amend it), as one switcher on the page's header line: Today
 * first, then the reader's own dashboards under Mine, then the dashboards
 * of their spaces under From my programs, each with its space's name, each
 * opening on its space's page. However many there are, they cost one
 * button (VAN-5067). Under the list, New dashboard makes one of the
 * reader's own, and a space's one the reader hid is a press from showing
 * again; a space's are made on its page.
 */
import { useState, type FormEvent } from 'react';
import type { PickOption } from '../kit/picker.tsx';
import { Picker } from '../kit/picker.tsx';
import type { HomeTabs } from '../../../hub/src/web/dashboard-model.ts';
import { send } from '../lib/api.ts';
import { navigate } from '../lib/router.ts';
import { useWrite } from '../lib/write.ts';
import { WriteError } from '../kit/controls.tsx';
import { Icon } from '../kit/icon.tsx';

/** Sets which shared dashboards the reader keeps off their home. */
export const hideTabs = (refs: readonly string[]): Promise<unknown> => send('PUT', '/api/v1/me/prefs', { 'dashboards.hidden': refs });

/** The plus that makes a space's dashboard, which every member gets, on the space's own tab row. */
export function NewDashboard({ workspace }: { readonly workspace: string }) {
  const w = useWrite();
  const [open, setOpen] = useState(false);
  const make = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const name = String(new FormData(e.currentTarget).get('name') ?? '').trim();
    if (name) void w.run<{ href: string }>('POST', '/api/v1/dashboards', { name, workspace }, (r) => navigate(r.href));
  };
  return (
    <details className="hb-new" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="btn sm ghost" aria-label="New dashboard">
        <Icon name="plus" size={14} />
        <span className="lbl">Dashboard</span>
      </summary>
      <div className="menu hb-menu" role="dialog" aria-label="New dashboard">
        <form onSubmit={make}>
          <label>
            Name a dashboard for every member
            <input className="field" name="name" maxLength={120} required placeholder="Its name" autoComplete="off" />
          </label>
          <button className="btn sm primary" disabled={w.busy}>
            Make it
          </button>
        </form>
        <WriteError text={w.error} />
      </div>
    </details>
  );
}

/** Under the switcher's list: a new dashboard of the reader's own, and the spaces' ones they keep off their home. */
function SwitchFoot({ hidden }: { readonly hidden: HomeTabs['hidden'] }) {
  const w = useWrite();
  const [making, setMaking] = useState(false);
  const make = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const name = String(new FormData(e.currentTarget).get('name') ?? '').trim();
    if (name) void w.run<{ href: string }>('POST', '/api/v1/dashboards', { name }, (r) => navigate(r.href));
  };
  const refs = hidden.map((t) => t.ref);
  return (
    <>
      {making ? (
        <form className="hb-make" onSubmit={make}>
          <input className="field" name="name" maxLength={120} required placeholder="Name a new dashboard" aria-label="Name a new dashboard" autoComplete="off" autoFocus />
          <button className="btn sm primary" disabled={w.busy}>
            Make it
          </button>
        </form>
      ) : (
        <button type="button" className="hb-act" onClick={() => setMaking(true)}>
          <Icon name="plus" size={14} />
          New dashboard
        </button>
      )}
      {hidden.length ? <p className="pk-g">Kept off your home</p> : null}
      {hidden.map((t) => (
        <button key={t.ref} type="button" className="hb-act" disabled={w.busy} onClick={() => void w.run('PUT', '/api/v1/me/prefs', { 'dashboards.hidden': refs.filter((h) => h !== t.ref) }, () => navigate(t.href))}>
          <Icon name="eye" size={14} />
          <span className="pk-t">{t.name}</span>
          {t.space ? <small className="pk-note">{t.space}</small> : null}
        </button>
      ))}
      <WriteError text={w.error} />
    </>
  );
}

/** The switcher; `at` is the one open now: `today`, or a dashboard's ref. */
export function HomeSwitch({ tabs, at }: { readonly tabs: HomeTabs; readonly at: string }) {
  const options: PickOption[] = [
    { label: 'Today', href: '/', icon: 'home', pressed: at === 'today' },
    ...tabs.own.map((t): PickOption => ({ label: t.name, href: t.href, icon: 'grid', group: 'Mine', pressed: at === t.ref })),
    ...tabs.shared.map((t): PickOption => ({ label: t.name, href: t.href, icon: 'users', group: 'From my programs', ...(t.space ? { note: t.space } : {}), pressed: at === t.ref })),
  ];
  return <Picker label="Today and your dashboards" options={options} bare tally={options.length > 1} foot={<SwitchFoot hidden={tabs.hidden} />} />;
}
