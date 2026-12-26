/**
 * Orchestrate's board at each zoom (VAN-3180 point 1): all programs, one
 * program, an epic, a sprint, one item. Every level above the zoom in view
 * stays as one line, each with its five counts, so the reader sees where a
 * thing sits and zooms out with one press. All programs folds its
 * programs under their departments and teams when the tree has them.
 */
import { useState, type ReactNode } from 'react';
import type { ZoomSprint } from '../../../hub/src/tracking/zoom-read.ts';
import type { ZoomFold, ZoomLane } from '../../../hub/src/web/orchestrate-zoom.ts';
import { GROUP_WORD, GROUPS, waitedBy, type Group } from '@vantage/layout/groups';
import { allCounts, asksOf, byLineup, cardOf, cardsIn, daysOf, draftsOf, epicsIn, hrefTo, laneCounts, openIn, partNote, plain, plainCounts, runningOf, starts, sprintCountsOf, sprintsOf, sprintWords, total, waitedOnBy, type Board, type Counts } from './orchestrate-model.ts';
import { EpicLine, freesOf, Grp, ItemLine, Lv, PartGroups, waitNames } from './orchestrate-lines.tsx';
import { AfterPick, FirstBtn, SheetBtn, SprintPick, StartBtn, StartSprintBtn, useSheet } from './orchestrate-acts.tsx';
import { SprintZoom } from './sprint-zoom.tsx';

const color = (g: Group): string => `var(--group-${g})`;

/** All programs as one line. */
export function AllLine({ b, up = true }: { readonly b: Board; readonly up?: boolean }) {
  const m = b.m;
  const open = b.epics.filter((e) => e.group !== 'shipped').length;
  const shelf = m.shelf.length;
  const folded = m.folds.length > 0 && m.top;
  return (
    <Lv
      up={up}
      href={hrefTo(m, {})}
      name={folded ? m.top!.name : 'All programs'}
      small={folded ? 'organization' : `${open} epic${open === 1 ? '' : 's'}`}
      c={allCounts(b)}
      extra={[sprintWords(m.sprints), `${m.house.at} builder${m.house.at === 1 ? '' : 's'} at work${m.house.of !== undefined ? `, of ${m.house.of} the house allows` : ''}`, shelf ? `${shelf} on the shelf` : '']}
    />
  );
}

/** One place as a line: its epics, sprints, loose items, shelf, and what crosses it. One that keeps plain lists says its open items, and no epic. */
export function LaneLine({ b, id, up, depth = 0 }: { readonly b: Board; readonly id: string; readonly up?: boolean; readonly depth?: number }) {
  const l = b.lanes.get(id);
  const p = b.programs.find((x) => x.id === id);
  if (!l) return null;
  const lists = plain(b, id);
  const open = epicsIn(b, id).filter((e) => e.group !== 'shipped').length;
  const loose = p && !lists ? (p.tray.find((t) => !t.key)?.open ?? Object.values(p.cards).filter((c) => !c.stream).length) : 0;
  const shelf = b.m.shelf.filter((s) => s.lane === id).length;
  const sprints = sprintsOf(b, id);
  return (
    <Lv
      up={up}
      href={hrefTo(b.m, { at: id })}
      name={`${' '.repeat(depth * 3)}${l.name}`}
      small={lists ? `${openIn(b, id)} open` : `${open} epic${open === 1 ? '' : 's'}`}
      c={laneCounts(b, id)}
      extra={[
        sprints.length ? sprintWords(sprints) : '',
        loose ? `${loose} item${loose === 1 ? '' : 's'} in no epic` : '',
        shelf ? `${shelf} on the shelf` : '',
        l.quiet ? <span className="tag q">quiet {l.quiet} days</span> : '',
        ...waitedOnBy(b, id).map((w) => (
          <span className="tag x">
            {w.n} {w.from} epic{w.n === 1 ? ' waits' : 's wait'} on work here
          </span>
        )),
      ]}
    />
  );
}

