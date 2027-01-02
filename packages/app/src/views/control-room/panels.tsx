/** The rest of the page, each about whoever the page shows: what waits, the money, the use, what fails, what runs, and what people changed. */
import { useState, type ReactNode } from 'react';
import type { PaneChange, WholeLink } from '../../../../hub/src/web/admin-pane/shape.ts';
import type { Act } from '../../../../hub/src/web/sprout-console/blocks.ts';
import { useDo, useReads } from '../sprout-console/do.ts';
import { ConsoleForm } from '../sprout-console/form.tsx';
import { Bar, Days, Mk, Quiet } from './bits.tsx';
import { active, asks, changesOf, countedIn, cutOf, failing, lately, leftOut, money, nameOf, paceOf, pct, perDay, pl, scoped, sum, told, untold, used, type Shown } from '../../../../hub/src/web/admin-pane/facts.ts';
import { appOf } from '../../../../hub/src/web/admin-pane/person-facts.ts';
import { ToolLogo } from '../../kit/tool-logo.tsx';
import type { Go } from './grid.tsx';
import { Bars, Stand, TrendKey } from './trend.tsx';

interface PanelProps {
  readonly x: Shown;
  readonly go: Go;
}

function Panel({ title, side, full, whole = [], children }: { readonly title: string; readonly side: ReactNode; readonly full?: true; readonly whole?: readonly WholeLink[]; readonly children: ReactNode }) {
  return (
    <section className={`bpan${full ? ' full' : ''}`} aria-label={title}>
      <div className="ph">
        <h2>{title}</h2>
        {side}
      </div>
      {children}
      {whole.length ? (
        <p className="whole">
          {whole.map((l) => (
            <a key={l.href} href={l.href} {...(l.file ? { download: true, 'data-full': true } : {})}>
              {l.label}
            </a>
          ))}
        </p>
      ) : null}
    </section>
  );
}
const Cap = ({ children }: { readonly children: ReactNode }) => <span className="cap">{children}</span>;
const None = ({ children }: { readonly children: ReactNode }) => <p className="bnone">{children}</p>;

function Cuts<T extends string>({ of, on, label, onPick }: { readonly of: readonly T[]; readonly on: T; readonly label: string; readonly onPick: (c: T) => void }) {
  return (
    <div className="cuts" role="group" aria-label={label}>
      {of.map((c) => (
        <button key={c} type="button" aria-pressed={on === c} onClick={() => onPick(c)}>
          {c}
        </button>
      ))}
    </div>
  );
}

export function Needs({ x, go }: PanelProps) {
  return (
    <Panel title={x.m.team === undefined ? 'Needs you' : 'Needs an admin'} side={<Cap>worst first</Cap>}>
      {x.needs.map((n) => (
        <div key={n.id} className="li">
          <Mk is={n.tone === 'bad' ? 'fail' : 'gap'} />
          <b>{n.title}</b>
          {n.act?.open ? (
            <button type="button" className="lnk" onClick={() => go({ sheet: n.act!.open })}>
              {n.act.label}
            </button>
          ) : n.act?.href ? (
            <a className="lnk" href={n.act.href}>
              {n.act.label}
            </a>
          ) : (
            <i />
          )}
          {n.detail ? <p>{n.detail}</p> : null}
        </div>
      ))}
      {x.needs.length ? null : <None>Nothing here waits for {x.m.team === undefined ? 'you' : 'an admin'}.</None>}
    </Panel>
  );
}

const MONEY = ['Day', 'Person', 'Space', 'Model', 'Job', 'Seats'] as const;
type MoneyCut = (typeof MONEY)[number];
/** The seats are bought for the whole organization, so a team has none of its own. */
const TEAM_MONEY = MONEY.filter((c) => c !== 'Seats');
const CUT = { Space: 'space', Model: 'model', Job: 'job' } as const;
/** How many people a panel names. */
const NAMED = 6;

function Seats({ x }: { readonly x: Shown }) {
  const { seats, everybody } = x.m;
  const [form, setForm] = useState(false);
  const reads = useReads();
  const n = x.people.length;
  const uses = everybody && !scoped(x.s) ? everybody.active : x.people.filter(active).length;
  const name = seats.name ?? 'seats';
  const write = seats.form?.kind === 'form' ? seats.form : undefined;
  const could = seats.held === undefined ? 0 : Math.max(0, seats.held - uses);
  return (
    <>
      {everybody && scoped(x.s) ? null : <Bar name="Used AI" v={uses} most={Math.max(n, seats.held ?? 0)} says={`${uses} of ${n}`} />}
      {!scoped(x.s) && seats.held !== undefined ? <Bar name={seats.name ? `${seats.name} seats` : 'Bought seats'} v={seats.held} most={Math.max(n, seats.held)} says={`${seats.held}${seats.price === undefined ? '' : ` at $${seats.price}`}`} /> : null}
      <None>
        {seats.held === undefined ? 'Nobody wrote down how many seats you pay for.' : scoped(x.s) ? `The ${name === 'seats' ? 'seats' : `${name} seats`} are bought for everyone, so they do not narrow.` : `${pl(could, 'seat')} could go${seats.price === undefined ? '' : `, ${money(could * seats.price)} a month`}.`}{' '}
        {write && !reads ? (
          <button type="button" className="lnk" aria-expanded={form} onClick={() => setForm(!form)}>
            {write.label}
          </button>
        ) : null}
      </None>
      {write && form ? <ConsoleForm form={write.form} roster={{}} onClose={() => setForm(false)} /> : null}
    </>
  );
}

