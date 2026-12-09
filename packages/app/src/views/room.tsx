/**
 * A space's Room (VAN-5017; room-page.ts reads it): its head with who is
 * in it, its goals for the year with their progress, the work by class as
 * one bar, then who holds what now, one row per person and per agent, and
 * under it what is next, what was decided lately, and its newest
 * documents. Every key is a chip that links to its thing; the boards by
 * state are one switch away.
 */
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { Row } from '../../../hub/src/tracking/read.ts';
import type { RoomAway, RoomMember } from '../../../hub/src/web/room.ts';
import type { GoalRow, GoalsView } from '../../../hub/src/tracking/goals-view.ts';
import { CLASSES, CLASS_WORD, DECIDED_DAYS, FACES, FORM_ICON, FORM_WORD, GOALS_SHOWN, SHOWN } from '../../../hub/src/web/room-words.ts';
import { partsWords, pct, rollupParts, totalOf, type Parts } from '../../../hub/src/tracking/goal-parts.ts';
import { plural } from '../../../hub/src/web/library-model.ts';
import { money, runHref } from '../../../hub/src/floor/words.ts';
import { tookText } from '../../../hub/src/tracking/took.ts';
import { calendarDay } from '../../../hub/src/day.ts';
import { Icon } from '../kit/icon.tsx';
import { Segmented } from '../kit/controls.tsx';
import { AgentFace, KeyChip, PersonFace, Ring, Seal } from '../kit/marks.tsx';
import { nameOf } from '../lib/people.ts';
import { Scopes, SpaceAbove, SpaceBadges, SpaceHeader } from './space-head.tsx';
import { Time } from '../kit/time.tsx';

const itemHref = (ws: string, key: string): string => `/w/${encodeURIComponent(ws)}/work/${encodeURIComponent(key)}`;

/** One bar in two shades (VAN-3105): what the record supports, then what its owner vouches for. */
export function GoalBar({ p, label }: { readonly p: Parts; readonly label: string }) {
  const total = totalOf(p);
  if (total === undefined) return <span className="gl-none">Not measured yet</span>;
  const w = (x: number): string => `${(x * 100).toFixed(1)}%`;
  return (
    <span className="gl-bar" role="img" aria-label={`${label}: ${pct(total)}, ${partsWords(p)}`} title={partsWords(p)}>
      <span className="gl-track">
        <i className="gl-a" style={{ width: w(p.attributed ?? 0) }} />
        {p.attested > 0 ? <i className="gl-t" style={{ width: w(p.attested) }} /> : null}
      </span>
      <b>{pct(total)}</b>
    </span>
  );
}

/** A goal as the Room's card reads it: a workspace's top goal, or one of a person's goals in any workspace (VAN-3108). */
type GoalCard = Pick<GoalRow, 'key' | 'title' | 'state' | 'class' | 'weight' | 'goal'> & { readonly workspace?: string; readonly children?: GoalRow['children']; readonly above?: string };

function Goal({ g, ws }: { readonly g: GoalCard; readonly ws: string }) {
  const href = itemHref(g.workspace ?? ws, g.key);
  const line = g.children?.length ? `${plural(g.children.length, 'goal')} under it` : g.above ? `Part of ${g.above}` : g.workspace && g.workspace !== ws ? `In ${g.workspace}` : '';
  return (
    <article className="room-card">
      <div className="room-ch">
        <Ring cls={g.class} />
        <KeyChip k={g.key} href={href} card={{ title: g.title, mark: { ring: g.class } }} />
        {g.weight !== undefined ? (
          <span className="room-size" title="Its owner's review weight">
            {g.weight}%
          </span>
        ) : null}
      </div>
      <a className="room-t" href={href}>
        {g.title}
      </a>
      <GoalBar p={g.goal} label={g.key} />
      {line ? <span className="room-line">{line}</span> : null}
    </article>
  );
}