/** A running sprint as a line. */
export function SprintLine({ b, s, up }: { readonly b: Board; readonly s: ZoomSprint; readonly up?: boolean }) {
  const c = sprintCountsOf(b, s);
  return <Lv up={up} href={hrefTo(b.m, { at: s.key })} name={s.title} small={`${total(c)} items`} c={c} extra={[<span className={`tag${s.state === 'running' ? ' run' : ''}`}>{s.state}</span>, `${b.lanes.get(s.lane ?? '')?.name ?? 'No program'}, ${daysOf(s)}`]} />;
}

/** An epic as a level line: its parts by group. */
export function EpicLevel({ b, up }: { readonly b: Board; readonly up?: boolean }) {
  const m = b.m;
  if (!m.epic) return null;
  const e = b.tops.find((x) => x.stream.key === m.epic!.key);
  const c: Counts = e?.counts ?? { you: 0, building: 0, ready: 0, waiting: 0 };
  const place = e?.ord ? `lineup place ${e.ord}` : m.lineup ? 'not in the lineup' : 'no lineup set';
  return <Lv up={up} href={hrefTo(m, { at: m.epic.key })} name={m.epic.title} small={`${total(c)} items`} c={c} extra={[e?.sprint ? <span className="tag run">in the {e.sprint.title}</span> : (e?.standing.word ?? 'Nothing open'), place]} />;
}

/** The drafts of some places, each with its start. */
function Drafts({ b, lane }: { readonly b: Board; readonly lane?: string }) {
  return (
    <>
      {draftsOf(b, lane).map((s) => (
        <div className="oz-loose" key={s.key}>
          <span className="tag">draft</span>
          <a href={hrefTo(b.m, { at: s.key })}>
            <b>{s.title}</b>
          </a>
          <span className="muted">
            {daysOf(s)}
            {s.items ? ` · ${s.items} items` : ''}
          </span>
          <span className="sp" />
          <StartSprintBtn sprint={s.key} />
        </div>
      ))}
    </>
  );
}

/** A department or a team as a line that folds the programs under it. */
function Fold({ b, f, depth }: { readonly b: Board; readonly f: ZoomFold; readonly depth: number }) {
  const [open, setOpen] = useState(true);
  const lanesUnder = (id: string): string[] => [...Object.entries(b.m.foldOf).filter(([, at]) => at === id).map(([l]) => l), ...b.m.folds.filter((x) => x.parent === id).flatMap((x) => lanesUnder(x.id))];
  const mine = lanesUnder(f.id);
  const kids = b.m.folds.filter((x) => x.parent === f.id);
  const own = Object.entries(b.m.foldOf).filter(([, at]) => at === f.id).map(([l]) => l);
  return (
    <>
      <button type="button" className="oz-lv" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="n">
          <span className="t">{`${' '.repeat(depth * 3)}${open ? '▾' : '▸'} ${f.name}`}</span>
          <small>{f.kind || 'group'}</small>
        </span>
        {GROUPS.map((g) => {
          const c = allCounts(b, mine);
          const n = g === 'shipped' ? c.shipped : c[g];
          return (
            <span key={g} className={`ct${n ? '' : ' z'}`} style={{ '--c': color(g) } as React.CSSProperties} title={GROUP_WORD[g]}>
              {n === undefined ? '-' : n || '·'}
            </span>
          );
        })}
        <span className="x">
          <span>{sprintWords(b.m.sprints.filter((s) => s.lane && mine.includes(s.lane)))}</span>
        </span>
      </button>
      {open ? (
        <>
          {kids.map((k) => (
            <Fold key={k.id} b={b} f={k} depth={depth + 1} />
          ))}
          {own.filter((l) => epicsIn(b, l).length).map((l) => (
            <LaneLine key={l} b={b} id={l} depth={depth + 1} />
          ))}
        </>
      ) : null}
    </>
  );
}

