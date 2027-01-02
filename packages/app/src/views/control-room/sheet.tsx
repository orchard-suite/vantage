/**
 * Everything about one tool, one source of instructions, one part of the
 * hub, or, on a team's own page, one person, over the page. What the page holds already draws at once; its acts, and the rows
 * the hub reads only for a sheet, come a moment after.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { NAMES, NO_TEAM } from '../../../../hub/src/web/admin-pane/paths.ts';
import type { PaneModel, PanePerson, PaneTeam, PaneTool, Sheet, SheetGroup } from '../../../../hub/src/web/admin-pane/shape.ts';
import { ActsContext, Toast, useActs, useToast } from '../../lib/acts.tsx';
import { get } from '../../lib/api.ts';
import { useReads } from '../sprout-console/do.ts';
import { CallText, giving, HeadActs, SheetLine } from './acts.tsx';
import { Days, Mk } from './bits.tsx';
import type { SourcePage } from '../../../../hub/src/web/admin-pane/person-shape.ts';
import { calls, deptPath, fails, inTeam, kin, lastWords, markOf, money, nameOf, pl, showsOwn, sum, told, untold, used } from '../../../../hub/src/web/admin-pane/facts.ts';
import { callsIn, failedIn, together } from '../../../../hub/src/web/admin-pane/trend.ts';
import type { Go } from './grid.tsx';
import { Bars, Stand } from './trend.tsx';
import { SourceSheet } from './source-sheet.tsx';

const ROLE = { owner: 'Owns', edit: 'Can edit', read: 'Can read' } as const;
const RUNS = { both: 'in Sprout and on their own computer', sprout: 'in Sprout', computer: 'on their own computer' } as const;
const FAILING = 8;
/** How many rows of a part show before the rest is asked for. */
const ROWS = 12;
const READS = 'pane-sheet';

/** What the hub adds to a sheet: the acts and rows of a person, a tool, or a part, or what a source of instructions says. */
const useSheet = (at: string): { readonly sheet?: Sheet; readonly source?: SourcePage; readonly refused?: string } => {
  const [kind, id] = split(at);
  const url = `/api/v1/admin/pane/${kind}${id ? `/${encodeURIComponent(id)}` : ''}`;
  const q = useQuery({ queryKey: [READS, at], queryFn: async ({ signal }): Promise<{ readonly sheet: Sheet } | { readonly source: SourcePage }> => (kind === 'source' ? { source: await get<SourcePage>(url, signal) } : { sheet: await get<Sheet>(url, signal) }), retry: false });
  return { ...q.data, ...(q.error ? { refused: q.error.message } : {}) };
};
const split = (at: string): readonly [string, string] => {
  const i = at.indexOf(':');
  return i < 0 ? [at, ''] : [at.slice(0, i), at.slice(i + 1)];
};