/** The year's goals, then the heaviest as cards: a personal space's are its owner's in every workspace, by their review weights (VAN-3108). */
function Goals({ v, ws }: { readonly v: GoalsView; readonly ws: string }) {
  const page = (y: number): string => `/w/${encodeURIComponent(ws)}/goals?year=${y}`;
  const cards: readonly GoalCard[] = v.person ? [...v.person.department, ...v.person.personal] : v.goals;
  const live = cards.filter((g) => g.state !== 'dropped');
  const all = rollupParts(live.map((g) => ({ ...(v.person && g.weight !== undefined ? { weight: g.weight } : {}), ...(g.goal.attributed !== undefined ? { attributed: g.goal.attributed } : {}), attested: g.goal.attested })));
  return (
    <section className="room-goals" aria-labelledby="room-goals">
      <h2 id="room-goals">
        {v.person ? 'My goals' : 'Goals'} for {v.year}
        <span className="ct">{cards.length}</span>
        <a className="room-all" href={page(v.year)}>
          All goals
        </a>
        {v.years.includes(v.year + 1) ? (
          <a className="room-all room-next-year" href={page(v.year + 1)}>
            {v.year + 1} goals
          </a>
        ) : null}
      </h2>
      {!cards.length ? (
        <p className="room-none">No goals for {v.year} yet.</p>
      ) : (
        <>
          {live.length ? (
            <p className="room-gsum">
              <GoalBar p={all ?? { attested: 0 }} label={`Goals for ${v.year}`} />
              <span>overall</span>
            </p>
          ) : null}
          <div className="room-cards room-gcards">
            {cards.slice(0, GOALS_SHOWN).map((g) => (
              <Goal key={g.key} g={g} ws={ws} />
            ))}
            {cards.length > GOALS_SHOWN ? (
              <a className="btn sm room-more" href={page(v.year)}>
                {cards.length - GOALS_SHOWN} more
              </a>
            ) : null}
          </div>
        </>
      )}
    </section>
  );
}

/** The work by class as one bar, with a legend that adds up to the total. */
function WorkBar({ r }: { readonly r: ViewOf<'room'>['room'] }) {
  if (!r.total) return null;
  const parts = CLASSES.map((c) => [c, r.counts[c] ?? 0] as const).filter(([, n]) => n);
  return (
    <div className="room-bar">
      <div className="room-strip" role="img" aria-label={`${plural(r.total, 'item')}: ${parts.map(([c, n]) => `${n} ${CLASS_WORD[c]}`).join(', ')}`}>
        {parts.map(([c, n]) => (
          <i key={c} className={c} style={{ flex: n }} />
        ))}
      </div>
      <p className="room-legend">
        {parts.map(([c, n]) => (
          <span key={c}>
            <Ring cls={c} />
            {n} {CLASS_WORD[c]}
          </span>
        ))}
      </p>
    </div>
  );
}

/** One held item as a card: its ring, key, size, and title, and for an agent's run, its step. */
function Card({ r, agent }: { readonly r: Row; readonly agent: boolean }) {
  const size = r.labels['size'];
  const line = agent && r.run ? (r.beats ? 'Working now' : 'Agent paused') : r.state;
  return (
    <article className="room-card">
      <div className="room-ch">
        <Ring cls={r.class} />
        <KeyChip k={r.key} href={itemHref(r.workspace, r.key)} card={{ title: r.title, mark: { ring: r.class } }} />
        {typeof size === 'string' ? <span className="room-size">{size}</span> : null}
      </div>
      <a className="room-t" href={itemHref(r.workspace, r.key)}>
        {r.title}
      </a>
      {line ? <span className="room-line">{line}</span> : null}
    </article>
  );
}