/** Some places as one line, each with its open items. */
function Places({ b, name, places, c }: { readonly b: Board; readonly name: string; readonly places: readonly ZoomLane[]; readonly c: Counts }) {
  if (!places.length) return null;
  const open = places.filter((l) => openIn(b, l.id) > 0);
  const empty = places.filter((l) => !open.includes(l));
  const parts: ReactNode[] = [
    ...open.map((l) => (
      <>
        <a href={hrefTo(b.m, { at: l.id })}>{l.name}</a> {openIn(b, l.id)} item{openIn(b, l.id) === 1 ? '' : 's'}{l.quiet ? <span className="tag q"> quiet {l.quiet} days</span> : null}
      </>
    )),
    empty.length ? `${empty.map((l) => l.name).join(', ')}: nothing open` : '',
  ];
  return <Lv name={name} c={c} extra={parts} />;
}

/** The places not drawn above: the ones that keep a roadmap with no epic on it, and the ones that keep plain lists, which need none. */
function Bare({ b }: { readonly b: Board }) {
  const lists = b.m.lanes.filter((l) => plain(b, l.id));
  const bare = b.m.lanes.filter((l) => !plain(b, l.id) && !epicsIn(b, l.id).length);
  return (
    <>
      <Places b={b} name={`${bare.length} program${bare.length === 1 ? '' : 's'} with no epics`} places={bare} c={allCounts(b, bare.map((l) => l.id))} />
      <Places b={b} name={`${lists.length} plain work list${lists.length === 1 ? '' : 's'}`} places={lists} c={plainCounts(b, lists.map((l) => l.id))} />
    </>
  );
}

export function ZoomAll({ b }: { readonly b: Board }) {
  const m = b.m;
  const run = runningOf(b);
  const drafts = draftsOf(b);
  const top = m.folds.filter((f) => !f.parent);
  const loose = m.lanes.filter((l) => !m.foldOf[l.id] && epicsIn(b, l.id).length);
  // A plain list has no epic to speak for its items, so each one that asks something of the reader is a line of its own. One that only waits for a start stays in its list.
  const asked = new Set(asksOf(m.schedule.moves).map((x) => x.key));
  const listed = m.lanes.filter((l) => plain(b, l.id)).flatMap((l) => cardsIn(b, l.id).filter((c) => asked.has(c.key)).map((c) => ({ l, c })));
  const draftPlaces = [...new Set(drafts.map((s) => b.lanes.get(s.lane ?? '')?.name).filter(Boolean))];
  return (
    <>
      <AllLine b={b} />
      {run.length ? (
        <>
          <section className="oz-grp" style={{ '--c': color('building') } as React.CSSProperties}>
            <h3>
              Sprints running <span className="kc">{run.length}</span>
              <span className="sp" />
              <span className="faint plain">
                in the lineup’s order, by end day
              </span>
            </h3>
          </section>
          {run.map((s) => (
            <SprintLine key={s.key} b={b} s={s} />
          ))}
        </>
      ) : (
        <div className="oz-loose">
          <b>No sprint is running.</b>
          {drafts.length ? (
            <span className="muted">
              {drafts.length} draft{drafts.length === 1 ? '' : 's'}
              {draftPlaces.length ? ` in ${draftPlaces.join(', ')}` : ''} wait{drafts.length === 1 ? 's' : ''} to start.
            </span>
          ) : null}
        </div>
      )}
      {top.map((f) => (
        <Fold key={f.id} b={b} f={f} depth={0} />
      ))}
      {loose.map((l) => (
        <LaneLine key={l.id} b={b} id={l.id} />
      ))}
      <Bare b={b} />
      <Grp g="you" name="Needs you" rows={[...b.epics.filter((e) => e.group === 'you').sort(byLineup).map((e) => <EpicLine key={e.stream.key} b={b} e={e} program />), ...listed.map(({ l, c }) => <ItemLine key={c.key} b={b} c={c} place={l.name} />)]} empty="Nothing waits on you." />
    </>
  );
}

/** The work of a place that keeps plain lists: its open items by group, and never an epic. */
function PlainList({ b, id }: { readonly b: Board; readonly id: string }) {
  const cards = cardsIn(b, id);
  const n = openIn(b, id);
  const shipped = b.lanes.get(id)?.shipped ?? 0;
  if (!cards.length) return <div className="oz-loose">{n ? `${n} open item${n === 1 ? '' : 's'}, and none is work a builder takes.` : 'Nothing is open here.'}</div>;
  return <PartGroups b={b} cards={cards} shipped={`${shipped} item${shipped === 1 ? '' : 's'} shipped in the last 90 days.`} />;
}

