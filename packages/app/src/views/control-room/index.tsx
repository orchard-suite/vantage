/**
 * The Control room (VAN-5048): one page that says who has what, what it
 * costs, what fails, and what runs. Everything on it is about whoever the
 * address narrows it to, so a link opens the same view for the next admin,
 * and narrowing asks the hub for nothing. Whoever looks after one team gets
 * the page of that team alone, without the parts the whole hub shares.
 */
import { usePhone } from '../../frame/page-bar.ts';
import { useMemo } from 'react';
import { adminPersonHref, NAMES, paneHref, personAtPath, scopeOf, type Scope } from '../../../../hub/src/web/admin-pane/paths.ts';
import type { PaneModel } from '../../../../hub/src/web/admin-pane/shape.ts';
import { PageTitle } from '../../kit/marks.tsx';
import { usePref } from '../../lib/pref.ts';
import { navigate, useHere } from '../../lib/router.ts';
import { sentence, shownOf, type Shown } from '../../../../hub/src/web/admin-pane/facts.ts';
import { Grid, type Go } from './grid.tsx';
import { Changed, Fails, Money, Needs, Runs, Use } from './panels.tsx';
import { PersonView } from './person.tsx';
import { PopButton } from './pop.tsx';
import { ReadList, Sources } from './reads-list.tsx';
import { SideSheet } from './sheet.tsx';
import { Toolbar } from './toolbar.tsx';

/** What changes only how the page is drawn takes the address's place, so Back leaves the page. */
const QUIET: ReadonlySet<string> = new Set<keyof Scope>(['across', 'by', 'sort']);

/** Everybody, or one person: a person's page is an address of its own, drawn from the same model, so it opens without waiting. */
export function ControlRoomView({ view: m }: { readonly view: PaneModel }) {
  const [path = '', query = ''] = useHere().split('?');
  const person = personAtPath(path);
  return person === undefined ? <Everyone m={m} query={query} /> : <PersonView m={m} id={person} query={query} />;
}

function Everyone({ m, query }: { readonly m: PaneModel; readonly query: string }) {
  const s = useMemo(() => scopeOf(new URLSearchParams(query)), [query]);
  const x = useMemo(() => shownOf(m, s), [m, s]);
  const phone = usePhone();
  const [off, setOff] = usePref('control.columns');
  const hidden = useMemo(() => new Set(off), [off]);
  const reads = s.across === 'reads' ? m.reads : undefined;
  // A team's reader opens a person over the page: what a person's own page holds is the whole hub's.
  const personOf = (sheet: string | undefined): string | undefined => (m.team === undefined && sheet?.startsWith('person:') ? sheet.slice('person:'.length) : undefined);
  const go: Go = (to) => navigate(personOf(to.sheet) !== undefined ? adminPersonHref(personOf(to.sheet)!, { month: s.month }) : paneHref({ ...s, ...to }), { replace: Object.keys(to).every((k) => QUIET.has(k)) });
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
    <div className={`op${m.reads ? ' four' : ''}${reads ? ' ad' : ''}`}>
      <div className="hd">
        <div className="say">
          <PageTitle>{sentence(x)}</PageTitle>
        </div>
        {phone || reads ? null : <div className="rt">{month}</div>}
      </div>
      <Toolbar {...(phone && !reads ? { month } : {})} x={x} go={go} hidden={hidden} onHide={(ids) => void setOff([...ids])} />
      <div className={reads ? undefined : 'pane'}>
        <section className="gridbox" aria-label={reads ? 'Who reads what' : 'Who has what'}>
          {reads && phone ? <ReadList x={x} reads={reads} /> : <Grid x={x} go={go} hidden={hidden} />}
          {m.names?.length ? (
            <p className="says">
              {m.names.length === 1 ? 'One more name' : `${m.names.length.toLocaleString('en-US')} more names`} came from an issue tracker and {m.names.length === 1 ? 'is' : 'are'} not counted.{' '}
              <button type="button" className="lnk" onClick={() => go({ sheet: NAMES })}>
                See {m.names.length === 1 ? 'it' : 'them'}
              </button>
            </p>
          ) : null}
          {m.says.map((t) => (
            <p key={t} className="says">
              {t}
            </p>
          ))}
        </section>
        {reads ? <Sources m={m} s={s} reads={reads} /> : <Panels x={x} go={go} />}
      </div>
      {s.sheet ? <SideSheet m={m} at={s.sheet} go={go} close={() => navigate(paneHref({ ...s, sheet: undefined }), { replace: true })} /> : null}
    </div>
  );
}

/** What stands beside and under the grid: what waits, what it costs, what fails, what runs, and what changed. */
function Panels({ x, go }: { readonly x: Shown; readonly go: Go }) {
  return (
    <>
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
      {x.m.team === undefined ? (
        <div className="base">
          <div className="bpans">
            <Runs x={x} go={go} />
            <Changed x={x} />
          </div>
        </div>
      ) : null}
    </>
  );
}