/** One member's row: who, what they are here, and the cards of what they hold. */
function Member({ m, mine, work }: { readonly m: RoomMember; readonly mine: boolean; readonly work: string }) {
  const held = plural(m.held.length, 'item');
  return (
    <div className="room-row">
      <div className="room-who">
        {m.kind === 'agent' ? <AgentFace label={m.who} live={!!m.live} size="lg" /> : <PersonFace who={m.who} size="lg" />}
        <div>
          <b>
            {m.kind === 'agent' ? m.who : nameOf(m.who)}
            {mine ? (
              <>
                {' '}
                <span className="room-you">You</span>
              </>
            ) : null}
          </b>
          <span>{m.kind === 'agent' ? `Agent for ${nameOf(m.for ?? 'a person')}. Working on ${held}.` : `${mine ? 'You are working on' : 'Working on'} ${held}.`}</span>
          {m.kind === 'agent' && m.live ? <span className="room-live">Working now</span> : null}
        </div>
      </div>
      <div className="room-cards">
        {m.held.slice(0, SHOWN).map((r) => (
          <Card key={r.key} r={r} agent={m.kind === 'agent'} />
        ))}
        {m.held.length > SHOWN ? (
          <a className="btn sm room-more" href={work}>
            {m.held.length - SHOWN} more on the board
          </a>
        ) : null}
      </div>
    </div>
  );
}

/** An agent that holds nothing here: where it works now, its last step, how long, and what it spent, from the Floor. */
function Away({ a, names, now }: { readonly a: RoomAway; readonly names: Readonly<Record<string, string>>; readonly now: number }) {
  const r = a.run;
  const item = r.item!;
  const parts = [r.last?.what ?? '', tookText(now - Date.parse(r.started)), r.spend ? money(r.spend.amount, r.spend.currency) : ''].filter(Boolean).join(', ');
  return (
    <div className="room-row">
      <div className="room-who">
        <AgentFace label={a.agent} live={r.live} size="lg" />
        <div>
          <b>{a.agent}</b>
          <span>Agent for {nameOf(a.for)}.</span>
          {r.live ? <span className="room-live">Working now</span> : null}
        </div>
      </div>
      <p className="room-away">
        Holds nothing here. Working <KeyChip k={item.key} href={itemHref(item.workspace, item.key)} card={{ title: item.title, mark: { ring: item.class } }} /> in {names[item.workspace] ?? item.workspace}
        {parts ? `: ${parts}` : ''}. <a href={runHref(r.id)}>See the agent's work</a>
      </p>
    </div>
  );
}

/** A titled list with its count, the link to all of it, and what it says when it is empty. */
function Lane({ id, title, count, all, none, children }: { readonly id: string; readonly title: string; readonly count: number; readonly all?: { readonly href: string; readonly text: string }; readonly none: string; readonly children: readonly React.ReactNode[] }) {
  return (
    <section className="room-lane" aria-labelledby={id}>
      <h2 id={id}>
        {title}
        <span className="ct">{count}</span>
        {all ? (
          <a className="room-all" href={all.href}>
            {all.text}
          </a>
        ) : null}
      </h2>
      {children.length ? <ul>{children}</ul> : <p className="room-none">{none}</p>}
    </section>
  );
}

