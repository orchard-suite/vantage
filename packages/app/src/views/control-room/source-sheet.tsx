/** One source of instructions, over the page (VAN-5048): what it says, the tools and skills that come with it, who gets it, and who should and does not. */
import type { ReactNode } from 'react';
import { nameOf, pl } from '../../../../hub/src/web/admin-pane/facts.ts';
import { adminPersonHref } from '../../../../hub/src/web/admin-pane/paths.ts';
import { both, firstOf, toolName } from '../../../../hub/src/web/admin-pane/person-facts.ts';
import type { SourcePage } from '../../../../hub/src/web/admin-pane/person-shape.ts';
import type { PaneReads, PaneSource } from '../../../../hub/src/web/admin-pane/reads-shape.ts';
import type { PaneModel, PanePerson } from '../../../../hub/src/web/admin-pane/shape.ts';
import { sproutHref } from '../../../../hub/src/web/sprout-paths.ts';
import { CallText, giving, SheetLine, WithAct } from './acts.tsx';
import { YES } from './cells.tsx';
import type { Go } from './grid.tsx';
import { n } from './meter.tsx';
import { capital } from './reads-cells.tsx';
import { Words } from './words.tsx';

/** How many people a sheet names one by one before it says the rest as a count. */
const NAMED = 4;
const ROWS = 12;

const Check = () => <span className="m">{YES}</span>;
const OpenPerson = ({ p, label = 'Open' }: { readonly p: PanePerson; readonly label?: string }) => (
  <a className="lnk" href={adminPersonHref(p.id)}>
    {label}
  </a>
);

/** The page a source is for, from the top: Technology › Platform. */
function placeOf(m: PaneModel, id: string): string {
  const out: string[] = [];
  for (let d = m.departments.find((x) => x.id === id); d && out.length < 12; d = m.departments.find((x) => x.id === d!.parent)) out.unshift(d.name);
  return out.join(' › ');
}
function whomSaid(m: PaneModel, s: PaneSource): string {
  const place = s.dept && placeOf(m, s.dept);
  const whom = place && s.whom === `Everyone in ${nameOf(m, 'dept', s.dept)}` ? `For everyone in ${place}` : s.kind === 'org' ? 'For everyone' : s.whom;
  const wrote = s.version && s.chars ? ` ${s.by ? `${s.by} wrote version ${s.version}` : `Version ${s.version}`}${s.on ? `, ${s.on}` : ''}.` : '';
  return `${whom}.${wrote}`;
}

/** Whoever should have it and does not, and whose computer still reads an older version. */
function Flags({ m, reads, s, page, go }: { readonly m: PaneModel; readonly reads: PaneReads; readonly s: PaneSource; readonly page: SourcePage | undefined; readonly go: Go }) {
  const of = (id: string): readonly PanePerson[] => m.people.filter((p) => p.id === id);
  const miss = s.miss.flatMap(of);
  const old = m.people.flatMap((p) => (reads.people[p.id]?.old ?? []).filter((o) => o.source === s.id).map((o) => ({ p, o })));
  const place = nameOf(m, 'dept', s.dept) ?? s.name;
  const lacks = `${s.chars ? 'no words' : 'nothing'}${s.tools.length ? ', no tools' : ''}`;
  return (
    <>
      {miss.length > NAMED ? (
        <p className="flag">
          {pl(miss.length, 'person', 'people')} in {place} do not get it.{' '}
          <button type="button" className="lnk" onClick={() => go({ across: 'reads', list: 'words', dept: s.dept, sheet: undefined })}>
            Show them
          </button>
        </p>
      ) : (
        miss.map((p) => {
          const give = m.gives ? s.tools.filter((t) => !p.hold[t] && p.waits?.[t] === undefined && m.tools.some((x) => x.id === t && x.gives)) : [];
          return (
            <p key={p.id} className="flag">
              {firstOf(p)} is in {place} and does not get it: {lacks}. {give.length ? <CallText className="lnk" label="Give the tools" call={giving([`user:${p.id}`], { give })} /> : <OpenPerson p={p} />}
            </p>
          );
        })
      )}
      {old.slice(0, NAMED).map(({ p, o }) => {
        const ask = page?.reread[p.id];
        return (
          <p key={`${p.id}:${o.machine}`} className="flag">
            {firstOf(p)}'s computer still reads version {o.version}. It asks again when a session starts there. {ask?.kind === 'call' ? <CallText className="lnk" label={ask.label} call={ask} /> : null}
          </p>
        );
      })}
      {old.length > NAMED ? (
        <p className="flag">
          {n(old.length - NAMED)} more computers still read an old version.{' '}
          <button type="button" className="lnk" onClick={() => go({ across: 'reads', list: 'old', sheet: undefined })}>
            Show them
          </button>
        </p>
      ) : null}
    </>
  );
}

