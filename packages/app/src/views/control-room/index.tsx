/**
 * The Control room (VAN-5048): one page that says who has what, what it
 * costs, what fails, and what runs. Everything on it is about whoever the
 * address narrows it to, so a link opens the same view for the next admin,
 * and narrowing asks the hub for nothing. Whoever looks after one team gets
 * the page of that team alone, without the parts the whole hub shares.
 */
import { usePhone } from '../../frame/page-bar.ts';
import { useMemo } from 'react';
import { paneHref, scopeOf, type Scope } from '../../../../hub/src/web/admin-pane/paths.ts';
import type { PaneModel } from '../../../../hub/src/web/admin-pane/shape.ts';
import { PageTitle } from '../../kit/marks.tsx';
import { usePref } from '../../lib/pref.ts';
import { navigate, useHere } from '../../lib/router.ts';
import { sentence, shownOf } from '../../../../hub/src/web/admin-pane/facts.ts';
import { Grid, type Go } from './grid.tsx';
import { Changed, Fails, Money, Needs, Runs, Use } from './panels.tsx';
import { PopButton } from './pop.tsx';
import { SideSheet } from './sheet.tsx';
import { Toolbar } from './toolbar.tsx';

/** What changes only how the page is drawn takes the address's place, so Back leaves the page. */
const QUIET: ReadonlySet<string> = new Set<keyof Scope>(['across', 'by', 'sort']);

export function ControlRoomView({ view: m }: { readonly view: PaneModel }) {
  const here = useHere();
  const s = useMemo(() => scopeOf(new URLSearchParams(here.split('?')[1] ?? '')), [here]);
  const x = useMemo(() => shownOf(m, s), [m, s]);
  const phone = usePhone();
  const [off, setOff] = usePref('control.columns');
  const hidden = useMemo(() => new Set(off), [off]);
  const go: Go = (to) => navigate(paneHref({ ...s, ...to }), { replace: Object.keys(to).every((k) => QUIET.has(k)) });
  const month = (
    <PopButton label={m.months.find((o) => o.key === m.month)?.label ?? m.monthName}>
      {m.months.map((o) => (
        <button key={o.key} type="button" aria-current={o.key === m.month || undefined} onClick={() => go({ month: o.key === m.months[0]!.key ? undefined : o.key })}>
          {o.label}
        </button>
      ))}
    </PopButton>
  );
  return (
    <div className="op">
      <div className="hd">
        <div className="say">
          <PageTitle>{sentence(x)}</PageTitle>
        </div>
        {phone ? null : <div className="rt">{month}</div>}
      </div>
      <Toolbar {...(phone ? { month } : {})} x={x} go={go} hidden={hidden} onHide={(ids) => void setOff([...ids])} />
      <div className="pane">
        <section className="gridbox" aria-label="Who has what">
          <Grid x={x} go={go} hidden={hidden} />
          {m.says.map((t) => (
            <p key={t} className="says">
              {t}
            </p>
          ))}
        </section>
        <div className="bside">
          <div className="bpans">
            <Needs x={x} go={go} />
            <Money x={x} />
          </div>
        </div>
        <div className="brest">
          <div className="bpans">
            <Use x={x} go={go} />
            <Fails x={x} go={go} />
          </div>
        </div>
        {m.team === undefined ? (
          <div className="base">
            <div className="bpans">
              <Runs x={x} go={go} />
              <Changed x={x} />
            </div>
          </div>
        ) : null}
      </div>
      {s.sheet ? <SideSheet m={m} at={s.sheet} go={go} close={() => navigate(paneHref({ ...s, sheet: undefined }), { replace: true })} /> : null}
    </div>
  );
}