export function Money({ x }: { readonly x: Shown }) {
  const [cut, setCut] = useState<MoneyCut>('Day');
  const { m } = x;
  const rows = [...x.people, ...x.apart];
  const [u, r] = [sum(rows.map(used)), sum(rows.map(told))];
  const days = perDay(m, rows.map((p) => p.spend));
  const pace = paceOf(m, days);
  const dark = m.computers ? x.people.filter((p) => untold(p) >= 0.005 && !p.sent) : [];
  const out = leftOut(x);
  const says = [
    ...(out ? [`This leaves out ${pl(out, 'person', 'people')} whose own numbers are not yours to see.`] : []),
    ...(!pace ? [] : [`About ${money(pace)} by the end of ${m.monthName} at this pace.`]),
    ...(dark.length ? [`${money(sum(dark.map(untold)))} of what was not reported is from ${pl(dark.length, 'person', 'people')} whose computers send Tally nothing.`] : []),
    ...(m.computers?.over && !scoped(x.s) ? [m.computers.over] : []),
  ];
  const body = (): ReactNode => {
    if (cut === 'Day')
      return (
        <>
          <Days days={m.days} values={days} told={perDay(m, rows.map((p) => p.rep))} seen={perDay(m, rows.map((p) => p.seen ?? []))} says="Money used and reported each day" />
          <div className="bkey">
            <span><i className="told" />reported to the hub</span>
            {m.computers ? <span><i className="seen" />only their computer reported it</span> : null}
            <span><i className="lost" />used, not reported</span>
          </div>
          {says.length ? <None>{says.join(' ')}</None> : null}
        </>
      );
    if (cut === 'Seats') return <Seats x={x} />;
    if (cut === 'Person') {
      const shut = x.people.filter((p) => p.hidden).length;
      const top = [...x.people].filter((p) => used(p) >= 0.005).sort((a, b) => used(b) - used(a)).slice(0, NAMED);
      return top.length ? [...top.map((p) => <Bar key={p.id} name={p.name} v={used(p)} most={used(top[0]!)} told={told(p)} says={p.limit !== null && Math.abs(p.counted - used(p)) < 0.5 ? `${money(used(p))} of ${money(p.limit)}` : money(used(p))} />), shut ? <None key="shut">{pl(shut, 'more person', 'more people')}, whose own numbers are not yours to see.</None> : null] : <None>{shut ? 'What each of these people used is not yours to see.' : 'Nobody here used any.'}</None>;
    }
    const lines = cutOf(rows, CUT[cut]);
    return lines.length ? lines.map((l) => <Bar key={l.name} name={l.name} v={l.usd} most={Math.max(...lines.map((o) => o.usd))} says={money(l.usd)} />) : <None>Nothing was used.</None>;
  };
  return (
    <Panel title="Money" whole={m.whole.money} side={<Cuts of={m.team === undefined ? MONEY : TEAM_MONEY} on={cut} label="How the money is cut" onPick={setCut} />}>
      <p className="lead">
        {money(u)} <Quiet>used in {m.monthName}{u - r >= 1 ? <>, <span className="bad">{money(u - r)} never reported</span></> : u ? ', all of it reported' : ''}</Quiet>
      </p>
      {body()}
    </Panel>
  );
}

const USE = ['Day', 'Rollout', 'Went quiet', 'Answers'] as const;
type UseCut = (typeof USE)[number];
/** The answers are rated for the whole organization together. */
const TEAM_USE = USE.filter((c) => c !== 'Answers');