const H3 = ({ children, act }: { readonly children: ReactNode; readonly act?: ReactNode }) => (
  <h3>
    {children} {act ? <small>{act}</small> : null}
  </h3>
);

function Says({ s, page }: { readonly s: PaneSource; readonly page: SourcePage | undefined }) {
  if (!page || s.kind === 'own' || s.kind === 'hand') return null;
  return (
    <>
      <WithAct className="h3" act={page.acts[0]} roster={page.roster ?? {}}>
        {(act) => <H3 act={act}>{page.texts.length > 1 || s.kind === 'personas' || s.kind === 'spaces' ? 'What each says' : 'What it says'}</H3>}
      </WithAct>
      {page.texts.length ? null : <p className="noneyet">{s.kind === 'spaces' ? 'No space adds words of its own.' : 'Nobody wrote it yet.'}</p>}
      {page.texts.map((t) => (
        <div key={t.name} className="tx">
          {page.texts.length > 1 || s.kind === 'personas' || s.kind === 'spaces' ? (
            <b>
              {t.href ? <a href={t.href}>{t.name}</a> : t.name} <small className="mut">{t.chars ? `${n(t.chars)} characters` : 'It adds no words'}</small>
            </b>
          ) : null}
          {t.text ? <Words text={t.text} unit=" characters" /> : t.sub ? <p className="mut">{t.sub}</p> : null}
        </div>
      ))}
    </>
  );
}

function Tools({ m, reads, s, go }: { readonly m: PaneModel; readonly reads: PaneReads; readonly s: PaneSource; readonly go: Go }) {
  if (!s.tools.length) return null;
  const here = m.people.filter((p) => reads.people[p.id]?.from.includes(s.id));
  return (
    <>
      <H3 act="used in 30 days">Tools that come with it</H3>
      {s.tools.map((t) => {
        const has = here.filter((p) => p.hold[t]);
        const counted = has.some((p) => p.hold[t]![0] !== null);
        const taken = here.filter((p) => reads.people[p.id]!.taken.some((x) => x.tool === t)).map((p) => p.name);
        const from = taken.length ? `. Taken from ${taken.length > 2 ? pl(taken.length, 'person', 'people') : both(taken)}` : '';
        return (
          <SheetLine
            key={t}
            mark={<Check />}
            name={
              <>
                {toolName(m, t)}
                <small className="mut">{`${n(has.length)} hold it, ${counted ? `${n(has.filter((p) => p.hold[t]![0]).length)} used it` : 'use not counted'}${from}`}</small>
              </>
            }
            act={
              m.tools.some((x) => x.id === t) ? (
                <button type="button" onClick={() => go({ sheet: `tool:${t}` })}>
                  Open
                </button>
              ) : null
            }
          />
        );
      })}
    </>
  );
}

/** A skill as a person reads its name: Plan an apply. */
const skillName = (id: string): string => capital(id.slice(id.lastIndexOf(':') + 1).replaceAll('-', ' '));

function Skills({ s }: { readonly s: PaneSource }) {
  if (!s.skills.length) return null;
  return (
    <>
      <H3>Skills that come with it</H3>
      {s.skills.map((k) => (
        <SheetLine key={k} mark={<Check />} name={skillName(k)} act={<a className="lnk" href={sproutHref('agents')}>Read</a>} />
      ))}
    </>
  );
}