export function ZoomProgram({ b }: { readonly b: Board }) {
  const m = b.m;
  const id = m.lane!;
  const p = b.programs.find((x) => x.id === id);
  const mine = epicsIn(b, id);
  const loose = p && !plain(b, id) ? (p.tray.find((t) => !t.key)?.open ?? Object.values(p.cards).filter((c) => !c.stream).length) : 0;
  const shipped = b.lanes.get(id)?.shipped ?? 0;
  return (
    <>
      <AllLine b={b} />
      <LaneLine b={b} id={id} up />
      {runningOf(b, id).map((s) => (
        <SprintLine key={s.key} b={b} s={s} />
      ))}
      <Drafts b={b} lane={id} />
      {plain(b, id) ? <PlainList b={b} id={id} /> : GROUPS.map((g) =>
        g === 'shipped' ? (
          <Grp key={g} g={g} name={GROUP_WORD[g]} rows={[]} empty={`${shipped} epic${shipped === 1 ? '' : 's'} shipped in the last 90 days.`} />
        ) : (
          <Grp key={g} g={g} name={GROUP_WORD[g]} rows={mine.filter((e) => e.group === g).sort(byLineup).map((e) => <EpicLine key={e.stream.key} b={b} e={e} />)} cap={g === 'ready' ? 6 : 9} empty={g === 'building' ? 'Nobody is building here.' : 'None.'} />
        ),
      )}
      {loose ? (
        <div className="oz-loose">
          <b>
            {loose} item{loose === 1 ? '' : 's'} in no epic
          </b>
          <span className="muted">one line of their own</span>
          {p?.url ? (
            <a className="more" href={p.url}>
              Open
            </a>
          ) : null}
        </div>
      ) : null}
    </>
  );
}

export function ZoomEpic({ b }: { readonly b: Board }) {
  const m = b.m;
  const e = b.tops.find((x) => x.stream.key === m.epic?.key);
  const shipped = e?.counts.shipped ?? 0;
  const next = (e?.run ?? []).filter((c) => partNote(b, c).group !== 'building').slice(0, 3);
  const recent = e?.stream.recent ?? [];
  const crosses = e ? waitedBy(m.schedule, e.stream.key) : [];
  const byPart = new Map<string, number>();
  for (const x of crosses) byPart.set(x.title ?? x.key, (byPart.get(x.title ?? x.key) ?? 0) + 1);
  return (
    <>
      <AllLine b={b} />
      {m.lane ? <LaneLine b={b} id={m.lane} up /> : null}
      <EpicLevel b={b} />
      <PartGroups
        b={b}
        cards={e?.run ?? []}
        shipped={
          <>
            {shipped} part{shipped === 1 ? '' : 's'} shipped.{' '}
            {m.epic ? (
              <a className="more bare" href={m.epic.href}>
                Open the list
              </a>
            ) : null}
          </>
        }
      />
      <div className="oz-three">
        <div>
          <h4>Runs next, in order</h4>
          {next.length ? (
            next.map((c) => (
              <a className="r" key={c.key} href={hrefTo(m, { at: c.key })}>
                {c.short ?? c.title}
              </a>
            ))
          ) : (
            <div className="r muted">Nothing waits to run.</div>
          )}
        </div>
        <div>
          <h4>Shipped</h4>
          {recent.slice(0, 3).map((r) => (
            <a className="r" key={r.key} href={r.url ?? '#'}>
              {r.title}
            </a>
          ))}
          {shipped > 3 && m.epic ? (
            <a className="more" href={m.epic.href}>
              {shipped - Math.min(3, recent.length)} more
            </a>
          ) : null}
          {!shipped ? <div className="r muted">None yet.</div> : null}
        </div>
        <div>
          <h4>Crosses other work</h4>
          {byPart.size ? (
            [...byPart].map(([name, n]) => (
              <div className="r" key={name}>
                {name} waits on {n} part{n === 1 ? '' : 's'} here
              </div>
            ))
          ) : e?.waits.length ? null : (
            <div className="r muted">Nothing crosses it.</div>
          )}
          {e?.waits.map((w) => (
            <div className="r" key={w.key}>
              It waits on {w.url ? <a href={w.url}>{w.title}</a> : w.title}
            </div>
          ))}
        </div>
      </div>
    </>
  );
}