const H3 = ({ children, note }: { readonly children: ReactNode; readonly note?: ReactNode }) => (
  <h3>
    {children} {note === undefined ? null : <small>{note}</small>}
  </h3>
);
function Big({ of }: { readonly of: readonly (readonly [string | number, string])[] }) {
  return (
    <div className="big">
      {of.map(([n, says]) => (
        <span key={says}>
          <b>{n}</b>
          <span className="mut">{says}</span>
        </span>
      ))}
    </div>
  );
}
const both = (list: readonly string[]): string => (list.length < 2 ? (list[0] ?? '') : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`);

/** Whether a tool can be given to, or taken from, one person or a whole team here. */
const forPerson = (m: PaneModel, t: PaneTool): boolean => m.gives && !!t.gives;
const forTeam = (m: PaneModel, t: PaneTool, team: PaneTeam): boolean => forPerson(m, t) && team.id !== NO_TEAM;

function Person({ m, p, sheet }: { readonly m: PaneModel; readonly p: PanePerson; readonly sheet: Sheet | undefined }) {
  const teams = p.teams.flatMap((t) => nameOf(m, 'team', t) ?? []);
  const have = m.tools.filter((t) => p.hold[t.id]);
  const not = m.tools.filter((t) => !p.hold[t.id]);
  const open = m.spaces.filter((w) => p.spaces[w.id]);
  const use = showsOwn(m, p);
  const counted = have.some((t) => p.hold[t.id]![0] !== null);
  const me = [`user:${p.id}`];
  const gaps = m.tools.filter((t) => p.gaps.includes(t.id));
  const gives = gaps.filter((t) => forPerson(m, t) && p.waits?.[t.id] === undefined);
  const same = Math.abs(p.counted - used(p)) < 0.5;
  const limit = p.limit === null ? 'used, no limit' : !use ? `used, limit ${money(p.limit)}` : same ? `of ${money(p.limit)} limit` : `used, ${money(p.counted)} of a ${money(p.limit)} limit`;
  return (
    <>
      <p className="mut">
        {[p.title, deptPath(m, p), ...teams].filter(Boolean).join(', ')}. {p.role}.{p.left ? '' : `${p.invited ? ' Never signed in.' : ''}${use && (p.last !== null || !p.invited) ? ` Last used AI: ${lastWords(p)}.` : ''}`}
      </p>
      {sheet?.sum || sheet?.says ? <p className="mut">{[sheet.sum, sheet.says].filter(Boolean).join(' ')}</p> : null}
      {p.left && (have.length || open.length) ? (
        <p className="flag b">
          They left and still hold {both([have.length ? pl(have.length, 'tool') : '', open.length ? pl(open.length, 'space') : ''].filter(Boolean))}. {m.gives && have.length ? <CallText className="lnk" label="Take them all" call={giving(me, { take: 'all' }, `Take every tool back from ${p.name}?`)} /> : null}
        </p>
      ) : null}
      {gaps.length ? (
        <p className="flag">
          {kin(m) === 'department' ? <>The rest of {nameOf(m, 'dept', p.depts[0])}</> : 'The rest of their team'} has {both(gaps.map((t) => t.name))}. They do not. {gives.length ? <CallText className="lnk" label="Give it" call={giving(me, { give: gives.map((t) => t.id) })} /> : null}
        </p>
      ) : null}
      {p.hidden ? <p className="mut">What they used and cost is not yours to see.</p> : <Big of={[[money(used(p)), limit], [money(untold(p)), 'not reported'], ...(use ? [[fails(p).toLocaleString('en-US'), `of ${pl(calls(p), 'call')} failed`] as const] : [])]} />}
      {used(p) ? <Days small days={m.days} values={p.spend} told={p.rep} seen={p.seen} says={`${money(used(p))} used, ${money(told(p))} reported`} /> : null}
      {p.sent ? <p className="mut">Their computers sent Tally {money(p.sent)} of agent work. Their agents reported {money(p.said ?? 0)} here.</p> : null}
      {sheet ? <HeadActs acts={sheet.acts} roster={sheet.roster ?? {}} /> : null}
      <H3 note={`${have.length} of ${m.tools.length} held${counted ? `, ${have.filter((t) => p.hold[t.id]![0]).length} used in 30 days` : ''}`}>Tools</H3>
      {[...have, ...not].map((t) => {
        const h = p.hold[t.id];
        const k = markOf(p, t.id);
        const at = h ? undefined : p.waits?.[t.id];
        if (at !== undefined) return <SheetLine key={t.id} mark={<Mk is={k} />} name={t.name} dim line="waits for a second yes" act={at ? <a className="lnk" href={at}>Decide</a> : null} />;
        return <SheetLine key={t.id} mark={<Mk is={k} />} name={t.name} dim={!h} tone={k === 'fail' ? 'bad' : undefined} line={h ? (h[0] === null ? 'use not counted' : h[0] ? `${pl(h[0], 'use')}${h[1] ? `, ${h[1]} failed` : ''}` : 'not used') : ''} act={forPerson(m, t) && (h || !p.left) ? <CallText label={h ? 'Take' : 'Give'} call={giving(me, h ? { take: [t.id] } : { give: [t.id] })} /> : null} />;
      })}
      {p.left && !open.length ? null : (
        <>
          <H3 note={open.length}>{m.team === undefined ? 'Spaces' : 'Spaces of this team'}</H3>
          {open.map((w) => (
            <SheetLine key={w.id} mark={<i />} name={w.name} line={[ROLE[p.spaces[w.id]!], sheet?.ways?.[w.id]].filter(Boolean).join(', ')} act={sheet?.spaces?.[w.id]} />
          ))}
        </>
      )}
      {sheet?.groups.map((g) => <Group key={g.title} g={g} sheet={sheet} />)}
    </>
  );
}

function Tool({ m, t, sheet, go }: { readonly m: PaneModel; readonly t: PaneTool; readonly sheet: Sheet | undefined; readonly go: Go }) {
  const all = m.people.filter((p) => !p.away);
  const holds = all.filter((p) => p.hold[t.id]);
  const uses = holds.filter((p) => p.hold[t.id]![0]);
  const blind = holds.length > 0 && holds.every((p) => p.hold[t.id]![0] === null);
  const every = m.everybody?.trend[t.id];
  const trend = every ?? together(holds.map((p) => p.trend?.[t.id] ?? []));
  const failedFor = (p: PanePerson): number => failedIn(p.trend?.[t.id] ?? []);
  const gap = all.filter((p) => p.gaps.includes(t.id));
  const hit = [...holds].filter(failedFor).sort((a, b) => failedFor(b) - failedFor(a)).slice(0, FAILING);
  const person = (p: PanePerson): ReactNode => (
    <button type="button" className="who" onClick={() => go({ sheet: `person:${p.id}` })}>
      {p.name}
    </button>
  );
  return (
    <>
      <p className="mut">
        Runs {RUNS[t.on]}.{sheet?.says ? ` ${sheet.says}` : ''}
      </p>
      <Big of={[[holds.length, 'hold it'], ...(blind ? [] : [[uses.length, 'used it in 30 days'] as const]), ...(blind && !every ? [] : [[failedIn(trend).toLocaleString('en-US'), `of ${pl(callsIn(trend), 'call')} failed in two weeks`] as const])]} />
      {trend.length ? (
        <div className="trendline">
          <Bars t={trend} days={m.lately} size="row" />
          <Stand t={trend} days={m.lately} />
        </div>
      ) : null}
      {sheet ? <HeadActs acts={sheet.acts} roster={sheet.roster ?? {}} /> : null}
      <H3 note="by team">Who holds it</H3>
      {m.teams.map((team) => {
        const mine = all.filter((p) => inTeam(p, team.id));
        const have = mine.filter((p) => p.hold[t.id]);
        const used = have.filter((p) => p.hold[t.id]![0]).length;
        const can = forTeam(m, t, team);
        const who = [`team:${team.id}`];
        if (!have.length) return <SheetLine key={team.id} mark={<Mk is="none" />} name={team.name} dim act={can ? <CallText label="Give" call={giving(who, { give: [t.id] }, `Give ${t.name} to all of ${team.name}?`)} /> : null} />;
        return <SheetLine key={team.id} mark={<Mk is={have.some((p) => markOf(p, t.id) === 'fail') ? 'fail' : used ? 'use' : have.some((p) => p.hold[t.id]![0] === null) ? 'held' : 'idle'} />} name={team.name} line={`${have.length} of ${mine.length}${blind ? '' : `, ${used} used it`}`} act={can ? <CallText label="Take" call={giving(who, { take: [t.id] }, `Take ${t.name} from all of ${team.name}?`)} /> : null} />;
      })}
      {gap.length ? (
        <>
          <H3 note={gap.length}>Their {kin(m)} has it, they do not</H3>
          {gap.map((p) => (
            <SheetLine key={p.id} mark={<Mk is="gap" />} name={person(p)} line={nameOf(m, 'dept', p.depts[0]) ?? p.teams.flatMap((x) => nameOf(m, 'team', x) ?? []).join(', ')} act={forPerson(m, t) ? <CallText label="Give" call={giving([`user:${p.id}`], { give: [t.id] })} /> : null} />
          ))}
        </>
      ) : null}
      {hit.length ? (
        <>
          <H3 note="most first">Who it fails for</H3>
          {hit.map((p) => (
            <SheetLine
              key={p.id}
              mark={<Mk is="fail" />}
              name={p.name}
              tone="bad"
              line={`${failedFor(p)} of ${callsIn(p.trend?.[t.id] ?? [])}`}
              act={
                <button type="button" onClick={() => go({ sheet: `person:${p.id}` })}>
                  Open
                </button>
              }
            />
          ))}
        </>
      ) : null}
      {sheet?.groups.map((g) => <Group key={g.title} g={g} sheet={sheet} />)}
    </>
  );
}

function Group({ g, sheet }: { readonly g: SheetGroup; readonly sheet: Sheet }) {
  const [all, setAll] = useState(false);
  const cut = all ? g.rows.length : ROWS;
  return (
    <>
      {g.title ? <H3 note={g.note ?? g.rows.length}>{g.title}</H3> : sheet.acts.length ? <div className="gap" /> : null}
      {g.rows.slice(0, cut).map((r, i) => (
        <SheetLine key={i} mark={<Mk is={r.mark} />} name={<>{r.name}<small className={r.tone ?? 'mut'}>{r.line}</small></>} act={r.act} roster={sheet.roster ?? {}} />
      ))}
      {g.rows.length > cut ? <SheetLine mark={<i />} name={<button type="button" onClick={() => setAll(true)}>Show {g.rows.length - cut} more</button>} /> : null}
    </>
  );
}

function Part({ sheet }: { readonly sheet: Sheet | undefined }) {
  if (!sheet) return null;
  return (
    <>
      {sheet.says ? <p className="mut">{sheet.says}</p> : null}
      {sheet.days ? <Days small days={sheet.days.days.map((d) => d.label)} values={sheet.days.days.map((d) => d.value)} says={sheet.days.says} /> : null}
      <HeadActs acts={sheet.acts} roster={sheet.roster ?? {}} />
      {sheet.groups.map((g, i) => (
        <Group key={i} g={g} sheet={sheet} />
      ))}
    </>
  );
}

/** The open sheet. Escape, a press beside it, and its own button close it. */
export function SideSheet({ m, at, go, close }: { readonly m: PaneModel; readonly at: string; readonly go: Go; readonly close: () => void }) {
  const box = useRef<HTMLDialogElement>(null);
  const client = useQueryClient();
  const page = useActs();
  const toast = useToast();
  const reads = useReads();
  const { sheet, source: said, refused } = useSheet(at);
  const [kind, id] = split(at);
  const person = kind === 'person' ? m.people.find((p) => p.id === id) : undefined;
  const tool = kind === 'tool' ? m.tools.find((t) => t.id === id) : undefined;
  const part = kind === 'part' ? m.parts.find((q) => q.id === id) : undefined;
  const source = kind === 'source' ? m.reads?.sources.find((x) => x.id === id) : undefined;
  const names = kind === NAMES && m.team === undefined;
  const name = names ? 'Names from issue trackers' : (person ?? tool ?? part ?? source)?.name;
  // A change here says so over the sheet, and is read again with the page.
  const acts = useMemo(() => ({ ...page, say: toast.say, refresh: async () => void (await Promise.all([page.refresh(), client.invalidateQueries({ queryKey: [READS] })])) }), [page, toast.say, client]);
  useEffect(() => {
    const el = box.current;
    el?.showModal();
    // The sheet itself takes the focus: the name is read first, and no button starts out ringed.
    el?.focus();
    return () => el?.close();
  }, []);
  // Newer browsers answer a scroll with a promise, which an effect may not return.
  useEffect(() => void box.current?.scrollTo(0, 0), [at]);
  return (
    <dialog ref={box} className="osheet" tabIndex={-1} aria-label={name ?? 'Not found'} onCancel={(e) => (e.preventDefault(), close())} onClick={(e) => e.target === e.currentTarget && close()}>
      <div className="in">
        <button type="button" className="x" aria-label="Close" onClick={close}>
          ×
        </button>
        <h2>{name ?? 'Not found'}</h2>
        <ActsContext.Provider value={acts}>
          {person ? <Person m={m} p={person} sheet={sheet} /> : tool ? <Tool m={m} t={tool} sheet={sheet} go={go} /> : part || names ? <Part sheet={sheet} /> : source && m.reads ? <SourceSheet m={m} reads={m.reads} s={source} page={said} go={go} /> : <p className="mut">Nothing here goes by that name now.</p>}
        </ActsContext.Provider>
        {refused && name ? <p className="mut">{refused}</p> : null}
        {reads && name ? <p className="mut">You can read this, not change it.</p> : null}
      </div>
      <Toast text={toast.text} />
    </dialog>
  );
}