/** The short form that writes to everyone who went quiet. */
function Tip({ act }: { readonly act: Act }) {
  const [open, setOpen] = useState(false);
  const reads = useReads();
  if (act.kind !== 'form' || reads) return null;
  return (
    <>
      <None>
        <button type="button" className="lnk" aria-expanded={open} onClick={() => setOpen(!open)}>
          {act.label}
        </button>
      </None>
      {open ? <ConsoleForm form={act.form} roster={{}} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

export function Use({ x, go }: PanelProps) {
  const [cut, setCut] = useState<UseCut>('Day');
  const { m, people } = x;
  const all = m.everybody;
  const asked = all ? all.asked : perDay(m, people.map((p) => p.asked));
  const every = countedIn(m);
  const n = all ? every.length : people.length;
  const once = all ? all.active : people.filter(asks).length;
  const quiet = people.filter((p) => p.quiet);
  const body = (): ReactNode => {
    if (cut === 'Day') return <Days days={m.days} values={asked} says="Questions asked each day" />;
    if (cut === 'Rollout') {
      const signed = (all ? every : people).filter((p) => !p.invited).length;
      const week = all ? all.week : people.filter(lately).length;
      return ([['On the list', n], ['Signed in', signed], ['Asked once', once], ['Asked this week', week]] as const).map(([name, v]) => <Bar key={name} name={name} v={v} most={n} says={v.toLocaleString('en-US')} />);
    }
    if (cut === 'Went quiet') {
      if (all && !(m.team && quiet.length)) return <None>Who went quiet shows to a Platform admin or an organization reader.</None>;
      return quiet.length ? (
        <>
        {quiet.slice(0, NAMED).map((p) => (
          <div key={p.id} className="li">
            <i />
            <button type="button" className="lnk" onClick={() => go({ sheet: `person:${p.id}` })}>
              {p.name}
            </button>
            <span className="mut">{nameOf(m, 'dept', p.depts[0])}</span>
          </div>
        ))}
        {quiet.length > NAMED ? <None>And {pl(quiet.length - NAMED, 'more person', 'more people')}.</None> : null}
        {m.tip && !scoped(x.s) ? <Tip act={m.tip} /> : null}
        </>
      ) : (
        <None>Everyone who started still asks.</None>
      );
    }
    return m.answers.length ? (
      <>
        {m.answers.map((a) => (
          <Bar key={a.name} name={a.name} v={a.share} most={1} says={pct(a.share)} />
        ))}
        {scoped(x.s) ? <None>For everyone; answers do not narrow.</None> : null}
      </>
    ) : (
      <None>No answer was rated or checked in 30 days.</None>
    );
  };
  return (
    <Panel title="Use" whole={m.whole.use} side={<Cuts of={m.team === undefined ? USE : TEAM_USE} on={cut} label="How use is cut" onPick={setCut} />}>
      <p className="lead">
        {once} of {n} <Quiet>people asked something, {pl(sum(asked), 'question')}{all && scoped(x.s) ? `, ${m.team === undefined ? 'everyone' : 'the team'} together` : ''}</Quiet>
      </p>
      {body()}
    </Panel>
  );
}

export function Fails({ x, go }: PanelProps) {
  const f = failing(x);
  const top = f.tools.slice(0, NAMED);
  return (
    <Panel title="What fails" whole={x.m.whole.fails} side={<Cap>{x.m.everybody ? `by tool, ${x.m.team === undefined ? 'everyone' : 'the team'} together` : 'by tool, trouble first'}</Cap>}>
      <p className="lead">
        {pct(f.n ? f.fails / f.n : 0)} <Quiet>of {f.n.toLocaleString('en-US')} calls failed in two weeks</Quiet>
      </p>
      {top.length ? (
        <div className="trends">
          <div className="tw hdx">
            <span>Tool</span>
            <span>Last 14 days</span>
            <span>Now</span>
          </div>
          {top.map((t) => (
            <button key={t.id} type="button" className="tw" aria-label={`Narrow to ${t.name}`} onClick={() => go({ tool: x.s.tool === t.id ? undefined : t.id })}>
              <span className="nm">
                <ToolLogo app={appOf(x.m, t.id)} size={20} />
                <span>
                  {t.name}
                  {t.hit ? <small>{pl(t.hit, 'person', 'people')}</small> : null}
                </span>
              </span>
              <Bars t={t.trend} days={x.m.lately} size="row" />
              <Stand t={t.trend} days={x.m.lately} />
            </button>
          ))}
          <TrendKey />
        </div>
      ) : (
        <None>{f.n ? 'Nothing failed.' : 'No calls were counted.'}</None>
      )}
    </Panel>
  );
}

export function Runs({ x, go }: PanelProps) {
  return (
    <Panel title="What runs" whole={x.m.whole.runs} side={<Cap>{scoped(x.s) ? 'the hub is shared, so this does not narrow' : 'press one to open and change it'}</Cap>} full>
      <div className="runs">
        {x.m.parts.map((q) => (
          <button key={q.id} type="button" onClick={() => go({ sheet: `part:${q.id}` })}>
            <Mk is={q.tone === 'bad' ? 'fail' : q.tone === 'warn' ? 'gap' : 'use'} />
            <span>
              <b>{q.name}</b> <span className={q.tone || 'mut'}>{q.line}</span>
            </span>
            <span className="num">{q.n}</span>
          </button>
        ))}
      </div>
    </Panel>
  );
}

function Undo({ c }: { readonly c: PaneChange }) {
  const { busy, run } = useDo();
  const u = c.undo;
  if (!u) return <span />;
  return (
    <button type="button" className="lnk" disabled={busy} onClick={() => void run({ method: u.method, url: u.url, confirm: u.puts, done: 'Undone.' })}>
      {u.label}
    </button>
  );
}

export function Changed({ x }: { readonly x: Shown }) {
  const list = changesOf(x);
  return (
    <Panel title="Changed by people" whole={x.m.whole.changed} side={<Cap>this week</Cap>} full>
      {list.map((c) => (
        <div key={c.id} className="chg">
          <span className="mut">{c.when}</span>
          <span>
            {c.who} {c.what}
          </span>
          <Undo c={c} />
        </div>
      ))}
      {list.length ? null : <None>No one changed anything here this week.</None>}
    </Panel>
  );
}