/** A sprint: the levels above it, then the sprint's own zoom (sprint-zoom.tsx), whose Stop, Swap, and Shelf open this page's sheet. */
export function ZoomSprint({ b }: { readonly b: Board }) {
  const m = b.m;
  const { open } = useSheet();
  const s = m.sprints.find((x) => x.key === m.sprint);
  return (
    <>
      <AllLine b={b} />
      {s?.lane ? <LaneLine b={b} id={s.lane} up /> : null}
      {m.plan && m.sprint ? (
        <SprintZoom plan={{ kind: 'plan', ...m.plan }} ask={(kind) => open({ kind, on: 'sprint', key: m.sprint! })} />
      ) : (
        <div className="oz-loose">This sprint is not in the programs drawn here.</div>
      )}
    </>
  );
}

export function ZoomItem({ b }: { readonly b: Board }) {
  const m = b.m;
  const it = m.item!;
  const c = cardOf(b, it.key);
  const n = c ? partNote(b, c) : undefined;
  const sprint = c?.plan ? m.sprints.find((s) => s.key === c.plan) : undefined;
  const started = c?.starting ? starts(c) : c?.class === 'in-progress' || !!c?.live || !!c?.held;
  const lineup = (m.lineup?.keys ?? []).map((k) => ({ key: k, name: b.epics.find((e) => e.stream.key === k)?.stream.title ?? cardOf(b, k)?.title ?? k }));
  return (
    <>
      <AllLine b={b} />
      {m.lane ? <LaneLine b={b} id={m.lane} up /> : null}
      <EpicLevel b={b} up />
      <div className="oz-item">
        <h2>
          <a href={it.href}>
            <span className="k2">
              {it.key}
            </span>{' '}
            {it.title}
          </a>
        </h2>
        <div className="kv">
          <span>Where it stands</span>
          <span>
            {n ? (
              <>
                <span className="dot" style={{ background: color(n.group) }} /> {GROUP_WORD[n.group]}: {n.says}
              </>
            ) : (
              `${it.state}, not open`
            )}
          </span>
          <span>Size</span>
          <span>{it.size ?? 'Not sized'}</span>
          {m.epic || !m.lane || !plain(b, m.lane) ? (
            <>
              <span>{m.lane && plain(b, m.lane) ? 'Part of' : 'Epic'}</span>
              <span>{m.epic ? <a href={hrefTo(m, { at: m.epic.key })}>{m.epic.title}</a> : 'None'}</span>
            </>
          ) : null}
          <span>Sprint</span>
          <span>{sprint ? `${sprint.title}, ${sprint.state}` : 'None'}</span>
          <span>Waits on</span>
          <span>{waitNames(b, it.key)}</span>
          <span>Frees</span>
          <span>{freesOf(b, it.key)}</span>
        </div>
        {c ? (
          <div className="oz-actrow">
            {started ? <SheetBtn ask={{ kind: 'stop', on: 'item', key: it.key }} label="Stop" tone="danger" /> : <StartBtn item={it.key} primary />}
            <AfterPick item={it.key} {...(m.steer ? { scope: m.steer } : {})} lineup={lineup} />
            <FirstBtn item={it.key} {...(m.steer ? { scope: m.steer } : {})} />
            <SprintPick item={it.key} sprints={sprintsOf(b, m.lane)} />
            <SheetBtn ask={{ kind: 'shelf', on: 'item', key: it.key }} label="Shelf" />
            <SheetBtn ask={{ kind: 'swap', on: 'item', key: it.key }} label="Swap" />
          </div>
        ) : null}
        {c && !started ? (
          <div className="muted hint">
            Stop shows once it is started.
          </div>
        ) : null}
      </div>
    </>
  );
}