/** Who gets it: a department and its builders, or, for what differs by person, each person it reaches. */
function Who({ m, reads, s, go }: { readonly m: PaneModel; readonly reads: PaneReads; readonly s: PaneSource; readonly go: Go }) {
  const all = m.people.filter((p) => reads.people[p.id]);
  const of = (p: PanePerson): (typeof reads.people)[string] => reads.people[p.id]!;
  const line = (p: PanePerson, says: string): ReactNode => <SheetLine key={p.id} mark={<i />} name={<>{p.name}<small className="mut">{says}</small></>} act={<OpenPerson p={p} />} />;
  if (s.kind === 'own') {
    const most = all.filter((p) => of(p).own).sort((a, b) => of(b).own! - of(a).own!);
    return (
      <>
        <H3 act={most.length > ROWS ? `the ${ROWS} longest` : undefined}>Who wrote some</H3>
        {most.slice(0, ROWS).map((p) => line(p, `${n(of(p).own!)} characters`))}
      </>
    );
  }
  if (s.kind === 'hand') {
    const given = all.flatMap((p) => of(p).given.map((g) => ({ p, g })));
    return (
      <>
        <H3>Who was given what</H3>
        {given.slice(0, ROWS * 2).map(({ p, g }) => (
          <SheetLine key={`${p.id}:${g.tool}`} mark={<Check />} name={<>{toolName(m, g.tool)} to {p.name}<small className="mut">{[g.by ? `By ${g.by}` : 'By hand', g.on].filter(Boolean).join(', ')}</small></>} act={<OpenPerson p={p} />} />
        ))}
      </>
    );
  }
  if (s.kind === 'personas') {
    const by = new Map<string, number>();
    for (const p of all) by.set(of(p).persona ?? 'default', (by.get(of(p).persona ?? 'default') ?? 0) + 1);
    return (
      <>
        <H3>Who starts on each</H3>
        {[...by].sort((a, b) => b[1] - a[1]).map(([name, count]) => (
          <SheetLine key={name} mark={<i />} name={<>{name.charAt(0).toUpperCase() + name.slice(1)}<small className="mut">{pl(count, 'person', 'people')}</small></>} act={<button type="button" onClick={() => go({ across: 'reads', sort: 'persona', sheet: undefined })}>Show them</button>} />
        ))}
      </>
    );
  }
  if (s.kind === 'spaces') return null;
  const total = s.has + s.miss.length;
  return (
    <>
      <H3 act={<a className="lnk" href={sproutHref('apps')}>Change who</a>}>Who gets it</H3>
      <SheetLine
        mark={<i />}
        name={
          <>
            {s.whom}
            <small className="mut">{s.miss.length ? `${n(s.has)} of ${pl(total, 'person', 'people')}` : pl(s.has, 'person', 'people')}</small>
          </>
        }
        act={
          <button type="button" onClick={() => go(s.dept ? { across: 'reads', dept: s.dept, sheet: undefined } : { across: 'reads', sort: `-source:${s.id}`, sheet: undefined })}>
            Show them
          </button>
        }
      />
      {s.builders.length ? <SheetLine mark={<i />} name={<>{pl(s.builders.length, 'builder')}<small className="mut">{s.builders.join(', ')}</small></>} act={<a className="lnk" href={sproutHref('agents')}>Open</a>} /> : null}
    </>
  );
}

export function SourceSheet({ m, reads, s, page, go }: { readonly m: PaneModel; readonly reads: PaneReads; readonly s: PaneSource; readonly page: SourcePage | undefined; readonly go: Go }) {
  const [tools, skills] = [s.tools.length, s.skills.length];
  const total = s.has + s.miss.length;
  const upTo = s.kind === 'personas' || s.kind === 'spaces' || s.kind === 'own';
  return (
    <>
      <p className="mut">{whomSaid(m, s)}</p>
      <Flags m={m} reads={reads} s={s} page={page} go={go} />
      <div className="big">
        <span>
          <b>{n(s.has)}</b>
          <span className="mut">{s.miss.length ? `of ${pl(total, 'person', 'people')}` : s.has === 1 ? 'person' : 'people'}</span>
        </span>
        {s.kind === 'hand' ? null : (
          <span>
            <b>{n(s.chars)}</b>
            <span className="mut">{upTo ? 'characters at most' : 'characters'}</span>
          </span>
        )}
        {tools || skills ? (
          <span>
            <b>{n(tools)}</b>
            <span className="mut">
              {tools === 1 ? 'tool' : 'tools'}
              {skills ? `, ${pl(skills, 'skill')}` : ''}
            </span>
          </span>
        ) : null}
      </div>
      <Says s={s} page={page} />
      {s.kind === 'hand' ? null : <Tools m={m} reads={reads} s={s} go={go} />}
      <Skills s={s} />
      <Who m={m} reads={reads} s={s} go={go} />
      {s.kind === 'own' ? <p className="mut">Nobody's own words are shown here. A System admin or a Platform admin opens one person's on that person's page, and each opening goes in Changes.</p> : null}
    </>
  );
}