export function RoomView({ view: m }: { readonly view: ViewOf<'room'> }) {
  const r = m.room;
  const h = m.head;
  const base = `/w/${encodeURIComponent(h.slug)}`;
  const work = `${base}?tab=work`;
  const people = r.members.filter((x) => x.kind === 'person').length;
  const agents = r.members.length - people;
  const mine = new Set(m.me.map((x) => x.toLowerCase()));
  const isMe = (x: RoomMember): boolean => x.kind === 'person' && mine.has(x.who.toLowerCase());
  const now = Date.now();
  const who = r.members.length ? (
    <>
      <span className="room-faces">{r.members.slice(0, FACES).map((x, i) => (x.kind === 'agent' ? <AgentFace key={i} label={x.who} live={!!x.live} size="sm" /> : <PersonFace key={i} who={x.who} size="sm" />))}</span>
      {[people ? plural(people, 'person', 'people') : '', agents ? plural(agents, 'agent') : ''].filter(Boolean).join(', ')} at work
    </>
  ) : null;
  const shown = r.members.reduce((n, x) => n + x.held.length, 0);
  return (
    <div className="room">
      <SpaceAbove h={h} />
      <SpaceHeader h={h} sub={[h.where ?? '', who, <SpaceBadges key="b" h={h} />]} />
      {m.hasWork ? (
        <div className="room-views">
          <Segmented
            label="View"
            options={[
              { label: 'Room', icon: 'layers', href: base, pressed: true },
              { label: 'Boards', icon: 'board', href: work },
            ]}
          />
        </div>
      ) : null}
      {m.goals ? <Goals v={m.goals} ws={h.slug} /> : null}
      <WorkBar r={r} />
      {m.hasWork ? (
        <section className="room-holds" aria-labelledby="room-h">
          <h2 id="room-h">
            Who is working on what<span className="room-by">by person and agent</span>
          </h2>
          {r.members.length || r.away.length ? (
            <div className="room-grid">
              {r.members.map((x, i) => (
                <Member key={i} m={x} mine={isMe(x)} work={work} />
              ))}
              {r.away.map((a) => (
                <Away key={a.run.id} a={a} names={m.spaceNames} now={now} />
              ))}
            </div>
          ) : (
            <p className="room-none">Nobody is working on anything here now. Open work is under Up next.</p>
          )}
          {r.heldTotal > shown ? (
            <p className="room-none">
              Showing the newest. <a href={work}>The board</a> shows all.
            </p>
          ) : null}
        </section>
      ) : null}
      <div className="room-lanes">
        {m.hasWork ? (
          <Lane id="room-next" title="Up next" count={r.nextTotal} none="Nothing is waiting to be picked up." {...(r.nextTotal > r.next.length ? { all: { href: work, text: `All ${r.nextTotal}` } } : {})}>
            {r.next.map((x) => (
              <li key={x.key}>
                <Ring cls={x.class} />
                <KeyChip k={x.key} href={itemHref(x.workspace, x.key)} card={{ title: x.title, mark: { ring: x.class } }} />
                <a href={itemHref(x.workspace, x.key)}>{x.title}</a>
                {typeof x.labels['size'] === 'string' ? <span className="room-size">{x.labels['size']}</span> : null}
              </li>
            ))}
          </Lane>
        ) : null}
        <Lane id="room-dec" title="Decided lately" count={r.decidedTotal} none={`Nothing accepted in the last ${DECIDED_DAYS} days.`} all={{ href: `${base}/records`, text: r.proposed ? `${plural(r.proposed, 'record')} proposed` : 'All records' }}>
          {r.decided.map((d) => (
            <li key={d.ref}>
              <Seal status={d.status} />
              <KeyChip k={d.ref} href={d.href} card={{ title: d.title, mark: { seal: d.status } }} />
              <a href={d.href}>{d.title}</a>
              <Time at={d.on}>{calendarDay(d.on)}</Time>
            </li>
          ))}
        </Lane>
        <Lane id="room-docs" title="Docs" count={m.docsTotal} none="No documents yet. Your agent can make one, or click New." {...(m.docsTotal ? { all: { href: `/library?space=${encodeURIComponent(h.slug)}`, text: 'All docs' } } : {})}>
          {m.docs.map((d) => (
            <li key={d.slug}>
              <span className="room-ico">
                <Icon name={FORM_ICON[d.form]} size={14} />
              </span>
              <a href={`${base}/${encodeURIComponent(d.slug)}`}>{d.name}</a>
              <span className="room-m">{FORM_WORD[d.form]}</span>
            </li>
          ))}
        </Lane>
      </div>
      {h.scopes.length ? (
        <section className="room-about" aria-label="About this space">
          <Scopes scopes={h.scopes} />
        </section>
      ) : null}
    </div>
  );
}
